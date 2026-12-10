import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { badgeValue, parseBadge, fingerprint, emailText, sealOf, recordLines, textLibrary, applyTamper, authorship, describe, documents, MAX_VALUE } from '../server/evidence.js';
import { validate } from '../server/casegen.js';
import { CASE00 } from '../server/case00.js';

const run = JSON.parse(fs.readFileSync(new URL('../docs/runs/2026-12-10T11-44-18Z-live-case.json', import.meta.url)));

test('sealOf matches the seal the chain stored for live case c4', () => {
  assert.equal(sealOf(run.readBack.case.culprit, run.readBack.case.keySeq, run.salt), run.seal);
  assert.equal(run.readBack.case.seal, run.seal);
});

test('sealOf ignores the culprit name case, like casefile.SealOf', () => {
  assert.equal(sealOf('R. OKAFOR', 8, 'x'), sealOf('r. okafor', 8, 'x'));
  assert.notEqual(sealOf('r. okafor', 8, 'x'), sealOf('r. okafor', 9, 'x'));
});

test('badge rows round-trip through their on-chain text', () => {
  const b = { time: 'Tue 02:09', person: 'Dana Okafor', door: 'Server Room B', dir: 'IN' };
  assert.equal(badgeValue(b), 'Tue 02:09 · Dana Okafor · Server Room B · IN');
  assert.deepEqual(parseBadge(badgeValue(b)), b);
});

test('badge values cannot break the batch format or overflow a record', () => {
  const v = badgeValue({ time: 'x'.repeat(99), person: 'a=b\nc', door: 'y'.repeat(99), dir: 'sideways' });
  assert.ok(!v.includes('\n') && !v.includes('='));
  assert.ok(Buffer.byteLength(v) <= MAX_VALUE);
  assert.ok(v.endsWith(' · IN'));
});

test('every CASE 00 record fits one SyncAll batch and one record', () => {
  const c = validate(CASE00);
  const lines = recordLines(c);
  assert.equal(lines.length, c.badge.length + c.emails.length + c.clues.length);
  const keys = new Set();
  for (const l of lines) {
    const i = l.indexOf('=');
    assert.ok(i > 0);
    assert.ok(!l.includes('\n'));
    assert.ok(Buffer.byteLength(l.slice(i + 1)) <= MAX_VALUE, l);
    keys.add(l.slice(0, i));
  }
  assert.equal(keys.size, lines.length);
});

test('emails and clues go on chain as sha256 fingerprints of their text', () => {
  const c = validate(CASE00);
  const lines = recordLines(c);
  const e1 = lines.find((l) => l.startsWith('email:e1='));
  assert.equal(e1.slice('email:e1='.length), fingerprint(emailText(c.emails[0])));
  assert.match(e1, /=sha256:[0-9a-f]{64}$/);
});

test('applyTamper changes the working copy and gives the record write', () => {
  const c = validate(CASE00);
  const lib = textLibrary(c);
  const t = c.tampers.find((x) => x.doc === 'email');
  const before = fingerprint(emailText(c.emails.find((e) => e.id === t.id)));
  const w = applyTamper(c, t, lib);
  assert.equal(w.key, `email:${t.id}`);
  assert.notEqual(w.value, before);
  assert.ok(lib.get(w.value).includes(t.replace));
  assert.ok(lib.has(before), 'the original text stays readable');
});

const P = 'gno.land/r/g1x/envydia';
const entry = (over) => ({ seq: 1, height: 10, case: 'c1', key: 'badge:b6', old: '', new: 'Tue 02:09 · Dana Okafor · Server Room B · IN', note: '', chain: [`${P}/facilities`, 'g1op'], ...over });

test('authorship reads the caller chain in plain words', () => {
  assert.equal(authorship(entry({ note: 'night records import' })).who, 'Night records import');
  assert.equal(authorship(entry({ chain: [`${P}/aria`, 'g1op'] })).who, 'ARIA, directly');
  const l = authorship(entry({ chain: [`${P}/facilities`, `${P}/aria`, 'g1op'] }));
  assert.equal(l.who, 'ARIA, hiding behind Facilities');
  assert.deepEqual([l.writer, l.behind, l.signer, l.aria], ['facilities', 'aria', 'g1op', true]);
  const honest = authorship(entry({ note: 'verified against door controller' }));
  assert.equal(honest.who, 'Facilities sync');
  assert.equal(honest.aria, false);
});

test('describe shows only the badge field that changed', () => {
  const c = validate(CASE00);
  const d = describe(entry({ old: 'Tue 02:09 · Dana Okafor · Server Room B · IN', new: 'Tue 02:09 · Kai Morrow · Server Room B · IN', chain: [`${P}/facilities`, `${P}/aria`, 'g1op'] }), c, textLibrary(c));
  assert.equal(d.label, 'Badge Tue 02:09 · Server Room B');
  assert.equal(d.was, 'Dana Okafor');
  assert.equal(d.now, 'Kai Morrow');
  assert.equal(d.field, 'person');
});

test('describe gives both texts of an edited email so the player can diff and hash them', () => {
  const c = validate(CASE00);
  const lib = textLibrary(c);
  const orig = fingerprint(emailText(c.emails[3]));
  const t = c.tampers.find((x) => x.doc === 'email' && x.id === 'e4');
  const w = applyTamper(structuredClone(c), t, lib);
  const d = describe(entry({ key: 'email:e4', old: orig, new: w.value }), c, lib);
  assert.equal(d.label, 'Email “fab sim”');
  assert.ok(d.wasText.includes('Leaving early'));
  assert.ok(d.nowText.includes('Staying late'));
});

test('documents follow the latest record on chain and tint ARIA\'s edits', () => {
  const c = validate(CASE00);
  const lib = textLibrary(c);
  const trail = recordLines(c).map((l, i) => { const k = l.indexOf('='); return entry({ seq: i + 1, key: l.slice(0, k), new: l.slice(k + 1), note: 'night records import' }); });
  trail.push(entry({ seq: 99, key: 'badge:b6', old: 'x', new: 'Tue 02:09 · Kai Morrow · Server Room B · IN', chain: [`${P}/facilities`, `${P}/aria`, 'g1op'] }));
  const d = documents(c, trail, lib);
  const b6 = d.badge.find((b) => b.id === 'b6');
  assert.equal(b6.person, 'Kai Morrow');
  assert.equal(b6.tint, true);
  assert.equal(b6.seq, 99);
  assert.equal(d.badge.find((b) => b.id === 'b5').tint, false);
  assert.equal(d.emails.length, c.emails.length);
  assert.equal(d.emails[0].subject, c.emails[0].subject);
  assert.equal(d.clues.length, c.clues.length);
});
