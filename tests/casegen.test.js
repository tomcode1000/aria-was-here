import test from 'node:test';
import assert from 'node:assert/strict';
import { validate, generateCase } from '../server/casegen.js';
import { CASE00 } from '../server/case00.js';

test('CASE 00 validates and its first tamper is the key edit: the leaker\'s scene entry moved onto the scapegoat', () => {
  const c = validate(CASE00);
  const key = c.tampers[0];
  assert.equal(key.doc, 'badge');
  assert.equal(key.field, 'person');
  assert.equal(key.after, 'Kai Morrow');
  assert.equal(c.badge.find((b) => b.id === key.id).person, 'Dana Okafor');
  assert.equal(c.badge.find((b) => b.id === key.id).door, 'Server Room B');
});

test('validate does not change its input', () => {
  const copy = structuredClone(CASE00);
  validate(CASE00);
  assert.deepEqual(CASE00, copy);
});

test('a key edit is made when the model forgot one', () => {
  const raw = structuredClone(CASE00);
  raw.tampers = raw.tampers.filter((t) => !(t.doc === 'badge' && t.field === 'person'));
  const c = validate(raw);
  const key = c.tampers[0];
  assert.equal(key.field, 'person');
  assert.equal(key.after, 'Kai Morrow');
  const row = c.badge.find((b) => b.id === key.id);
  assert.equal(row.person, 'Dana Okafor');
  assert.ok(!/lobby/i.test(row.door), 'the scene, not the lobby');
});

test('at most one ARIA edit per record', () => {
  const raw = structuredClone(CASE00);
  raw.tampers.push({ doc: 'badge', id: 'b6', field: 'dir', after: 'OUT', why: 'again' });
  raw.tampers.push({ doc: 'email', id: 'e4', field: 'subject', find: 'fab', replace: 'fib', why: 'again' });
  const c = validate(raw);
  const ids = c.tampers.map((t) => t.doc + t.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('ids the model invents are renumbered and tampers follow them', () => {
  const raw = structuredClone(CASE00);
  raw.badge.forEach((b, i) => { b.id = 'row-' + i; });
  raw.tampers.forEach((t) => { if (t.doc === 'badge') t.id = 'row-' + (Number(t.id.slice(1)) - 1); });
  const c = validate(raw);
  assert.deepEqual(c.badge.map((b) => b.id), c.badge.map((_, i) => 'b' + (i + 1)));
  assert.equal(c.tampers[0].id, 'b6');
});

test('tampers that do not match the evidence are dropped', () => {
  const raw = structuredClone(CASE00);
  raw.tampers.push({ doc: 'email', id: 'e1', field: 'body', find: 'not in the email', replace: 'x' });
  raw.tampers.push({ doc: 'badge', id: 'b99', field: 'person', after: 'x' });
  raw.tampers.push({ doc: 'vault', id: 'v1' });
  const c = validate(raw);
  assert.equal(c.tampers.length, validate(CASE00).tampers.length);
});

test('a case needs exactly three suspects and one leaker', () => {
  assert.throws(() => validate({ ...CASE00, suspects: CASE00.suspects.slice(0, 2) }), /suspects/);
  const two = structuredClone(CASE00);
  two.suspects[0].isLeaker = true;
  assert.throws(() => validate(two), /leaker count/);
});

test('a scapegoat that is the leaker is replaced by an innocent', () => {
  const c = validate({ ...structuredClone(CASE00), scapegoatId: 'dana' });
  assert.notEqual(c.scapegoatId, c.leakerId);
});

test('generateCase validates what the model returns', async () => {
  const fake = async (msgs) => { assert.match(msgs[0].content, /ARIA WAS HERE/); return structuredClone(CASE00); };
  const c = await generateCase(fake);
  assert.equal(c.tampers[0].field, 'person');
});
