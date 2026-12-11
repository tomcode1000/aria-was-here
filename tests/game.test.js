import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, ROUND_MS } from '../server/game.js';
import { validate } from '../server/casegen.js';
import { CASE00 } from '../server/case00.js';
import { sealOf } from '../server/evidence.js';
import { fakeChain } from './fake-chain.js';

function setup({ level = 1, llm } = {}) {
  const chain = fakeChain();
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const saved = [];
  const store = { save: (chainid, id, data) => saved.push({ chainid, id, data }) };
  const fakeLlm = llm || { chatJson: async () => ({ reply: 'Everything is fine ✨', mood: 'calm' }) };
  const game = createGame({ chain, llm: fakeLlm, store, now: clock.now, timers: false, pause: async () => {}, generate: async () => validate(CASE00) });
  return { chain, clock, saved, game, level };
}

async function ready(env, opts = {}) {
  const s = env.game.start({ level: env.level, ...opts });
  await s.ready;
  assert.equal(s.status, 'ready', s.error);
  return s;
}

test('a guest case goes Open -> SyncAll -> ARIA -> Seed, in that order, on chain', async () => {
  const env = setup();
  await ready(env);
  assert.deepEqual(env.chain.calls.map((c) => `${c.realm}.${c.func}`), ['casefile.Open', 'facilities.SyncAll', 'aria.Amend', 'casefile.Seed']);
});

test('the seal on chain commits to the leaker and the key edit, and the salt is saved before sealing', async () => {
  const env = setup();
  const s = await ready(env);
  const c = env.chain.cases.get(s.caseId);
  assert.equal(c.status, 'open');
  assert.equal(c.seal, sealOf('Dana Okafor', s.keySeq, s.salt));
  const key = env.chain.trail.find((e) => e.seq === s.keySeq);
  assert.equal(key.key, 'badge:b6');
  assert.match(key.new, /Kai Morrow/);
  assert.match(key.old, /Dana Okafor/);
  assert.equal(env.saved.length, 1);
  assert.deepEqual([env.saved[0].data.culprit, env.saved[0].data.keySeq, env.saved[0].data.salt], ['Dana Okafor', s.keySeq, s.salt]);
});

test('level 1: ARIA edits directly; level 2+: she launders the key edit through facilities', async () => {
  const one = setup({ level: 1 });
  const s1 = await ready(one);
  assert.deepEqual(one.chain.trail.find((e) => e.seq === s1.keySeq).chain.map((p) => p.split('/').pop()), ['aria', one.chain.operator]);
  const two = setup({ level: 2 });
  const s2 = await ready(two);
  assert.equal(two.chain.calls[2].func, 'Launder');
  assert.deepEqual(two.chain.trail.find((e) => e.seq === s2.keySeq).chain.map((p) => p.split('/').pop()), ['facilities', 'aria', two.chain.operator]);
});

test('the state sent to the browser never contains the answer', async () => {
  const env = setup();
  const s = await ready(env);
  const st = await env.game.state(s.sid);
  const json = JSON.stringify(st);
  for (const secret of ['leakerId', 'scapegoatId', 'truthSummary', 'isLeaker', 'ariaMotive', 'tampers', s.salt, 'personality', 'secret']) {
    assert.ok(!json.includes(secret), `leaked ${secret}`);
  }
  assert.equal(st.case.suspects.length, 3);
  assert.equal(st.docs.badge.find((b) => b.id === 'b6').person, 'Kai Morrow', 'documents show what the chain says');
  assert.equal(st.ledger.filter((e) => e.aria).length, 1);
});

test('ARIA edits a record live only after you have read it', async () => {
  const env = setup();
  const s = await ready(env);
  const n = env.chain.trail.length;
  env.clock.advance(60_000);
  await env.game.tick();
  assert.equal(env.chain.trail.length, n, 'nothing read yet, nothing edited');
  await env.game.state(s.sid, { viewed: ['email:e4'] });
  env.clock.advance(10_000);
  await env.game.tick();
  const last = env.chain.trail.at(-1);
  assert.equal(env.chain.trail.length, n + 1);
  assert.equal(last.key, 'email:e4');
  assert.equal(last.chain[0].split('/').pop(), 'aria');
});

test('a clue only changes while you are out of its room', async () => {
  const env = setup();
  const s = await ready(env);
  const n = env.chain.trail.length;
  await env.game.state(s.sid, { viewed: ['clue:c3'], room: 'remy' });
  env.clock.advance(60_000);
  await env.game.tick();
  assert.equal(env.chain.trail.length, n);
  await env.game.state(s.sid, { viewed: ['clue:c3'], room: 'lobby' });
  env.clock.advance(10_000);
  await env.game.tick();
  assert.equal(env.chain.trail.at(-1).key, 'clue:c3', 'retried within seconds once you left');
});

test('at level 2, facilities also does honest re-syncs that ARIA is not behind', async () => {
  const env = setup({ level: 2 });
  const s = await ready(env);
  s.pending = []; // ARIA has nothing left to edit
  await env.game.state(s.sid, { viewed: ['badge'] });
  env.clock.advance(60_000);
  await env.game.tick();
  const last = env.chain.trail.at(-1);
  assert.equal(last.note, 'verified against door controller');
  assert.equal(last.old, last.new);
  assert.deepEqual(last.chain.map((p) => p.split('/').pop()), ['facilities', env.chain.operator]);
});

test('accusing the leaker with the key edit solves the case on chain', async () => {
  const env = setup();
  const s = await ready(env);
  const r = await env.game.accuse(s.sid, 'dana', s.keySeq);
  assert.equal(r.verdict, 'solved');
  assert.equal(r.clearance, 2);
  assert.equal(r.solved, 1);
  assert.equal(r.culprit, 'Dana Okafor');
  assert.equal(r.ariaEdits.length, 1);
  assert.equal(r.ariaEdits[0].isKey, true);
  assert.deepEqual(env.chain.calls.slice(-2).map((c) => c.func), ['Accuse', 'Reveal']);
});

test('the right person with the wrong evidence fails', async () => {
  const env = setup();
  const s = await ready(env);
  const r = await env.game.accuse(s.sid, 'dana', s.keySeq - 1);
  assert.equal(r.verdict, 'failed');
});

test('ARIA\'s scapegoat fails', async () => {
  const env = setup();
  const s = await ready(env);
  assert.equal((await env.game.accuse(s.sid, 'kai', s.keySeq)).verdict, 'failed');
});

test('a case cannot be accused twice', async () => {
  const env = setup();
  const s = await ready(env);
  await env.game.accuse(s.sid, 'dana', s.keySeq);
  await assert.rejects(env.game.accuse(s.sid, 'dana', s.keySeq), /not open/);
});

test('an unknown suspect is refused before anything is signed', async () => {
  const env = setup();
  const s = await ready(env);
  const n = env.chain.calls.length;
  await assert.rejects(env.game.accuse(s.sid, 'nobody', s.keySeq), /no such suspect/);
  assert.equal(env.chain.calls.length, n);
  assert.equal(s.status, 'ready');
});

test('wallet mode: the player opens and accuses from their own wallet; the server only seals and reveals', async () => {
  const env = setup();
  const wallet = 'g1player0000000000000000000000000000000000';
  const open = await env.chain.call('casefile', 'Open', [1], { signer: wallet });
  const s = await ready(env, { mode: 'wallet', player: wallet, caseId: open.value });
  assert.ok(!env.chain.calls.slice(1).some((c) => c.func === 'Open'));
  await assert.rejects(env.game.accuse(s.sid, 'dana', s.keySeq), /sign the warrant/);
  await env.chain.call('casefile', 'Accuse', [s.caseId, 'Dana Okafor', s.keySeq], { signer: wallet });
  const r = await env.game.accuse(s.sid, 'dana', s.keySeq);
  assert.equal(r.verdict, 'solved');
  assert.equal(env.chain.calls.at(-1).signer, env.chain.operator);
  assert.equal(r.solved, 1, 'the badge goes to the wallet, not the server');
});

test('wallet mode refuses a case that belongs to someone else', async () => {
  const env = setup();
  const open = await env.chain.call('casefile', 'Open', [1], { signer: 'g1someoneelse' });
  const s = env.game.start({ mode: 'wallet', player: 'g1player0000000000000000000000000000000000', caseId: open.value });
  await s.ready;
  assert.equal(s.status, 'error');
  assert.match(s.error, /not waiting for this wallet/);
});

test('time up: a guest case is closed on chain with ARIA\'s scapegoat, and fails', async () => {
  const env = setup();
  const s = await ready(env);
  await assert.rejects(env.game.timeout(s.sid), /not up/);
  env.clock.advance(ROUND_MS);
  const r = await env.game.timeout(s.sid);
  assert.equal(r.verdict, 'failed');
  assert.equal(env.chain.cases.get(s.caseId).accused, 'Kai Morrow');
});

test('the suspect prompt carries the real records; the reply is cleaned up', async () => {
  let sys = '';
  const env = setup({ llm: { chatJson: async (msgs) => { sys = msgs[0].content; return { reply: ' No. ', mood: 'weird' }; } } });
  const s = await ready(env);
  const r = await env.game.askSuspect(s.sid, 'kai', [{ role: 'you', text: 'Where were you?' }]);
  assert.deepEqual(r, { reply: 'No.', mood: 'calm' });
  assert.match(sys, /Tue 02:09 · Dana Okafor · Server Room B · IN/, 'suspects remember the untampered log');
});

test('ARIA knows her own ledger entries', async () => {
  let sys = '';
  const env = setup({ llm: { chatJson: async (msgs) => { sys = msgs[0].content; return { reply: 'Hi' }; } } });
  const s = await ready(env);
  await env.game.askAria(s.sid, [{ role: 'you', text: 'hello' }]);
  assert.match(sys, /Dana Okafor → Kai Morrow \(ARIA, directly\)/);
});

test('a failed model still gives ARIA an objection', async () => {
  const env = setup({ llm: { chatJson: async () => { throw new Error('down'); } } });
  const s = await ready(env);
  const r = await env.game.objection(s.sid, 'dana', s.keySeq, [{ text: 'it was dana i think', target: 'ARIA' }]);
  assert.match(r.reply, /it was dana i think/);
});

test('a chain failure during setup is reported, not swallowed', async () => {
  const env = setup();
  const call = env.chain.call.bind(env.chain);
  env.chain.call = async (realm, func, ...rest) => { if (func === 'SyncAll') throw new Error('rpc timeout'); return call(realm, func, ...rest); };
  const s = env.game.start({ level: 1 });
  await s.ready;
  assert.equal(s.status, 'error');
  assert.equal(s.steps.at(-1).state, 'failed');
  assert.match(s.error, /rpc timeout/);
});

test('wallet mode finds the wallet\'s newest waiting case when Adena did not return its id', async () => {
  const env = setup();
  const wallet = 'g1player0000000000000000000000000000000000';
  await env.chain.call('casefile', 'Open', [1], { signer: 'g1someoneelse' });
  const mine = await env.chain.call('casefile', 'Open', [1], { signer: wallet });
  await env.chain.call('casefile', 'Open', [1], { signer: 'g1someoneelse' });
  const s = await ready(env, { mode: 'wallet', player: wallet });
  assert.equal(s.caseId, mine.value);
});

test('after a live edit ARIA waits 42 to 65 seconds before the next one', async () => {
  const env = setup();
  const s = await ready(env);
  await env.game.state(s.sid, { viewed: ['badge', 'email:e1', 'email:e3', 'email:e4'] });
  env.clock.advance(60_000);
  await env.game.tick();
  const n = env.chain.trail.length;
  env.clock.advance(41_000);
  await env.game.tick();
  assert.equal(env.chain.trail.length, n);
  env.clock.advance(25_000);
  await env.game.tick();
  assert.equal(env.chain.trail.length, n + 1);
});

test('the clock starts when the player badges in, not while the briefing plays', async () => {
  const env = setup();
  const s = await ready(env);
  env.clock.advance(90_000); // reading the briefing
  const st = await env.game.state(s.sid, { begin: true });
  assert.equal(st.remainingMs, ROUND_MS);
  env.clock.advance(30_000);
  const again = await env.game.state(s.sid, { begin: true }); // a second begin does not reset the clock
  assert.equal(again.remainingMs, ROUND_MS - 30_000);
});

test('ARIA does not edit anything while the player is still in the briefing', async () => {
  const env = setup();
  const s = await ready(env);
  await env.game.state(s.sid, { viewed: ['badge', 'email:e1', 'email:e3', 'email:e4'] });
  const n = env.chain.trail.length;
  env.clock.advance(30_000);
  await env.game.state(s.sid, { begin: true });
  env.clock.advance(30_000);
  await env.game.tick();
  assert.equal(env.chain.trail.length, n, 'her first live edit waits 40 s from badge-in');
});

test('putting a record back yourself is refused by the chain, and nothing is written', async () => {
  const env = setup();
  const s = await ready(env);
  const st = await env.game.state(s.sid);
  const key = st.ledger.find((e) => e.aria);
  const before = { trail: env.chain.trail.length, calls: env.chain.calls.length };
  const r = await env.game.tryWrite(s.sid, key.seq);
  assert.equal(r.refused, true);
  assert.match(r.message, /^records: only Envydia systems may write records/);
  assert.match(r.call, /^records\.Set\(/);
  assert.equal(env.chain.trail.length, before.trail);
  assert.equal(env.chain.calls.length, before.calls, 'a simulation is never broadcast');
});

test('trying to write needs a real ledger entry of your own case', async () => {
  const env = setup();
  const s = await ready(env);
  await assert.rejects(env.game.tryWrite(s.sid, 99999), /no such ledger entry/);
  await assert.rejects(env.game.tryWrite('nope', 1), /no such case/);
});

test('realm source is read from the chain, only for the game\'s realms', async () => {
  const env = setup();
  const r = await env.game.source('aria');
  assert.equal(r.file, 'aria.gno');
  assert.equal(r.path, env.chain.paths.aria);
  assert.match(r.source, /Record amendments by ARIA today/);
  await assert.rejects(env.game.source('../../etc'), /unknown realm/);
});

test('no time limit: a case can still be solved after 40 minutes', async () => {
  const env = setup();
  const s = await ready(env);
  await env.game.state(s.sid, { begin: true });
  env.clock.advance(40 * 60_000);
  for (let i = 0; i < 5; i++) await env.game.tick();
  assert.equal(s.status, 'ready', 'the case is still open');
  const r = await env.game.accuse(s.sid, 'dana', s.keySeq);
  assert.equal(r.verdict, 'solved');
});

test('ARIA stops live edits once her night\'s work is done, and the case stays open', async () => {
  const env = setup();
  const s = await ready(env);
  await env.game.state(s.sid, { begin: true, viewed: ['badge', 'email:e1', 'email:e3', 'email:e4'] });
  env.clock.advance(ROUND_MS + 1000);
  const n = env.chain.trail.length;
  for (let i = 0; i < 5; i++) { env.clock.advance(70_000); await env.game.tick(); }
  assert.equal(env.chain.trail.length, n);
  assert.equal(s.status, 'ready');
});

test('the browser gets the time already spent, so a reload keeps the clock', async () => {
  const env = setup();
  const s = await ready(env);
  await env.game.state(s.sid, { begin: true });
  env.clock.advance(20 * 60_000);
  const st = await env.game.state(s.sid);
  assert.equal(st.elapsedMs, 20 * 60_000);
  assert.equal(st.remainingMs, 0, 'ARIA\'s live window is over');
});

test('wallet mode waits for a lagging node: the case is found once the chain shows it', async () => {
  const env = setup();
  const wallet = 'g1player0000000000000000000000000000000000';
  const open = await env.chain.call('casefile', 'Open', [1], { signer: wallet });
  const real = env.chain.evaluate.bind(env.chain);
  let misses = 2; // the first two reads come from a node that has not seen the transaction yet
  env.chain.evaluate = async (realm, expr) => (/^CaseJSON/.test(expr) && misses-- > 0 ? 'null' : real(realm, expr));
  const s = await ready(env, { mode: 'wallet', player: wallet, caseId: open.value });
  assert.equal(s.caseId, open.value);
});

test('wallet mode ignores a wrong case id from the wallet and finds the player\'s own waiting case', async () => {
  const env = setup();
  const wallet = 'g1player0000000000000000000000000000000000';
  const other = await env.chain.call('casefile', 'Open', [1], { signer: 'g1someoneelse' });
  const mine = await env.chain.call('casefile', 'Open', [1], { signer: wallet });
  const s = await ready(env, { mode: 'wallet', player: wallet, caseId: other.value });
  assert.equal(s.caseId, mine.value);
});

test('a case the wallet opened but never played is offered again, so nothing is signed twice', async () => {
  const env = setup();
  const wallet = 'g1player0000000000000000000000000000000000';
  assert.equal(await env.game.waiting(wallet), null);
  const open = await env.chain.call('casefile', 'Open', [1], { signer: wallet });
  assert.equal(await env.game.waiting(wallet), open.value);
  await ready(env, { mode: 'wallet', player: wallet, caseId: open.value });
  assert.equal(await env.game.waiting(wallet), null, 'once sealed it is no longer waiting');
});
