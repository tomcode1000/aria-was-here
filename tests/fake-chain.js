// An in-memory stand-in for the five realms, with the same call surface as server/chain.js.
// It mirrors the realm rules the server depends on (caller chains, seal check, statuses).
import { sealOf } from '../server/evidence.js';

export function fakeChain({ operator = 'g1operator00000000000000000000000000000000' } = {}) {
  const ns = 'gno.land/r/test/envydia';
  const paths = Object.fromEntries(['records', 'facilities', 'aria', 'badges', 'casefile'].map((r) => [r, `${ns}/${r}`]));
  let height = 100, seq = 0, nextID = 0, solvedN = 0, failedN = 0;
  const trail = [], values = new Map(), cases = new Map(), solved = new Map();
  const calls = [];
  const set = (caseID, key, value, note, chain) => {
    const k = caseID + '\u0000' + key;
    trail.push({ seq: ++seq, height, case: caseID, key, old: values.get(k) || '', new: value, note, chain });
    values.set(k, value);
    return seq;
  };
  const impl = {
    'casefile.Open': (signer, [level]) => {
      const id = 'c' + ++nextID;
      cases.set(id, { id, player: signer, level: Number(level), status: 'requested', title: '', seal: '', accused: '', evidence: 0, culprit: '', keySeq: 0 });
      return id;
    },
    'casefile.Seed': (signer, [id, title, seal]) => {
      if (signer !== operator) throw new Error('operator only');
      Object.assign(cases.get(id), { title, seal, status: 'open' });
    },
    'casefile.Accuse': (signer, [id, suspect, ev]) => {
      const c = cases.get(id);
      if (signer !== c.player) throw new Error('only the detective on this case can accuse');
      if (c.status !== 'open') throw new Error('case is ' + c.status);
      const e = trail.find((x) => x.seq === Number(ev));
      if (!e || e.case !== id) throw new Error('that trail entry is not part of this case');
      Object.assign(c, { accused: suspect, evidence: Number(ev), status: 'accused' });
    },
    'casefile.Reveal': (signer, [id, culprit, keySeq, salt]) => {
      const c = cases.get(id);
      if (c.status !== 'accused') throw new Error('nothing to reveal');
      if (sealOf(culprit, Number(keySeq), salt) !== c.seal) throw new Error('that answer does not match the seal');
      Object.assign(c, { culprit, keySeq: Number(keySeq) });
      if (c.accused.toLowerCase() === culprit.toLowerCase() && c.evidence === Number(keySeq)) { c.status = 'solved'; solvedN++; solved.set(c.player, (solved.get(c.player) || 0) + 1); } else { c.status = 'failed'; failedN++; }
      return c.status;
    },
    'facilities.SyncAll': (signer, [id, lines, note]) => {
      if (signer !== operator) throw new Error('operator wallet only');
      let first = 0;
      for (const row of lines.trim().split('\n')) {
        const i = row.indexOf('=');
        const n = set(id, row.slice(0, i), row.slice(i + 1), note, [paths.facilities, signer]);
        first ||= n;
      }
      return first;
    },
    'facilities.Sync': (signer, [id, key, value, note]) => set(id, key, value, note, [paths.facilities, signer]),
    'aria.Amend': (signer, [id, key, value, note]) => set(id, key, value, note, [paths.aria, signer]),
    'aria.Launder': (signer, [id, key, value, note]) => set(id, key, value, note, [paths.facilities, paths.aria, signer]),
  };
  const caseJSON = (id) => { const c = cases.get(id); return c ? JSON.stringify(c) : 'null'; };
  const levelFor = (n) => (n >= 3 ? 3 : n >= 1 ? 2 : 1);
  return {
    chainid: 'test-1', remote: 'mem://', operator, paths, calls, trail, cases,
    canSign: () => true,
    height: async () => height,
    // signer defaults to the operator; a test can play a wallet by passing signer.
    async call(realm, func, args = [], opts = {}) {
      const signer = opts.signer || operator;
      height++;
      const value = impl[`${realm}.${func}`](signer, args.map(String));
      calls.push({ realm, func, args, signer });
      return { realm, func, args, hash: 'tx' + height, height, value };
    },
    async evaluate(realm, expr) {
      let m;
      if ((m = /^CaseJSON\("(.*)"\)$/.exec(expr))) return caseJSON(m[1]);
      if ((m = /^TrailJSON\("(.*)"\)$/.exec(expr))) return JSON.stringify(trail.filter((e) => e.case === m[1]));
      if ((m = /^Clearance\("(.*)"\)$/.exec(expr))) return levelFor(solved.get(m[1]) || 0);
      if ((m = /^Solved\("(.*)"\)$/.exec(expr))) return solved.get(m[1]) || 0;
      throw new Error('fake chain cannot evaluate ' + expr);
    },
    // Like the real records realm: a wallet calling Set directly is refused, and nothing is written.
    async simulate(realm, func, args = []) {
      if (realm === 'records' && func === 'Set') return { refused: true, message: `records: only Envydia systems may write records; caller ${operator} (a wallet)` };
      return { refused: false, message: '' };
    },
    async file(realm, name) { return `package ${realm}\n\n// ${name} as the chain stores it\nfunc Render(path string) string { return "Record amendments by ARIA today: **0**" }\n`; },
    async evaluateAll(realm, expr) { if (expr === 'Stats()') return [nextID, solvedN, failedN]; return [await this.evaluate(realm, expr)]; },
  };
}
