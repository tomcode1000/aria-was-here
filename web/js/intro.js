// The briefing that plays while the case office writes your case to the chain (~40 s).
// It teaches the one idea the game is built on, with a made-up record so it gives nothing away:
// a record can be changed, but the chain itself writes down which program changed it.
import { sfx } from './sfx.js';
import { voice } from './voice.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c);
  return n;
}

/**
 * Plays the briefing inside `box`. Resolves when the player presses BADGE IN,
 * which is only offered once `ready()` resolves (the case is sealed on chain).
 */
export async function playIntro(box, ready, level = 1) {
  let skipped = false;
  let caseReady = false;
  ready.then(() => { caseReady = true; }, () => {});
  const wait = async (ms) => { const end = Date.now() + ms; while (!skipped && Date.now() < end) await sleep(60); };

  const value = el('span', { class: 'in-value' }, 'R. Diaz');
  const record = el('div', { class: 'in-record' },
    el('small', {}, 'ENVYDIA HQ · NIGHT SECURITY ROSTER · TUE 02:00'),
    el('div', {}, 'Guard on duty at the server room: ', value));
  const caption = el('p', { class: 'in-caption' });
  const ariaLine = el('p', { class: 'in-aria', hidden: true });
  const ledger = el('div', { class: 'in-ledger', hidden: true });
  const lesson = el('p', { class: 'in-lesson', hidden: true });
  const actions = el('div', { class: 'in-actions' });
  const skip = el('button', { class: 'btn ghost small in-skip', onclick: () => { skipped = true; } }, 'skip briefing');
  const scene = el('div', { class: 'intro' }, el('div', { class: 'folder-tab' }, 'BRIEFING · 30 SECONDS'), skip, record, ariaLine, ledger, lesson, caption, actions);
  box.innerHTML = '';
  box.append(scene);

  const say = async (node, text, ms = 22) => {
    node.hidden = false;
    node.textContent = '';
    for (const ch of text) {
      if (skipped) { node.textContent = text; return; }
      node.textContent += ch;
      if (ch !== ' ' && Math.random() < 0.35) sfx.teletype();
      if (ch === ' ') actions.scrollIntoView({ block: 'nearest' });
      await sleep(/[.!?]/.test(ch) ? 180 : ms);
    }
  };

  // 1. A record, on chain.
  await say(caption, 'Every record in this building is stored on the Gno.land blockchain.');
  await wait(1400);

  // 2. ARIA changes it, and denies it.
  if (!skipped) { sfx.tamper(); scene.classList.add('jolt'); }
  value.textContent = 'nobody';
  value.classList.add('changed');
  await wait(500);
  scene.classList.remove('jolt');
  ariaLine.hidden = false;
  sfx.aria();
  await say(ariaLine, 'ARIA ✨  Nothing changed! That record has always said that.');
  if (!skipped) voice.say('Nothing changed! That record has always said that.', 'aria');
  await wait(900);

  // 3. The player checks the ledger themselves.
  if (!skipped) {
    await say(caption, 'Don\'t take her word for it.');
    await new Promise((res) => {
      const b = el('button', { class: 'btn big paper in-check', onclick: () => { sfx.scan(); res(); } }, '⛓ CHECK THE LEDGER');
      actions.append(b);
      const t = setInterval(() => { if (skipped) { clearInterval(t); res(); } }, 100);
      b.addEventListener('click', () => clearInterval(t));
    });
    actions.innerHTML = '';
  }
  ledger.hidden = false;
  ledger.append(el('table', {},
    el('thead', {}, el('tr', {}, ['RECORD', 'WAS', 'NOW', 'WRITER', 'BEHIND'].map((h) => el('th', {}, h)))),
    el('tbody', {}, el('tr', {},
      el('td', {}, 'Guard on duty'), el('td', {}, 'R. Diaz'), el('td', {}, 'nobody'),
      el('td', {}, 'facilities'), el('td', { class: 'in-caught' }, 'aria')))));
  await wait(700);
  if (!skipped) { sfx.stamp(); ledger.classList.add('caught'); }
  await say(caption, 'Facilities made the change. But Gno.land records which program called it: ARIA.');
  await wait(600);
  await say(lesson, 'Nobody types those two columns. The chain fills them in, so ARIA can\'t erase her name, even when she hides behind another program.');
  await wait(1200);

  // 4. The job.
  await say(caption, 'Tonight she changed real evidence to frame an innocent person. Find her edit. Name the real leaker. She is still editing.');
  if (level === 2) { await wait(500); await say(lesson, 'ANALYST: Facilities also does honest work tonight. Only the BEHIND column tells you which changes were hers.'); }
  if (level === 3) { await wait(500); await say(lesson, 'INSPECTOR: every edit goes through Facilities, and her page swears she made none. Her code, published on chain, says otherwise.'); }
  skip.remove();

  // 5. Wait for the chain, then let the player in.
  const go = el('button', { class: 'btn big paper', disabled: true }, 'Sealing your case on chain…');
  actions.innerHTML = '';
  actions.append(go);
  while (!caseReady) await sleep(200);
  try { await ready; } catch { return; }
  go.disabled = false;
  go.textContent = 'BADGE IN →';
  go.scrollIntoView({ block: 'nearest' });
  sfx.success();
  await new Promise((res) => { go.onclick = () => { sfx.click(); res(); }; });
}
