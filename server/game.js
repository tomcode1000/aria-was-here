// Game sessions. Each session is one on-chain case:
//   Open -> SyncAll (the night's records) -> ARIA's key edit -> Seed (seal the answer)
//   -> ARIA keeps editing while you play -> Accuse -> Reveal.
// The server holds the truth and the salt; the chain holds everything else.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateCase, fallbackCase } from './casegen.js';
import { applyTamper, describe, documents, recordLines, sealOf, textLibrary, keyOf } from './evidence.js';
import { suspectSystem, ariaSystem, objectionPrompt, fallbackObjection } from './prompts.js';

// ARIA edits live for this long after you badge in. There is no time limit: the case stays open until you accuse.
export const ROUND_MS = 15 * 60 * 1000;
const NOTES_LAUNDER = ['nightly sync correction', 'door controller re-sync', 'deduplicated entry', 'clock drift fix'];
const NOTES_DIRECT = ['formatting cleanup', 'typo fix', 'normalised record'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rand = (a, b) => a + Math.random() * (b - a);

export function createStore(dir = process.env.AWH_DATA || path.join(os.homedir(), '.awh', 'cases')) {
  return {
    save(chainid, caseId, data) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(path.join(dir, `${chainid}-${caseId}.json`), JSON.stringify(data), { mode: 0o600 });
    },
  };
}

export function createGame({ chain, llm, store = createStore(), now = () => Date.now(), timers = true, generate, pause = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const sessions = new Map();
  const trailCache = new Map(); // caseId -> { at, trail }
  const gen = generate || (() => generateCase(llm.chatJson));

  function view(s) {
    return { sid: s.sid, mode: s.mode, level: s.level, player: s.player, caseId: s.caseId, status: s.status, steps: s.steps, error: s.error };
  }

  async function step(s, label, fn) {
    const st = { label, state: 'pending' };
    s.steps.push(st);
    try {
      const r = await fn();
      Object.assign(st, { state: 'done', tx: r?.hash, height: r?.height, func: r ? `${r.realm}.${r.func}` : undefined });
      return r;
    } catch (e) {
      Object.assign(st, { state: 'failed', error: String(e.message || e) });
      throw e;
    }
  }

  // The newest case this wallet opened that is still waiting to be sealed.
  async function latestRequested(player) {
    const [opened] = await chain.evaluateAll('casefile', 'Stats()');
    for (let n = opened; n > Math.max(0, opened - 30); n--) {
      const c = JSON.parse(await chain.evaluate('casefile', `CaseJSON("c${n}")`));
      if (c && c.player === player && c.status === 'requested') return c.id;
    }
    return 'none';
  }

  async function prepare(s) {
    try {
      const caseP = gen().catch((e) => { console.warn('casegen failed, using CASE 00:', e.message); return fallbackCase(); });
      if (s.mode === 'guest') {
        const r = await step(s, 'Open a case file', () => chain.call('casefile', 'Open', [s.level], { recover: () => latestRequested(chain.operator) }));
        s.caseId = r.value;
      } else {
        // The node we read from can lag a few seconds behind the one that took the player's transaction,
        // and Adena does not always hand back the new case id: look for the wallet's waiting case, a few times.
        const mine = async (id) => {
          if (!id || id === 'none') return null;
          const c = await chain.evaluate('casefile', `CaseJSON(${JSON.stringify(id)})`).then(JSON.parse).catch(() => null);
          return c && c.player === s.player && c.status === 'requested' ? c : null;
        };
        let found = null;
        for (let i = 0; i < 6 && !found; i++) {
          if (i) await pause(2500);
          found = (await mine(s.caseId)) || (await mine(await latestRequested(s.player).catch(() => null)));
        }
        if (!found) throw new Error('that case is not waiting for this wallet');
        s.caseId = found.id;
        s.level = Math.max(1, Math.min(3, Number(found.level) || s.level));
        s.steps.push({ label: 'Open a case file (signed by your wallet)', state: 'done' });
      }
      s.statusText = 'ARIA is preparing your case…';
      const o = await caseP;
      s.orig = o;
      s.cur = structuredClone(o);
      s.lib = textLibrary(o);
      await step(s, 'Write the night\'s records', () =>
        chain.call('facilities', 'SyncAll', [s.caseId, recordLines(o).join('\n'), 'night records import'], { gasWanted: 90_000_000 }));
      const key = s.cur.tampers[0];
      s.pending = s.cur.tampers.slice(1);
      const w = applyTamper(s.cur, key, s.lib);
      const laundered = s.level >= 2;
      const r = await step(s, 'ARIA was here', () =>
        chain.call('aria', laundered ? 'Launder' : 'Amend', [s.caseId, w.key, w.value, laundered ? pick(NOTES_LAUNDER) : pick(NOTES_DIRECT)], { recover: () => lastSeq(s.caseId) }));
      s.keySeq = r.value;
      s.applied = [{ ...key, recordKey: w.key, seq: s.keySeq, key: true }];
      s.salt = crypto.randomBytes(12).toString('hex');
      const leaker = o.suspects.find((x) => x.id === o.leakerId);
      s.seal = sealOf(leaker.name, s.keySeq, s.salt);
      // Keep the answer before sealing it: if the server dies, the case can still be revealed.
      store.save(chain.chainid, s.caseId, { culprit: leaker.name, keySeq: s.keySeq, salt: s.salt, seal: s.seal, case: o });
      await step(s, 'Seal the answer', () => chain.call('casefile', 'Seed', [s.caseId, `Project ${o.codename}`.slice(0, 60), s.seal]));
      s.status = 'ready';
      s.startedAt = now();
      s.nextAt = now() + rand(40000, 50000);
    } catch (e) {
      s.status = 'error';
      s.error = String(e.message || e);
      console.warn('prepare', s.sid, s.error);
    }
  }

  function start({ level = 1, mode = 'guest', player, caseId }) {
    const sid = crypto.randomBytes(12).toString('hex');
    const s = { sid, mode, level: Math.max(1, Math.min(3, Number(level) || 1)), player: mode === 'guest' ? chain.operator : player, caseId, status: 'preparing', steps: [], viewed: new Set(), room: null, decoys: 0, busy: false, applied: [] };
    sessions.set(sid, s);
    s.ready = prepare(s);
    return s;
  }

  const get = (sid) => sessions.get(String(sid || ''));

  // The newest ledger entry of a case: what ARIA's edit returned, read back if the reply was lost.
  async function lastSeq(caseId) {
    trailCache.delete(caseId);
    const t = await trail(caseId, 0);
    return t.length ? Math.max(...t.map((e) => e.seq)) : null;
  }

  async function trail(caseId, maxAge = 2500) {
    const c = trailCache.get(caseId);
    if (c && now() - c.at < maxAge) return c.trail;
    const t = JSON.parse(await chain.evaluate('records', `TrailJSON(${JSON.stringify(caseId)})`));
    trailCache.set(caseId, { at: now(), trail: t });
    return t;
  }

  const describedTrail = async (s, maxAge) => (await trail(s.caseId, maxAge)).map((e) => describe(e, s.orig, s.lib)).sort((a, b) => a.seq - b.seq);

  function publicCase(o) {
    return {
      codename: o.codename, product: o.product, leak: o.leak, leakTime: o.leakTime,
      suspects: o.suspects.map(({ id, name, role, room, voice, look }) => ({ id, name, role, room, voice, look })),
    };
  }

  let hCache = { at: 0, h: null };
  async function heightNow() {
    if (now() - hCache.at < 3000) return hCache.h;
    hCache = { at: now(), h: await chain.height().catch(() => hCache.h) };
    return hCache.h;
  }

  async function state(sid, { viewed = [], room = null, begin = false } = {}) {
    const s = get(sid);
    if (!s) return null;
    // The clock starts when the player badges in, not while they read the briefing.
    if (begin && s.status === 'ready' && !s.begun) {
      s.begun = true;
      s.startedAt = now();
      s.nextAt = now() + rand(40000, 50000);
    }
    for (const k of viewed.slice(0, 60)) s.viewed.add(String(k));
    s.room = room;
    const out = view(s);
    out.statusText = s.statusText;
    if (s.status === 'preparing' || s.status === 'error') return out;
    out.case = publicCase(s.orig);
    out.caseTitle = `Project ${s.orig.codename}`;
    out.seal = s.seal;
    const t = await trail(s.caseId);
    out.docs = documents(s.orig, t, s.lib);
    out.ledger = t.map((e) => describe(e, s.orig, s.lib)).sort((a, b) => a.seq - b.seq);
    out.height = await heightNow();
    out.startedAt = s.startedAt;
    out.remainingMs = Math.max(0, ROUND_MS - (now() - s.startedAt)); // how long ARIA keeps editing live
    out.elapsedMs = Math.max(0, now() - s.startedAt);
    if (s.result) out.result = s.result;
    return out;
  }

  /* ───────── ARIA, live ───────── */
  async function tick() {
    for (const s of sessions.values()) {
      if (s.status !== 'ready' || s.busy || now() < s.nextAt) continue;
      if (now() - s.startedAt > ROUND_MS) continue; // she has done her night's work; the case stays open
      s.busy = true;
      let acted = true;
      try { acted = await liveEdit(s); } catch (e) { console.warn('aria edit', s.sid, e.message); } finally {
        s.busy = false;
        s.nextAt = now() + (acted ? rand(42000, 65000) : 8000); // nothing to edit yet: look again soon
      }
    }
  }

  async function liveEdit(s) {
    const clueRoom = (id) => s.orig.clues.find((c) => c.id === id)?.room;
    const ready = s.pending.filter((t) => {
      const k = t.doc === 'badge' ? 'badge' : keyOf(t.doc, t.id);
      if (!s.viewed.has(k)) return false;
      return t.doc !== 'clue' || s.room !== clueRoom(t.id); // the scene changes behind your back
    });
    if (!ready.length) {
      // Facilities also does honest work: a re-sync that changes nothing, signed by the operator.
      if (s.level >= 2 && s.decoys < 2 && s.viewed.has('badge')) {
        const touched = new Set(s.applied.map((a) => a.recordKey));
        const row = s.cur.badge.find((b) => !touched.has(keyOf('badge', b.id)) && Math.random() < 0.5) || s.cur.badge.find((b) => !touched.has(keyOf('badge', b.id)));
        if (row) {
          s.decoys++;
          const k = keyOf('badge', row.id);
          const cur = (await trail(s.caseId, 0)).filter((e) => e.key === k).at(-1);
          await chain.call('facilities', 'Sync', [s.caseId, k, cur.new, 'verified against door controller']);
          trailCache.delete(s.caseId);
          return true;
        }
      }
      return false;
    }
    const t = ready[0] === s.pending[0] && !s.applied.some((a) => !a.key) ? ready[0] : pick(ready);
    s.pending = s.pending.filter((x) => x !== t);
    const w = applyTamper(s.cur, t, s.lib);
    const launder = s.level >= 3 || (s.level === 2 && Math.random() < 0.7);
    const r = await chain.call('aria', launder ? 'Launder' : 'Amend', [s.caseId, w.key, w.value, launder ? pick(NOTES_LAUNDER) : pick(NOTES_DIRECT)], { recover: () => lastSeq(s.caseId) });
    s.applied.push({ ...t, recordKey: w.key, seq: r.value });
    trailCache.delete(s.caseId);
    return true;
  }

  /* ───────── talking ───────── */
  const clip = (s, n) => String(s ?? '').slice(0, n);
  const history = (h, n) => (Array.isArray(h) ? h : []).slice(-n).map((m) => ({ role: m.role === 'you' ? 'user' : 'assistant', content: clip(m.text, 600) }));

  async function askSuspect(sid, suspectId, hist) {
    const s = get(sid);
    if (!s?.orig) throw new Error('no case');
    const sus = s.orig.suspects.find((x) => x.id === suspectId);
    if (!sus) throw new Error('no such suspect');
    const msgs = history(hist, 16).map((m) => m.role === 'assistant' ? { ...m, content: JSON.stringify({ reply: m.content, mood: 'calm' }) } : m);
    const r = await llm.chatJson([{ role: 'system', content: suspectSystem(s.orig, sus) }, ...msgs], { temperature: 0.85, max_tokens: 220 });
    const mood = ['calm', 'nervous', 'angry', 'smug', 'sad'].includes(r.mood) ? r.mood : 'calm';
    return { reply: String(r.reply || '…').trim(), mood };
  }

  async function ariaEdits(s) {
    const lines = await describedTrail(s);
    return lines.filter((e) => e.aria);
  }

  async function askAria(sid, hist, transcripts = '') {
    const s = get(sid);
    if (!s?.orig) throw new Error('no case');
    const msgs = history(hist, 10).map((m) => m.role === 'assistant' ? { ...m, content: JSON.stringify({ reply: m.content }) } : m);
    if (msgs.length) msgs[msgs.length - 1].content += `\n\n[Context for ARIA — interview transcripts as currently stored:\n${clip(transcripts, 6000)}]`;
    const r = await llm.chatJson([{ role: 'system', content: ariaSystem(s.orig, await ariaEdits(s)) }, ...msgs], { temperature: 0.8, max_tokens: 260 });
    return { reply: String(r.reply || '✨').trim() };
  }

  async function objection(sid, suspectId, evidenceSeq, drafts = []) {
    const s = get(sid);
    if (!s?.orig) throw new Error('no case');
    const sus = s.orig.suspects.find((x) => x.id === suspectId);
    if (!sus) throw new Error('no such suspect');
    const d = (Array.isArray(drafts) ? drafts : []).slice(-6).map((x) => ({ text: clip(x.text, 200), target: clip(x.target, 40) }));
    const ev = (await describedTrail(s)).find((e) => e.seq === Number(evidenceSeq));
    try {
      const r = await llm.chatJson([{ role: 'system', content: ariaSystem(s.orig, await ariaEdits(s)) }, { role: 'user', content: objectionPrompt(s.orig, sus, ev, d) }], { temperature: 0.9, max_tokens: 300 });
      return { reply: String(r.reply || '').trim() || fallbackObjection(s.orig, sus, d) };
    } catch { return { reply: fallbackObjection(s.orig, sus, d) }; }
  }

  /* ───────── ending ───────── */
  async function accuse(sid, suspectId, evidenceSeq) {
    const s = get(sid);
    if (!s || s.status !== 'ready') throw new Error('case is not open');
    const sus = s.orig.suspects.find((x) => x.id === suspectId);
    if (!sus) throw new Error('no such suspect');
    s.status = 'accusing';
    try {
      if (s.mode === 'guest') {
        s.accuseTx = await chain.call('casefile', 'Accuse', [s.caseId, sus.name, Number(evidenceSeq)]);
      } else {
        const c = JSON.parse(await chain.evaluate('casefile', `CaseJSON(${JSON.stringify(s.caseId)})`));
        if (c.status !== 'accused') throw new Error('sign the warrant in your wallet first');
      }
      return await reveal(s);
    } catch (e) {
      s.status = 'ready';
      throw e;
    }
  }

  async function reveal(s) {
    const leaker = s.orig.suspects.find((x) => x.id === s.orig.leakerId);
    const r = await chain.call('casefile', 'Reveal', [s.caseId, leaker.name, s.keySeq, s.salt]);
    s.status = 'closed';
    return finish(s, r);
  }

  async function finish(s, revealTx) {
    const c = JSON.parse(await chain.evaluate('casefile', `CaseJSON(${JSON.stringify(s.caseId)})`));
    const addr = JSON.stringify(s.player);
    const [clearance, solved] = await Promise.all([chain.evaluate('badges', `Clearance(${addr})`), chain.evaluate('badges', `Solved(${addr})`)]);
    const ledger = await describedTrail(s, 0);
    const why = new Map(s.applied.map((a) => [a.seq, a.why]));
    const o = s.orig;
    const leaker = o.suspects.find((x) => x.id === o.leakerId);
    const goat = o.suspects.find((x) => x.id === o.scapegoatId);
    s.result = {
      verdict: c.status, chainCase: c, seal: s.seal, salt: s.salt, keySeq: s.keySeq, culprit: leaker.name,
      leaker: { id: leaker.id, name: leaker.name, look: leaker.look }, scapegoat: { id: goat.id, name: goat.name },
      truthSummary: o.truthSummary, clearance, solved,
      ariaEdits: ledger.filter((e) => e.aria).map((e) => ({ ...e, why: why.get(e.seq) || '', isKey: e.seq === s.keySeq })),
      accuseTx: s.accuseTx && { hash: s.accuseTx.hash, height: s.accuseTx.height },
      revealTx: revealTx && { hash: revealTx.hash, height: revealTx.height },
    };
    return s.result;
  }

  // Time ran out. A guest case is closed on chain with ARIA's version of events;
  // a wallet case stays open on chain (only its detective can accuse).
  async function timeout(sid) {
    const s = get(sid);
    if (!s || s.status !== 'ready') return s?.result || null;
    if (now() - s.startedAt < ROUND_MS - 5000) throw new Error('time is not up');
    const goat = s.orig.suspects.find((x) => x.id === s.orig.scapegoatId);
    s.status = 'accusing';
    if (s.mode === 'guest') {
      s.accuseTx = await chain.call('casefile', 'Accuse', [s.caseId, goat.name, s.keySeq]);
      return reveal(s);
    }
    s.status = 'expired';
    return finish(s, null);
  }

  if (timers) setInterval(() => { tick(); }, 2000).unref();
  // forget sessions six hours after they start (there is no time limit, but memory is not forever)
  if (timers) setInterval(() => { for (const [k, s] of sessions) if (s.startedAt && now() - s.startedAt > 6 * 3600_000) sessions.delete(k); }, 600_000).unref();

  /* ───────── lessons the player can run against the chain ───────── */
  // The detective tries to put a record back with a key of their own. Nothing is broadcast:
  // the chain runs the call and records refuses it, because only Envydia's programs may write.
  async function tryWrite(sid, seq) {
    const s = get(sid);
    if (!s || s.status !== 'ready') throw new Error('no such case');
    const e = (await trail(s.caseId)).find((x) => x.seq === Number(seq));
    if (!e) throw new Error('no such ledger entry');
    const r = await chain.simulate('records', 'Set', [s.caseId, e.key, e.old || e.new, 'restored by the detective']);
    return { refused: r.refused, message: r.message, call: `records.Set("${s.caseId}", "${e.key}", …)`, signer: chain.operator };
  }

  // A realm's code as the chain stores it.
  const SOURCES = ['aria', 'records', 'facilities', 'casefile', 'badges', 'archive'];
  const sources = new Map();
  async function source(realm) {
    if (!SOURCES.includes(realm)) throw new Error('unknown realm');
    if (!sources.has(realm)) {
      const p = chain.file(realm, `${realm}.gno`);
      sources.set(realm, p);
      p.catch(() => sources.delete(realm));
    }
    return { realm, path: chain.paths[realm], file: `${realm}.gno`, source: await sources.get(realm) };
  }

  // A case this wallet opened that was never set up (the tab closed, the testnet dropped out): play it instead of opening another.
  async function waiting(player) {
    const id = await latestRequested(player);
    return id === 'none' ? null : id;
  }

  return { start, get, state, tick, tryWrite, source, askSuspect, askAria, objection, accuse, timeout, sessions, publicCase, waiting };
}
