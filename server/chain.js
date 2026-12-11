// Talks to the Gno.land chain: reads go straight to the RPC (abci_query),
// writes are signed by the operator key with gnokey, one at a time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export function loadDeployment(root, chainid = process.env.CHAINID || 'onyx-1') {
  const dep = JSON.parse(fs.readFileSync(path.join(root, 'deployments', `${chainid}.json`), 'utf8'));
  const paths = Object.fromEntries(Object.entries(dep.realms).map(([k, v]) => [k, v.pkgpath]));
  // GNO_OPERATOR: the key that signs now, if the role was handed over (scripts/hand-over.sh)
  return { chainid: dep.chainid, remote: process.env.GNO_RPC || dep.remote, operator: process.env.GNO_OPERATOR || dep.operator, paths };
}

// gnokey prints return values Go-style: ("c4" string), (8 int), (true bool).
export function parseGnoValue(line) {
  const s = String(line || '').trim();
  let m = /^\("((?:[^"\\]|\\.)*)" string\)$/.exec(s);
  if (m) return unquote(m[1]);
  m = /^\((-?\d+) (?:int|int64|uint64)\)$/.exec(s);
  if (m) return Number(m[1]);
  m = /^\((true|false) bool\)$/.exec(s);
  if (m) return m[1] === 'true';
  return s;
}

// Go's strconv.Quote output is JSON-compatible except for \x.. and \a \v escapes.
export function unquote(inner) {
  const fixed = inner.replace(/\\x([0-9a-fA-F]{2})/g, '\\u00$1').replace(/\\a/g, '\\u0007').replace(/\\v/g, '\\u000b');
  return JSON.parse(`"${fixed}"`);
}

// Pull the realm's own words out of gnokey's output ("records: only Envydia systems may write ...").
export function chainError(out) {
  const own = /\b((?:records|facilities|aria|badges|archive|casefile): [^\n"\\]+)/.exec(out);
  if (own) return own[1].trim();
  const lines = out.split('\n').map((l) => l.trim()).filter((l) => l && !/^--=.*=--$/.test(l));
  const line = lines.find((l) => /panic|insufficient|unauthorized|out of gas|connection|timeout|refused|deadline/i.test(l));
  return (line || lines.pop() || 'unknown error').slice(0, 300);
}

// The Onyx RPC drops requests mid-transaction. Then gnokey can't tell us whether the transaction landed.
export const isRpcBlip = (m) => /request timeout|timed? ?out|deadline exceeded|HTTP 50[234]|\b50[234]\b|connection (refused|reset)|i\/o timeout|unexpected EOF|no such host|ECONN|ETIMEDOUT/i.test(String(m || ''));

// Send a transaction so that a dropped request never leaves the game stuck and never makes a call happen twice.
// The account's sequence number decides: if it moved, one of our attempts landed, so read the result back from
// the chain (recover); if it did not, nothing landed and resending is safe (a resend reuses the same sequence,
// so at most one copy can ever be included).
export async function settle({ send, seq, recover = async () => ({ value: null }), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 3, wait = 4000 }) {
  const before = await seq().catch(() => null);
  let last;
  for (let i = 1; i <= tries; i++) {
    try { return await send(); } catch (e) { last = e; }
    if (i === 1 && !isRpcBlip(last.message)) throw last; // the realm refused: a real answer, not a dropped request
    if (before === null) throw last; // can't tell whether it landed, so don't risk sending it twice
    await sleep(wait * i);
    let after = null;
    for (let k = 0; k < 3 && after === null; k++) after = await seq().catch(() => (sleep(wait), null));
    if (after === null) throw last; // still can't tell whether it landed: never risk a second copy
    if (after > before) return { ...(await recover()), hash: null, height: null, recovered: true };
  }
  throw last;
}

export function createChain({ chainid, remote, operator, paths }, opts = {}) {
  const key = opts.key || process.env.GNOKEY_NAME || 'awh-operator';
  const passfile = opts.passfile || process.env.GNOKEY_PASSFILE || path.join(os.homedir(), '.awh', 'keypass');
  const gnokey = opts.gnokey || process.env.GNOKEY_BIN || 'gnokey';
  let password = null;
  const canSign = () => {
    if (password !== null) return true;
    try { password = fs.readFileSync(passfile, 'utf8').trim(); return true; } catch { return false; }
  };

  async function rpc(method, params) {
    const r = await fetch(remote, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`rpc ${method}: HTTP ${r.status}`);
    const j = await r.json();
    if (j.error) throw new Error(`rpc ${method}: ${j.error.message || JSON.stringify(j.error)}`);
    return j.result;
  }

  // Evaluate a read-only expression in a realm, e.g. eval('casefile', 'CaseJSON("c4")').
  async function evaluateAll(realm, expr) {
    const data = Buffer.from(`${paths[realm]}.${expr}`).toString('base64');
    const res = (await rpc('abci_query', { path: 'vm/qeval', data })).response.ResponseBase;
    if (res.Error) throw new Error(`qeval ${realm}.${expr}: ${res.Log || JSON.stringify(res.Error)}`);
    const out = Buffer.from(res.Data || '', 'base64').toString();
    return out.split('\n').filter((l) => l.startsWith('(')).map(parseGnoValue);
  }
  const evaluate = async (realm, expr) => (await evaluateAll(realm, expr))[0];

  async function height() {
    const s = await rpc('status', {});
    return Number(s.sync_info.latest_block_height);
  }

  // The operator's sequence number: it goes up by one for every transaction that lands.
  async function accountSeq(addr = operator) {
    const res = (await rpc('abci_query', { path: `auth/accounts/${addr}`, data: '' })).response.ResponseBase;
    const m = /"sequence":\s*"?(\d+)/.exec(Buffer.from(res.Data || '', 'base64').toString());
    if (!m) throw new Error('no account sequence');
    return Number(m[1]);
  }

  // One signer, one sequence number: transactions go out strictly one after another.
  let queue = Promise.resolve();
  function call(realm, func, args = [], { gasWanted = 30_000_000, recover } = {}) {
    const run = () => new Promise((resolve, reject) => {
      if (!canSign()) return reject(new Error('operator key password not available'));
      const argv = ['maketx', 'call', '-pkgpath', paths[realm], '-func', func];
      for (const a of args) argv.push('-args', String(a));
      argv.push('-gas-fee', '100000ugnot', '-gas-wanted', String(gasWanted), '-broadcast',
        '-chainid', chainid, '-remote', remote, '-insecure-password-stdin', key);
      const p = spawn(gnokey, argv, { stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d) => { out += d; });
      p.stderr.on('data', (d) => { out += d; });
      p.on('error', reject);
      p.on('close', (code) => {
        const hash = /TX HASH:\s*(\S+)/.exec(out)?.[1];
        const h = Number(/HEIGHT:\s*(\d+)/.exec(out)?.[1] || 0);
        if (code !== 0 || !hash) return reject(new Error(`${realm}.${func}: ${chainError(out)}`));
        const retLine = out.split('\n').find((l) => l.startsWith('('));
        resolve({ realm, func, args, hash, height: h, value: retLine ? parseGnoValue(retLine) : null });
      });
      p.stdin.end(password + '\n');
    });
    const sendSafely = () => settle({ send: run, seq: accountSeq, recover: recover ? async () => ({ realm, func, args, value: await recover() }) : undefined });
    const next = queue.then(sendSafely, sendSafely);
    queue = next.catch(() => {});
    return next;
  }

  // Run a call without broadcasting it: nothing is spent, and a realm's refusal comes back word for word.
  function simulate(realm, func, args = []) {
    return new Promise((resolve, reject) => {
      if (!canSign()) return reject(new Error('operator key password not available'));
      const argv = ['maketx', 'call', '-pkgpath', paths[realm], '-func', func];
      for (const a of args) argv.push('-args', String(a));
      argv.push('-gas-fee', '100000ugnot', '-gas-wanted', '30000000', '-simulate', 'only', '-broadcast',
        '-chainid', chainid, '-remote', remote, '-insecure-password-stdin', key);
      const p = spawn(gnokey, argv, { stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d) => { out += d; });
      p.stderr.on('data', (d) => { out += d; });
      p.on('error', reject);
      p.on('close', (code) => resolve({ refused: code !== 0, message: code !== 0 ? chainError(out) : '' }));
      p.stdin.end(password + '\n');
    });
  }

  // A realm's published source, read from the chain (vm/qfile).
  async function file(realm, name) {
    const data = Buffer.from(`${paths[realm]}/${name}`).toString('base64');
    const res = (await rpc('abci_query', { path: 'vm/qfile', data })).response.ResponseBase;
    if (res.Error) throw new Error(`qfile ${realm}/${name}: ${res.Log || JSON.stringify(res.Error)}`);
    return Buffer.from(res.Data || '', 'base64').toString();
  }

  return { chainid, remote, operator, paths, evaluate, evaluateAll, height, call, simulate, file, canSign, accountSeq };
}
