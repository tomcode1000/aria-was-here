// Signing the warrant in Adena: the seal opens once the chain shows the case as
// accused, even when Adena loses its reply; a rejection in Adena stops it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accuseFromWallet } from '../web/js/wallet.js';

const NOT_YET = () => Promise.reject(new Error('sign the warrant in your wallet first'));
const never = () => new Promise(() => {});

function office(answers) {
  const log = [];
  return {
    log,
    ask: () => {
      const a = answers.length > 1 ? answers.shift() : answers[0];
      log.push(a === 'wait' ? 'wait' : 'open');
      return a === 'wait' ? NOT_YET() : Promise.resolve({ verdict: 'solved' });
    },
  };
}

// A clock that moves on each sleep, so tests never wait for real. Like a real
// timer, a sleep lets everything already pending (Adena's answer) happen first.
function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { await new Promise((r) => setImmediate(r)); t += ms; } };
}

test('Adena answers: the seal opens on the first check', async () => {
  const o = office(['open']);
  let landed = 0;
  const r = await accuseFromWallet({ sign: async () => ({ hash: 'x' }), ask: o.ask, onLanded: () => landed++, ...clock() });
  assert.equal(r.verdict, 'solved');
  assert.deepEqual(o.log, ['open']);
  assert.equal(landed, 1);
});

test('Adena never answers but the accusation landed: the seal still opens', async () => {
  const o = office(['wait', 'wait', 'open']);
  const r = await accuseFromWallet({ sign: never, ask: o.ask, ...clock() });
  assert.equal(r.verdict, 'solved');
  assert.deepEqual(o.log, ['wait', 'wait', 'open']);
});

test('Adena drops the connection after signing: the seal opens once the chain shows it', async () => {
  const o = office(['wait', 'open']);
  const r = await accuseFromWallet({ sign: async () => { throw new Error('Network request failed'); }, ask: o.ask, ...clock() });
  assert.equal(r.verdict, 'solved');
});

test('the player rejects in Adena: it stops with that reason and opens nothing', async () => {
  const o = office(['open']);
  await assert.rejects(accuseFromWallet({ sign: async () => { throw new Error('User rejected the transaction'); }, ask: o.ask, ...clock() }), /rejected/);
  assert.deepEqual(o.log, []);
});

test('a node lagging behind Adena: keeps checking until the chain catches up', async () => {
  const o = office(['wait', 'wait', 'wait', 'open']);
  const r = await accuseFromWallet({ sign: async () => ({}), ask: o.ask, ...clock() });
  assert.equal(r.verdict, 'solved');
  assert.equal(o.log.length, 4);
});

test('checks are paced, never a tight loop, once Adena has answered', async () => {
  const c = clock();
  const o = office(['wait', 'wait', 'open']);
  await accuseFromWallet({ sign: async () => ({}), ask: o.ask, every: 5000, ...c });
  assert.ok(c.now() >= 10000, `two pauses between three checks, got ${c.now()}ms`);
});

test('nothing reaches the chain: gives up after the limit with a plain reason', async () => {
  const o = office(['wait']);
  await assert.rejects(accuseFromWallet({ sign: never, ask: o.ask, giveUpMs: 30000, ...clock() }), /not reached the chain/);
});

test('nothing reaches the chain after a dropped connection: reports the connection error', async () => {
  const o = office(['wait']);
  await assert.rejects(accuseFromWallet({ sign: async () => { throw new Error('request timed out'); }, ask: o.ask, giveUpMs: 20000, ...clock() }), /timed out/);
});

test('any other case-office error is reported at once', async () => {
  const ask = () => Promise.reject(new Error('case is not open'));
  await assert.rejects(accuseFromWallet({ sign: async () => ({}), ask, ...clock() }), /case is not open/);
});

test('the wallet is asked to sign exactly once, however many checks run', async () => {
  let signs = 0;
  const o = office(['wait', 'wait', 'wait', 'open']);
  await accuseFromWallet({ sign: () => { signs++; return never(); }, ask: o.ask, ...clock() });
  assert.equal(signs, 1);
});
