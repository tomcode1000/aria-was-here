// The Adena badge-in flow, against a fake Adena that answers the way the extension does
// (status/type/message/data), including the Onyx testnet's time-outs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWallet, isNetworkBlip, gnotOf } from '../web/js/wallet.js';

const ADDR = 'g1player0000000000000000000000000000000';
const ok = (data = {}) => ({ status: 'success', type: 'OK', message: '', data });
const fail = (type, message) => ({ status: 'failure', type, message, data: null });

function fakeAdena({ chain = 'onyx-1', known = ['onyx-1'], coins = '5000000ugnot', script = {} } = {}) {
  const calls = [];
  const queue = (name) => (script[name] || []).shift();
  const a = {
    calls,
    chain,
    async AddEstablish(name) { calls.push(['AddEstablish', name]); return queue('AddEstablish') || ok(); },
    async GetNetwork() { calls.push(['GetNetwork']); return queue('GetNetwork') || ok({ chainId: a.chain }); },
    async SwitchNetwork(id) {
      calls.push(['SwitchNetwork', id]);
      const s = queue('SwitchNetwork'); if (s instanceof Error) throw s; if (s) return s;
      if (!known.includes(id)) return fail('UNADDED_NETWORK', 'network not added');
      a.chain = id; return ok({ chainId: id });
    },
    async AddNetwork(n) { calls.push(['AddNetwork', n]); known.push(n.chainId); return ok(); },
    async GetAccount() {
      calls.push(['GetAccount']);
      const s = queue('GetAccount'); if (s instanceof Error) throw s; if (s) return s;
      return ok({ address: ADDR, coins, chainId: a.chain });
    },
    async DoContract(tx) { calls.push(['DoContract', tx]); return queue('DoContract') || ok({ hash: 'H', height: '7' }); },
  };
  return a;
}
const noSleep = { sleep: async () => {}, wait: 1 };
const names = (a) => a.calls.map((c) => c[0]);

test('badge in when Adena is already on onyx-1: no network switch, address and balance read', async () => {
  const a = fakeAdena();
  const w = makeWallet(() => a, noSleep);
  assert.equal(await w.connect('onyx-1', 'https://rpc'), ADDR);
  assert.equal(w.gnot, 5);
  assert.deepEqual(names(a), ['AddEstablish', 'GetNetwork', 'GetAccount']);
});

test('badge in from another network switches Adena to onyx-1', async () => {
  const a = fakeAdena({ chain: 'test5', known: ['test5', 'onyx-1'] });
  const w = makeWallet(() => a, noSleep);
  await w.connect('onyx-1', 'https://rpc');
  assert.ok(a.calls.some((c) => c[0] === 'SwitchNetwork' && c[1] === 'onyx-1'));
  assert.equal(a.chain, 'onyx-1');
  assert.ok(!names(a).includes('AddNetwork'));
});

test('a wallet that has never seen onyx-1 gets it added with the game\'s RPC, then switches', async () => {
  const a = fakeAdena({ chain: 'test5', known: ['test5'] });
  const w = makeWallet(() => a, noSleep);
  await w.connect('onyx-1', 'https://rpc.onyx');
  const add = a.calls.find((c) => c[0] === 'AddNetwork')[1];
  assert.deepEqual(add, { chainId: 'onyx-1', chainName: 'Gno.land onyx-1', rpcUrl: 'https://rpc.onyx' });
  assert.equal(a.chain, 'onyx-1');
});

test('an already-connected site is not treated as a refusal', async () => {
  const a = fakeAdena({ script: { AddEstablish: [fail('ALREADY_CONNECTED', 'already connected')] } });
  const w = makeWallet(() => a, noSleep);
  assert.equal(await w.connect('onyx-1', 'r'), ADDR);
});

test('the player refusing the connection stops badge-in with Adena\'s reason', async () => {
  const a = fakeAdena({ script: { AddEstablish: [fail('CONNECTION_REJECTED', 'User rejected')] } });
  const w = makeWallet(() => a, noSleep);
  await assert.rejects(w.connect('onyx-1', 'r'), /User rejected/);
  assert.equal(w.address, null);
});

test('testnet time-outs while reading the account are retried until the chain answers', async () => {
  const a = fakeAdena({ script: { GetAccount: [fail('NETWORK_TIMEOUT_ERROR', 'The network response has timed out.'), new Error('Failed to fetch')] } });
  const waits = [];
  const w = makeWallet(() => a, { sleep: async (ms) => waits.push(ms), wait: 10 });
  assert.equal(await w.connect('onyx-1', 'r'), ADDR);
  assert.equal(names(a).filter((n) => n === 'GetAccount').length, 3);
  assert.deepEqual(waits, [10, 20], 'backs off a little longer each time');
});

test('a testnet that stays down ends in a time-out message, not a wallet error', async () => {
  const t = () => fail('NETWORK_TIMEOUT_ERROR', 'The network response has timed out.');
  const a = fakeAdena({ chain: 'test5', script: { SwitchNetwork: [t(), t(), t(), t(), t(), t()] } });
  const w = makeWallet(() => a, noSleep);
  await assert.rejects(w.connect('onyx-1', 'r'), (e) => isNetworkBlip(e.message));
});

test('a real refusal is not retried', async () => {
  const a = fakeAdena({ script: { GetAccount: [fail('WALLET_LOCKED', 'Adena is locked')] } });
  const w = makeWallet(() => a, noSleep);
  await assert.rejects(w.connect('onyx-1', 'r'), /locked/);
  assert.equal(names(a).filter((n) => n === 'GetAccount').length, 1);
});

test('no Adena installed: badge-in says so', async () => {
  const w = makeWallet(() => undefined, noSleep);
  assert.equal(w.available(), false);
  await assert.rejects(w.connect('onyx-1', 'r'), /not installed/);
});

test('a realm call sends one /vm.m_call from the player, args as strings, and is never retried', async () => {
  const a = fakeAdena();
  const w = makeWallet(() => a, noSleep);
  await w.connect('onyx-1', 'r');
  const data = await w.call('gno.land/r/x/hq/casefile', 'Accuse', ['c7', 'Dana Ruiz', 45]);
  assert.deepEqual(data, { hash: 'H', height: '7' });
  const tx = a.calls.find((c) => c[0] === 'DoContract')[1];
  assert.equal(tx.messages.length, 1);
  assert.deepEqual(tx.messages[0], { type: '/vm.m_call', value: { caller: ADDR, send: '', pkg_path: 'gno.land/r/x/hq/casefile', func: 'Accuse', args: ['c7', 'Dana Ruiz', '45'] } });
  assert.equal(tx.gasWanted, 30000000);
});

test('archive cases can ask for more gas than a normal call', async () => {
  const a = fakeAdena();
  const w = makeWallet(() => a, noSleep);
  await w.connect('onyx-1', 'r');
  await w.call('p', 'OpenArchive', [1], 120000000);
  assert.equal(a.calls.find((c) => c[0] === 'DoContract')[1].gasWanted, 120000000);
});

test('a rejected or failed signature surfaces Adena\'s message, and only one signature was asked for', async () => {
  const a = fakeAdena({ script: { DoContract: [fail('TRANSACTION_REJECTED', 'User rejected the transaction')] } });
  const w = makeWallet(() => a, noSleep);
  await w.connect('onyx-1', 'r');
  await assert.rejects(w.call('p', 'Open', []), /User rejected the transaction/);
  assert.equal(names(a).filter((n) => n === 'DoContract').length, 1);
});

test('nothing is signed before the player has badged in', async () => {
  const a = fakeAdena();
  const w = makeWallet(() => a, noSleep);
  await assert.rejects(w.call('p', 'Open', []), /Badge in/);
  assert.ok(!names(a).includes('DoContract'));
});

test('GNOT balance is read from Adena\'s coin string', () => {
  assert.equal(gnotOf('12345678ugnot'), 12.345678);
  assert.equal(gnotOf('7ufoo,2000000ugnot'), 2);
  assert.equal(gnotOf(''), 0);
  assert.equal(gnotOf(undefined), 0);
});

test('testnet hiccups are told apart from wallet errors', () => {
  for (const m of ['The network response has timed out.', 'Failed to fetch', 'request timeout', 'HTTP 502', 'NetworkError when attempting to fetch resource.'])
    assert.ok(isNetworkBlip(m), m);
  for (const m of ['User rejected', 'Adena is locked', 'insufficient funds', 'Switch Adena to onyx-1 and try again', 'gas 1502 used'])
    assert.ok(!isNetworkBlip(m), m);
});
