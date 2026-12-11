// A dropped request mid-transaction must never leave a case stuck, and never make a call happen twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { settle, isRpcBlip } from '../server/chain.js';

const TIMEOUT = 'casefile.Seed: Data: RPC error -32603 - Internal error: request timeout';
const quiet = { sleep: async () => {}, wait: 1 };

// A chain that counts how many copies of the transaction were actually included.
function chainSim({ outcomes, seqFails = [] }) {
  let seq = 10, landed = 0, sends = 0, seqCalls = 0;
  return {
    get landed() { return landed; }, get sends() { return sends; },
    async send() {
      const o = outcomes[sends++] || 'ok';
      if (o === 'ok') { seq++; landed++; return { hash: 'H' + sends, value: 'v' }; }
      if (o === 'lost-reply') { seq++; landed++; throw new Error(TIMEOUT); } // it landed, the reply didn't come back
      if (o === 'dropped') throw new Error(TIMEOUT); // never reached the chain
      if (o === 'refused') throw new Error('casefile.Seed: case is already sealed');
      throw new Error('unknown outcome');
    },
    async seq() { if (seqFails.includes(seqCalls++)) throw new Error('HTTP 502'); return seq; },
  };
}

test('a transaction that goes through first time is sent once', async () => {
  const c = chainSim({ outcomes: ['ok'] });
  const r = await settle({ send: c.send, seq: c.seq, ...quiet });
  assert.equal(r.hash, 'H1');
  assert.equal(c.sends, 1);
});

test('a request dropped before reaching the chain is sent again, and lands once', async () => {
  const c = chainSim({ outcomes: ['dropped', 'ok'] });
  const r = await settle({ send: c.send, seq: c.seq, ...quiet });
  assert.equal(r.hash, 'H2');
  assert.equal(c.landed, 1);
});

test('a transaction that landed but whose reply was lost is not sent again: its result is read back', async () => {
  const c = chainSim({ outcomes: ['lost-reply'] });
  const r = await settle({ send: c.send, seq: c.seq, recover: async () => ({ value: 'c7' }), ...quiet });
  assert.equal(r.value, 'c7');
  assert.equal(r.recovered, true);
  assert.equal(c.sends, 1, 'never sent twice');
  assert.equal(c.landed, 1);
});

test('two drops then success: three sends, one landing', async () => {
  const c = chainSim({ outcomes: ['dropped', 'dropped', 'ok'] });
  await settle({ send: c.send, seq: c.seq, ...quiet });
  assert.equal(c.sends, 3);
  assert.equal(c.landed, 1);
});

test('a drop, then a lost reply: stops as soon as one copy landed', async () => {
  const c = chainSim({ outcomes: ['dropped', 'lost-reply', 'ok'] });
  const r = await settle({ send: c.send, seq: c.seq, ...quiet });
  assert.equal(r.recovered, true);
  assert.equal(c.sends, 2);
  assert.equal(c.landed, 1);
});

test('a testnet that stays down gives up after three tries with the time-out', async () => {
  const c = chainSim({ outcomes: ['dropped', 'dropped', 'dropped', 'ok'] });
  await assert.rejects(settle({ send: c.send, seq: c.seq, ...quiet }), /request timeout/);
  assert.equal(c.sends, 3);
  assert.equal(c.landed, 0);
});

test('a realm refusing the call is reported at once, not retried', async () => {
  const c = chainSim({ outcomes: ['refused'] });
  await assert.rejects(settle({ send: c.send, seq: c.seq, ...quiet }), /already sealed/);
  assert.equal(c.sends, 1);
});

test('if the sequence can\'t be read before sending, a drop is not retried (it might have landed)', async () => {
  const c = chainSim({ outcomes: ['dropped', 'ok'], seqFails: [0] });
  await assert.rejects(settle({ send: c.send, seq: c.seq, ...quiet }), /request timeout/);
  assert.equal(c.sends, 1);
});

test('if the sequence can\'t be read after a drop, it asks again before deciding', async () => {
  const c = chainSim({ outcomes: ['lost-reply', 'ok'], seqFails: [1] });
  const r = await settle({ send: c.send, seq: c.seq, recover: async () => ({ value: 'x' }), ...quiet });
  assert.equal(r.recovered, true);
  assert.equal(c.sends, 1, 'never resent');
  assert.equal(c.landed, 1);
});

test('if the sequence stays unreadable after a drop, it stops rather than risk a second copy', async () => {
  const c = chainSim({ outcomes: ['lost-reply', 'ok'], seqFails: [1, 2, 3] });
  await assert.rejects(settle({ send: c.send, seq: c.seq, ...quiet }), /request timeout/);
  assert.equal(c.sends, 1);
  assert.equal(c.landed, 1);
});

test('each retry waits a little longer', async () => {
  const waits = [];
  const c = chainSim({ outcomes: ['dropped', 'dropped', 'ok'] });
  await settle({ send: c.send, seq: c.seq, sleep: async (ms) => waits.push(ms), wait: 100 });
  assert.deepEqual(waits, [100, 200]);
});

test('without a recover function, a landed call resolves with no value instead of failing', async () => {
  const c = chainSim({ outcomes: ['lost-reply'] });
  const r = await settle({ send: c.send, seq: c.seq, ...quiet });
  assert.equal(r.value, null);
  assert.equal(r.recovered, true);
});

for (const m of [TIMEOUT, 'rpc status: HTTP 502', 'HTTP 503', 'context deadline exceeded', 'dial tcp: i/o timeout', 'connection refused', 'connection reset by peer', 'unexpected EOF', 'no such host', 'read ETIMEDOUT'])
  test(`"${m}" counts as a dropped request`, () => assert.ok(isRpcBlip(m)));
for (const m of ['casefile.Seed: case is already sealed', 'records: only Envydia systems may write records', 'insufficient funds', 'out of gas', 'unauthorized: signature verification failed', 'casefile: only the detective can accuse', 'block 1502'])
  test(`"${m}" is a real answer from the chain, not a dropped request`, () => assert.ok(!isRpcBlip(m)));
