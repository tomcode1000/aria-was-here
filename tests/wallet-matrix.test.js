// The Adena badge-in and signing flow across every combination of wallet state the game can meet:
// which network the wallet starts on, whether the site is already connected, how many times the
// testnet times out at each step, which refusal the player or wallet gives, and every realm call
// the game asks the player to sign.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWallet, isNetworkBlip, gnotOf } from '../web/js/wallet.js';

const ADDR = 'g1player0000000000000000000000000000000';
const ok = (data = {}) => ({ status: 'success', type: 'OK', message: '', data });
const fail = (type, message) => ({ status: 'failure', type, message, data: null });
const TIMEOUT = () => fail('NETWORK_TIMEOUT_ERROR', 'The network response has timed out.');

function fakeAdena({ chain = 'onyx-1', known = ['onyx-1'], coins = '5000000ugnot', script = {} } = {}) {
  const calls = [];
  const take = (n) => (script[n] || []).shift();
  const a = {
    calls, chain, known: [...known],
    async AddEstablish(name) { calls.push(['AddEstablish', name]); return take('AddEstablish') || ok(); },
    async GetNetwork() { calls.push(['GetNetwork']); return take('GetNetwork') || ok({ chainId: a.chain }); },
    async SwitchNetwork(id) {
      calls.push(['SwitchNetwork', id]);
      const s = take('SwitchNetwork'); if (s instanceof Error) throw s; if (s) return s;
      if (!a.known.includes(id)) return fail('UNADDED_NETWORK', 'network not added');
      a.chain = id; return ok({ chainId: id });
    },
    async AddNetwork(n) { calls.push(['AddNetwork', n]); a.known.push(n.chainId); return ok(); },
    async GetAccount() {
      calls.push(['GetAccount']);
      const s = take('GetAccount'); if (s instanceof Error) throw s; if (s) return s;
      return ok({ address: ADDR, coins, chainId: a.chain });
    },
    async DoContract(tx) { calls.push(['DoContract', tx]); const s = take('DoContract'); if (s instanceof Error) throw s; return s || ok({ hash: 'H', height: '7' }); },
  };
  return a;
}
const count = (a, n) => a.calls.filter((c) => c[0] === n).length;
const quiet = () => ({ sleep: async () => {}, wait: 1 });

// ---- 1. badge-in across starting network × connection state × time-outs on switch × time-outs on account
const STARTS = [
  { name: 'already on onyx-1', chain: 'onyx-1', known: ['onyx-1'] },
  { name: 'on another testnet that knows onyx-1', chain: 'test5', known: ['test5', 'onyx-1'] },
  { name: 'on a local dev chain that knows onyx-1', chain: 'dev', known: ['dev', 'onyx-1'] },
  { name: 'on a chain that has never seen onyx-1', chain: 'test5', known: ['test5'] },
];
const ESTABLISH = [
  { name: 'first visit', r: () => ok() },
  { name: 'site already connected', r: () => fail('ALREADY_CONNECTED', 'already connected') },
];
const BLIPS = [0, 1, 2, 3];

for (const s of STARTS) for (const e of ESTABLISH) for (const sb of BLIPS) for (const ab of BLIPS) {
  const needsSwitch = s.chain !== 'onyx-1';
  const switchFails = needsSwitch && sb >= 3;
  const accountFails = ab >= 3;
  const outcome = switchFails || accountFails ? 'fails with a time-out' : 'badges in';
  test(`badge-in: ${s.name}, ${e.name}, ${sb} switch time-out(s), ${ab} account time-out(s) → ${outcome}`, async () => {
    // a chain that never saw onyx-1 refuses the first switch before any time-out, then gets it added
    const sw = Array.from({ length: sb }, TIMEOUT);
    const a = fakeAdena({ chain: s.chain, known: s.known, script: {
      AddEstablish: [e.r()],
      SwitchNetwork: needsSwitch ? [...sw, ...(sb >= 3 ? sw : [])] : [],
      GetAccount: Array.from({ length: ab }, TIMEOUT),
    } });
    const w = makeWallet(() => a, quiet());
    if (outcome === 'badges in') {
      assert.equal(await w.connect('onyx-1', 'https://rpc.onyx'), ADDR);
      assert.equal(w.address, ADDR);
      assert.equal(a.chain, 'onyx-1');
      assert.equal(count(a, 'GetAccount'), ab + 1);
      if (!needsSwitch) assert.equal(count(a, 'SwitchNetwork'), 0, 'no switch when already on onyx-1');
    } else {
      await assert.rejects(w.connect('onyx-1', 'https://rpc.onyx'), (err) => isNetworkBlip(err.message));
      assert.equal(w.address, null, 'no half badge-in');
    }
    assert.equal(count(a, 'DoContract'), 0, 'badge-in never asks for a signature');
  });
}

// ---- 2. refusals at each step are reported and never retried
const REFUSALS = [
  ['CONNECTION_REJECTED', 'User rejected the connection'],
  ['WALLET_LOCKED', 'Adena is locked'],
  ['NO_ACCOUNT', 'No account in Adena'],
  ['UNAUTHORIZED', 'This site is not authorized'],
  ['UNSUPPORTED_TYPE', 'Unsupported request'],
  ['INVALID_FORMAT', 'Invalid request format'],
  ['ACCOUNT_MISMATCH', 'Account mismatch'],
  ['UNRESOLVED_TRANSACTION_EXISTS', 'Another request is still open in Adena'],
];
for (const [type, msg] of REFUSALS) {
  test(`badge-in: refusing the connection (${type}) stops with Adena's reason`, async () => {
    const a = fakeAdena({ script: { AddEstablish: [fail(type, msg)] } });
    const w = makeWallet(() => a, quiet());
    await assert.rejects(w.connect('onyx-1', 'r'), new RegExp(msg));
    assert.equal(count(a, 'AddEstablish'), 1);
    assert.equal(count(a, 'GetAccount'), 0);
  });
  test(`badge-in: a ${type} answer while reading the account is not retried`, async () => {
    const a = fakeAdena({ script: { GetAccount: [fail(type, msg)] } });
    const w = makeWallet(() => a, quiet());
    await assert.rejects(w.connect('onyx-1', 'r'), new RegExp(msg));
    assert.equal(count(a, 'GetAccount'), 1);
    assert.equal(w.address, null);
  });
  test(`badge-in: a ${type} answer to the network switch ends with a plain "switch to onyx-1" message`, async () => {
    const a = fakeAdena({ chain: 'test5', known: ['test5', 'onyx-1'], script: { SwitchNetwork: [fail(type, msg), fail(type, msg)] } });
    const w = makeWallet(() => a, quiet());
    await assert.rejects(w.connect('onyx-1', 'r'), /Switch Adena to onyx-1/);
    assert.equal(count(a, 'SwitchNetwork'), 2, 'one try, then once more after adding the network');
  });
}

// ---- 3. retries back off a little longer each time, for each retry budget and base wait
for (const tries of [1, 2, 3, 4, 5]) for (const wait of [1, 250, 2500]) {
  test(`retry budget ${tries} with a ${wait} ms base wait: waits grow linearly and stop at the budget`, async () => {
    const waits = [];
    const a = fakeAdena({ script: { GetAccount: Array.from({ length: 10 }, TIMEOUT) } });
    const w = makeWallet(() => a, { sleep: async (ms) => waits.push(ms), tries, wait });
    await assert.rejects(w.connect('onyx-1', 'r'));
    assert.equal(count(a, 'GetAccount'), tries);
    assert.deepEqual(waits, Array.from({ length: tries - 1 }, (_, i) => wait * (i + 1)));
  });
}

// ---- 4. thrown errors (the extension's promise rejecting) are retried only when they are network errors
const THROWN = [
  ['Failed to fetch', true], ['NetworkError when attempting to fetch resource.', true], ['request timeout', true],
  ['socket hang up ECONNRESET', true], ['upstream returned 502', true], ['HTTP 503 Service Unavailable', true],
  ['HTTP 504 Gateway Timeout', true], ['Load failed: timed out', true],
  ['User rejected', false], ['Cannot read properties of undefined', false], ['Extension context invalidated.', false],
  ['Adena is locked', false],
];
for (const [msg, retried] of THROWN) {
  test(`a thrown "${msg}" while reading the account is ${retried ? 'retried' : 'not retried'}`, async () => {
    const a = fakeAdena({ script: { GetAccount: [new Error(msg)] } });
    const w = makeWallet(() => a, quiet());
    if (retried) {
      assert.equal(await w.connect('onyx-1', 'r'), ADDR);
      assert.equal(count(a, 'GetAccount'), 2);
    } else {
      await assert.rejects(w.connect('onyx-1', 'r'), new RegExp(msg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.equal(count(a, 'GetAccount'), 1);
    }
  });
}

// ---- 5. balances, as Adena reports them, decide whether a case can start
const BALANCES = [
  ['0ugnot', 0], ['1ugnot', 0.000001], ['199999ugnot', 0.199999], ['200000ugnot', 0.2], ['999999ugnot', 0.999999],
  ['1000000ugnot', 1], ['5000000ugnot', 5], ['10000000ugnot', 10], ['123456789ugnot', 123.456789],
  ['1000000000000ugnot', 1000000], ['42ufoo,3000000ugnot', 3], ['3000000ugnot,42ufoo', 3], ['', 0], ['ufoo', 0],
  ['500000ugnot ', 0.5], [' 700000ugnot', 0.7],
];
for (const [coins, gnot] of BALANCES) {
  test(`balance "${coins}" reads as ${gnot} GNOT after badge-in`, async () => {
    const a = fakeAdena({ coins });
    const w = makeWallet(() => a, quiet());
    await w.connect('onyx-1', 'r');
    assert.equal(w.gnot, gnot);
    assert.equal(gnotOf(coins), gnot);
  });
}

// ---- 6. every call the game asks a player to sign, with every outcome Adena can give
const CALLS = [
  ['casefile', 'Open', ['1'], 30000000],
  ['casefile', 'Open', ['2'], 30000000],
  ['casefile', 'Open', ['3'], 30000000],
  ['casefile', 'Accuse', ['c7', 'Dana Ruiz', '45'], 30000000],
  ['casefile', 'Accuse', ['c12', 'Marcus Vance', '3'], 30000000],
  ['casefile', 'OpenArchive', ['1'], 120000000],
  ['casefile', 'OpenArchive', ['2'], 150000000],
  ['casefile', 'Accuse', ['c1', 'R. Okafor', '9'], 30000000],
];
const OUTCOMES = [
  ['signed and included', () => ok({ hash: 'H', height: '7' }), null],
  ['rejected by the player', () => fail('TRANSACTION_REJECTED', 'User rejected the transaction'), /User rejected/],
  ['refused by the realm', () => fail('TRANSACTION_FAILED', 'casefile: only the detective can accuse'), /only the detective/],
  ['out of gas', () => fail('TRANSACTION_FAILED', 'out of gas'), /out of gas/],
  ['not enough GNOT for the fee', () => fail('TRANSACTION_FAILED', 'insufficient funds'), /insufficient funds/],
  ['testnet timed out after signing', () => fail('NETWORK_TIMEOUT_ERROR', 'The network response has timed out.'), /timed out/],
];
for (const [realm, func, args, gas] of CALLS) for (const [what, r, err] of OUTCOMES) {
  test(`sign ${realm}.${func}(${args.join(', ')}) with ${gas / 1e6}M gas: ${what}`, async () => {
    const a = fakeAdena({ script: { DoContract: [r()] } });
    const w = makeWallet(() => a, quiet());
    await w.connect('onyx-1', 'r');
    const pkg = `gno.land/r/g1op/hq/${realm}`;
    if (err) await assert.rejects(w.call(pkg, func, args, gas), err);
    else assert.deepEqual(await w.call(pkg, func, args, gas), { hash: 'H', height: '7' });
    assert.equal(count(a, 'DoContract'), 1, 'one signature request, never repeated');
    const tx = a.calls.find((c) => c[0] === 'DoContract')[1];
    assert.equal(tx.gasWanted, gas);
    assert.equal(tx.gasFee, 100000);
    assert.equal(tx.messages.length, 1);
    assert.deepEqual(tx.messages[0], { type: '/vm.m_call', value: { caller: ADDR, send: '', pkg_path: pkg, func, args } });
  });
}

// ---- 7. arguments always reach the realm as strings, exactly
const ARGS = [
  [1, '1'], [0, '0'], [-3, '-3'], [45, '45'], [2 ** 53, '9007199254740992'], [1.5, '1.5'], [true, 'true'], [false, 'false'],
  ['Dana Ruiz', 'Dana Ruiz'], ['', ''], ['  spaced  ', '  spaced  '], ["O'Brien", "O'Brien"], ['Zoë Ångström', 'Zoë Ångström'],
  ['名前', '名前'], ['a,b', 'a,b'], ['line\nbreak', 'line\nbreak'], ['`code`', '`code`'], ['<b>x</b>', '<b>x</b>'],
  [null, 'null'], [undefined, 'undefined'],
];
for (const [v, s] of ARGS) {
  test(`argument ${JSON.stringify(v) ?? 'undefined'} is sent as the string ${JSON.stringify(s)}`, async () => {
    const a = fakeAdena();
    const w = makeWallet(() => a, quiet());
    await w.connect('onyx-1', 'r');
    await w.call('p', 'Accuse', ['c1', v, 3]);
    assert.deepEqual(a.calls.find((c) => c[0] === 'DoContract')[1].messages[0].value.args, ['c1', s, '3']);
  });
}

// ---- 8. telling testnet hiccups from wallet errors, message by message
const BLIP_MESSAGES = [
  'The network response has timed out.', 'network response timed out', 'Request timed out', 'timeout of 10000ms exceeded',
  'Timeout', 'TIMEOUT', 'Failed to fetch', 'failed to fetch', 'NetworkError when attempting to fetch resource.',
  'Network Error', 'network request failed', 'HTTP 502', '502 Bad Gateway', '503 Service Unavailable', 'HTTP 504',
  'Gateway Timeout 504', 'ECONNRESET', 'ECONNREFUSED 127.0.0.1:26657', 'connect ECONNABORTED', 'RPC timed out',
  'read ETIMEDOUT', 'the rpc node did not answer: timed out', 'Time out', 'net::ERR_NETWORK_CHANGED network',
];
const WALLET_MESSAGES = [
  'User rejected', 'User rejected the transaction', 'Adena is locked', 'insufficient funds', 'out of gas',
  'Switch Adena to onyx-1 and try again', 'gas 1502 used', 'block 15025 height', 'casefile: only the detective can accuse',
  'records: only Envydia systems may write records', 'invalid address', 'unknown realm', 'Account mismatch',
  'No account in Adena', 'This site is not authorized', 'Unsupported request', 'Invalid request format',
  'Another request is still open in Adena', '', 'aria: I\'m sorry, I can\'t let you do that', 'badges: only the case office awards badges',
  'case not found', 'already accused', 'seal mismatch', 'network not added', 'UNADDED_NETWORK', 'Unknown network', 'network already exists',
];
for (const m of BLIP_MESSAGES) test(`"${m}" is a testnet hiccup: retried, and the player is told to try again shortly`, () => assert.ok(isNetworkBlip(m)));
for (const m of WALLET_MESSAGES) test(`"${m}" is not a testnet hiccup: never retried`, () => assert.ok(!isNetworkBlip(m)));

// ---- 9. the wallet's state between badge-ins
for (const present of [true, false]) {
  test(`available() is ${present} when Adena is ${present ? '' : 'not '}installed`, () => {
    const w = makeWallet(() => (present ? fakeAdena() : undefined), quiet());
    assert.equal(w.available(), present);
  });
}
test('Adena installing after the page loaded is noticed without a reload', () => {
  let adena;
  const w = makeWallet(() => adena, quiet());
  assert.equal(w.available(), false);
  adena = fakeAdena();
  assert.equal(w.available(), true);
});
test('a second badge-in refreshes the balance after a trip to the faucet', async () => {
  const a = fakeAdena({ coins: '100000ugnot' });
  const w = makeWallet(() => a, quiet());
  await w.connect('onyx-1', 'r');
  assert.equal(w.gnot, 0.1);
  a.GetAccount = async () => ok({ address: ADDR, coins: '10100000ugnot' });
  await w.connect('onyx-1', 'r');
  assert.equal(w.gnot, 10.1);
});
test('two wallets on one page keep their own address', async () => {
  const a = fakeAdena();
  const b = fakeAdena();
  b.GetAccount = async () => ok({ address: 'g1other', coins: '1ugnot' });
  const w1 = makeWallet(() => a, quiet());
  const w2 = makeWallet(() => b, quiet());
  await w1.connect('onyx-1', 'r');
  await w2.connect('onyx-1', 'r');
  assert.equal(w1.address, ADDR);
  assert.equal(w2.address, 'g1other');
});
test('signing uses the badged-in address as the caller, not whatever Adena has selected later', async () => {
  const a = fakeAdena();
  const w = makeWallet(() => a, quiet());
  await w.connect('onyx-1', 'r');
  a.GetAccount = async () => ok({ address: 'g1switched' });
  await w.call('p', 'Open', [1]);
  assert.equal(a.calls.find((c) => c[0] === 'DoContract')[1].messages[0].value.caller, ADDR);
});
test('Adena disappearing (extension disabled) before signing is reported, not crashed on', async () => {
  let adena = fakeAdena();
  const w = makeWallet(() => adena, quiet());
  await w.connect('onyx-1', 'r');
  adena = undefined;
  await assert.rejects(w.call('p', 'Open', [1]), /not installed/);
});
test('a wallet with no GetNetwork (older Adena) still switches to onyx-1', async () => {
  const a = fakeAdena({ chain: 'test5', known: ['test5', 'onyx-1'] });
  delete a.GetNetwork;
  const w = makeWallet(() => a, quiet());
  await w.connect('onyx-1', 'r');
  assert.equal(a.chain, 'onyx-1');
});
test('GetNetwork failing is treated as "not on onyx-1" and the switch still happens', async () => {
  const a = fakeAdena({ chain: 'onyx-1' });
  a.GetNetwork = async () => { throw new Error('boom'); };
  const w = makeWallet(() => a, quiet());
  await w.connect('onyx-1', 'r');
  assert.equal(count(a, 'SwitchNetwork'), 1);
});
test('AddNetwork failing does not hide the real switch result', async () => {
  const a = fakeAdena({ chain: 'test5', known: ['test5'] });
  a.AddNetwork = async () => { throw new Error('add failed'); };
  const w = makeWallet(() => a, quiet());
  await assert.rejects(w.connect('onyx-1', 'r'), /Switch Adena to onyx-1/);
});
