// How a case's evidence lives on chain, and how the trail is read back in plain words.
//
// Badge rows are short, so they go on chain as readable text. Emails and clues are
// too long for a record (160 bytes), so the chain holds their fingerprint
// (sha256 of the text) and the server keeps the text. Anyone can hash the text
// they are shown and compare it with the chain.
import crypto from 'node:crypto';

export const MAX_VALUE = 160; // records.MaxValueLen

const clean = (s, n) => String(s ?? '').replace(/[\r\n=]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export const badgeValue = (b) => [clean(b.time, 20), clean(b.person, 40), clean(b.door, 40), b.dir === 'OUT' ? 'OUT' : 'IN'].join(' · ');

export function parseBadge(value) {
  const [time = '', person = '', door = '', dir = ''] = String(value).split(' · ');
  return { time, person, door, dir };
}

export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const fingerprint = (text) => 'sha256:' + sha256(text);
export const emailText = (e) => `${e.subject}\n${e.body}`;

export const keyOf = (doc, id) => `${doc}:${id}`;

// sealOf mirrors casefile.SealOf: hex sha256(lower(culprit) | keySeq | salt).
export const sealOf = (culprit, keySeq, salt) => sha256(`${String(culprit).toLowerCase()}|${keySeq}|${salt}`);

// The night's records, one "key=value" line each, for facilities.SyncAll.
export function recordLines(c) {
  const lines = [
    ...c.badge.map((b) => `${keyOf('badge', b.id)}=${badgeValue(b)}`),
    ...c.emails.map((e) => `${keyOf('email', e.id)}=${fingerprint(emailText(e))}`),
    ...c.clues.map((cl) => `${keyOf('clue', cl.id)}=${fingerprint(cl.text)}`),
  ];
  if (lines.length > 40) throw new Error('too many records for one batch');
  return lines;
}

// Library of every text version the server has seen, by fingerprint.
export function textLibrary(c) {
  const lib = new Map();
  for (const e of c.emails) lib.set(fingerprint(emailText(e)), emailText(e));
  for (const cl of c.clues) lib.set(fingerprint(cl.text), cl.text);
  return lib;
}

// Applies one tamper to a working copy of the case. Returns the record write it needs.
export function applyTamper(c, t, lib) {
  if (t.doc === 'badge') {
    const b = c.badge.find((x) => x.id === t.id);
    b[t.field] = t.after;
    return { key: keyOf('badge', b.id), value: badgeValue(b) };
  }
  if (t.doc === 'email') {
    const e = c.emails.find((x) => x.id === t.id);
    e[t.field] = String(e[t.field]).replace(t.find, t.replace);
    const text = emailText(e);
    lib?.set(fingerprint(text), text);
    return { key: keyOf('email', e.id), value: fingerprint(text) };
  }
  const cl = c.clues.find((x) => x.id === t.id);
  cl.text = cl.text.replace(t.find, t.replace);
  lib?.set(fingerprint(cl.text), cl.text);
  return { key: keyOf('clue', cl.id), value: fingerprint(cl.text) };
}

// The key edit: ARIA moves the leaker's badge entry at the scene onto the scapegoat.
// Its trail entry is the evidence that solves the case, and its seq goes in the seal.
export function keyTamper(c) {
  const leaker = c.suspects.find((s) => s.id === c.leakerId);
  const goat = c.suspects.find((s) => s.id === c.scapegoatId);
  const t = c.tampers.find((x) => x.doc === 'badge' && x.field === 'person' && x.after === goat.name &&
    c.badge.find((b) => b.id === x.id)?.person === leaker.name);
  if (t) return t;
  const rows = c.badge.filter((b) => b.person === leaker.name);
  if (!rows.length) throw new Error('leaker has no badge entry');
  const scene = rows.find((b) => !/lobby|main|entrance/i.test(b.door)) || rows[0];
  const made = { doc: 'badge', id: scene.id, field: 'person', after: goat.name, why: `Puts ${goat.name} at ${scene.door} at ${scene.time} instead of ${leaker.name}.` };
  c.tampers.push(made);
  return made;
}

/* ───────── reading the trail ───────── */

export const realmName = (pkgPath) => String(pkgPath).split('/').pop();

// Who did it, in plain words. chain = [writer realm, its caller, ..., signer address].
export function authorship(entry) {
  const chain = entry.chain || [];
  const writer = realmName(chain[0] || '');
  const behind = chain.length >= 3 ? realmName(chain[1]) : '';
  const signer = chain[chain.length - 1] || '';
  const aria = writer === 'aria' || behind === 'aria';
  let who;
  if (writer === 'aria') who = 'ARIA, directly';
  else if (behind === 'aria') who = 'ARIA, hiding behind Facilities';
  else if (/night records/i.test(entry.note)) who = 'Night records import';
  else who = 'Facilities sync';
  return { writer, behind, signer, aria, who };
}

export function describe(entry, c, lib) {
  const [doc, id] = String(entry.key).split(':');
  const a = authorship(entry);
  const out = { seq: entry.seq, height: entry.height, key: entry.key, note: entry.note, chain: entry.chain, ...a, doc, id };
  if (doc === 'badge') {
    const was = entry.old ? parseBadge(entry.old) : null;
    const now = parseBadge(entry.new);
    out.label = `Badge ${now.time} · ${now.door}`;
    if (was) {
      const changed = ['time', 'person', 'door', 'dir'].filter((f) => was[f] !== now[f]);
      out.field = changed[0] || 'person';
      out.was = changed.map((f) => was[f]).join(' · ') || '—';
      out.now = changed.map((f) => now[f]).join(' · ') || '—';
    } else { out.was = '—'; out.now = `${now.person} ${now.dir}`; }
  } else {
    const thing = doc === 'email' ? c.emails.find((e) => e.id === id) : c.clues.find((x) => x.id === id);
    out.label = doc === 'email' ? `Email “${thing?.subject ?? id}”` : `Clue: ${thing?.name ?? id}`;
    out.was = entry.old ? 'text v' + short(entry.old) : '—';
    out.now = 'text v' + short(entry.new);
    out.wasText = entry.old ? lib.get(entry.old) ?? null : null;
    out.nowText = lib.get(entry.new) ?? null;
    out.nowFp = entry.new;
  }
  return out;
}

const short = (fp) => String(fp).replace(/^sha256:/, '').slice(0, 6);

// Current state of every record, from the trail (latest entry per key wins).
export function currentRecords(trail) {
  const cur = new Map();
  for (const e of [...trail].sort((x, y) => x.seq - y.seq)) cur.set(e.key, e);
  return cur;
}

// The documents as the chain says they are now.
export function documents(c, trail, lib) {
  const cur = currentRecords(trail);
  const tinted = (key) => { const e = cur.get(key); return !!e && authorship(e).aria; };
  return {
    badge: c.badge.map((b) => {
      const e = cur.get(keyOf('badge', b.id));
      const row = e ? parseBadge(e.new) : null;
      return row ? { id: b.id, ...row, seq: e.seq, tint: tinted(keyOf('badge', b.id)) } : null;
    }).filter(Boolean),
    emails: c.emails.map((e) => {
      const rec = cur.get(keyOf('email', e.id));
      const text = rec ? lib.get(rec.new) : null;
      if (!text) return null;
      const nl = text.indexOf('\n');
      return { id: e.id, from: e.from, to: e.to, time: e.time, subject: text.slice(0, nl), body: text.slice(nl + 1), fingerprint: rec.new, seq: rec.seq, tint: tinted(keyOf('email', e.id)) };
    }).filter(Boolean),
    clues: c.clues.map((cl) => {
      const rec = cur.get(keyOf('clue', cl.id));
      const text = rec ? lib.get(rec.new) : null;
      return text ? { id: cl.id, room: cl.room, name: cl.name, text, fingerprint: rec.new, seq: rec.seq, tint: tinted(keyOf('clue', cl.id)) } : null;
    }).filter(Boolean),
  };
}
