// Opening a case in Adena: the game goes on once the chain shows the case opened,
// even when Adena loses its reply; a rejection in Adena stops it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openFromWallet } from '../web/js/wallet.js';

const never = () => new Promise(() => {});

// The server's /api/waiting: undefined until the case lands, then its id.
function server(answers) {
  const log = [];
  return {
    log,
    waiting: async () => {
      const a = answers.length > 1 ? answers.shift() : answers[0];
      log.push(a || 'none');
      if (a === 'down') throw new Error('502');
      return a || undefined;
    },
  };
}

// A clock that moves on each sleep, so tests never wait for real.
function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { await new Promise((r) => setImmediate(r)); t += ms; } };
}

const parse = (d) => /"(c\d+)"/.exec(String(d))?.[1];

test('Adena answers with the case id: no need to ask the server', async () => {
  const s = server([undefined]);
  const id = await openFromWallet({ sign: async () => '("c7" string)', parse, waiting: s.waiting, ...clock() });
  assert.equal(id, 'c7');
  assert.deepEqual(s.log, []);
});

test('Adena never answers but the case opened on chain: the game goes on', async () => {
  const s = server([undefined, undefined, 'c1']);
  const id = await openFromWallet({ sign: never, parse, waiting: s.waiting, ...clock() });
  assert.equal(id, 'c1');
  assert.deepEqual(s.log, ['none', 'none', 'c1']);
});

test('Adena reports a network error after signing: the case is found once it lands', async () => {
  const s = server([undefined, 'c2']);
  const id = await openFromWallet({ sign: async () => { throw new Error('network error'); }, parse, waiting: s.waiting, ...clock() });
  assert.equal(id, 'c2');
});

test('the player rejects in Adena: it stops with Adena\'s reason and never asks the server', async () => {
  const s = server(['c9']);
  await assert.rejects(openFromWallet({ sign: async () => { throw new Error('User rejected the transaction'); }, parse, waiting: s.waiting, ...clock() }), /rejected/);
  assert.deepEqual(s.log, []);
});

test('Adena signs but hands back no id, and the server has none yet: the server finds the case later', async () => {
  const s = server([undefined]);
  const id = await openFromWallet({ sign: async () => ({}), parse, waiting: s.waiting, ...clock() });
  assert.equal(id, undefined);
  assert.deepEqual(s.log, ['none']);
});

test('the server dropping a check is not fatal: the next check finds the case', async () => {
  const s = server(['down', 'c3']);
  const id = await openFromWallet({ sign: never, parse, waiting: s.waiting, ...clock() });
  assert.equal(id, 'c3');
});

test('nothing lands within the limit: it says to press Start again, which resumes without a second signature', async () => {
  const s = server([undefined]);
  await assert.rejects(openFromWallet({ sign: never, parse, waiting: s.waiting, giveUpMs: 20000, ...clock() }), /Start my case again/);
});

test('sign is called exactly once, however many checks it takes', async () => {
  const s = server([undefined, undefined, undefined, 'c4']);
  let signs = 0;
  const id = await openFromWallet({ sign: () => { signs++; return never(); }, parse, waiting: s.waiting, ...clock() });
  assert.equal(id, 'c4');
  assert.equal(signs, 1);
});
