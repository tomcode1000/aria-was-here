import { api, sha256, shortAddr } from './api.js';
import { wallet, accuseFromWallet } from './wallet.js';
import { sfx } from './sfx.js';
import { portraitEl } from './portraits.js';
import { createWorld } from './world.js';
import { voice } from './voice.js';

/* ───────────────────────── helpers ───────────────────────── */
const $ = (s, r = document) => r.querySelector(s);
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const realm = (name) => el('span', { class: name === 'aria' ? 'pink' : '' }, name || '—');

function wordDiff(a, b) {
  const A = String(a).split(/(\s+)/), B = String(b).split(/(\s+)/);
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Int16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = el('span', { class: 'diff' });
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { out.append(A[i]); i++; j++; }
    else if (i < n && (j >= m || dp[i + 1][j] >= dp[i][j + 1])) { if (A[i].trim()) out.append(el('del', {}, A[i])); else out.append(A[i]); i++; }
    else { if (B[j].trim()) out.append(el('ins', {}, B[j])); else out.append(B[j]); j++; }
  }
  return out;
}

/* ───────────────────────── state ───────────────────────── */
let S = null;
const wins = {};
let zTop = 20;
let cascade = 0;
let tickTimer = null;
let pollTimer = null;
let world = null;
const REPO = 'https://github.com/tomcode1000/aria-was-here/blob/main/gno/r/ariawashere';

// ARIA's fixed lines: fetched early so the voice is ready the moment they show.
export const ARIA_HELLO = `Hi! I'm ARIA ✨ I run this building tonight. Every record here is stored on the Gno.land chain, so it's all verified and secure! Start with the badge kiosk in the lobby, then walk up to anyone and press E to talk.`;
const ARIA_BYE = 'Thank you for using Envydia OS. According to my records, ARIA was never here.';

export function startGame(st, { register, mode }) {
  S = {
    sid: st.sid, mode, reg: register, caseId: st.caseId, player: st.player, level: st.level,
    pub: st.case, title: st.caseTitle, seal: st.seal, docs: st.docs, ledger: st.ledger, height: st.height || register.height,
    clearanceBefore: mode === 'wallet' ? null : register.guestClearance,
    suspect: (id) => S.pub.suspects.find((s) => s.id === id),
    chats: Object.fromEntries(st.case.suspects.map((s) => [s.id, []])),
    moods: Object.fromEntries(st.case.suspects.map((s) => [s.id, 'calm'])),
    pendingReply: {},
    viewed: new Set(),
    known: new Set(st.ledger.map((e) => e.seq)),
    ariaSeen: 0,
    selClue: null, selEmail: null, selSuspect: st.case.suspects[0].id,
    ledgerFilter: null, ledgerSel: null, showImport: false,
    warrant: { suspect: null, evidence: null },
    notes: '', drafts: [], aria: [], ariaBusy: false,
    startedAt: Date.now() - (st.elapsedMs ?? 0),
    penalty: 0, over: false,
    caught: false, triedWrite: false, readCode: false, leadIdx: -1, leadAt: Date.now(), nudged: -1, warned: new Set(),
  };
  document.body.classList.add('playing');
  $('#boot').hidden = true;
  $('#desktop').hidden = false;
  $('#stage').hidden = true;
  $('#windows').innerHTML = '';
  for (const k of Object.keys(wins)) delete wins[k];
  cascade = 0;
  buildIcons();
  buildTaskbar();
  setupEye();
  sfx.startDrone();
  world?.destroy();
  world = createWorld($('#world'), { suspects: S.pub.suspects, clues: S.docs.clues }, {
    talk: (id) => talkTo(id),
    inspect: (id) => { S.selClue = id; if (wins.inspect) { wins.inspect.render(); focusWin('inspect'); } else openApp('inspect'); },
    open: (id) => openApp(id),
    frozen: () => !$('#stage').hidden || !!document.querySelector('.modal'),
    pending: (id) => !!S.pendingReply[id],
    talkedTo: (id) => S.chats[id].length > 0,
    clueSeen: (id) => S.viewed.has(`clue:${id}`),
    clock: () => {
      const e = Math.floor((Date.now() - S.startedAt + S.penalty) / 1000);
      return `WED 03:${String(Math.min(59, Math.floor(e / 60))).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`;
    },
    tickNear: (dists) => {
      if (!wins.interro) return;
      const d = dists.find(([id]) => id === S.selSuspect);
      if (d && d[1] > 72) closeWin('interro');
    },
  });
  if (new URLSearchParams(location.search).has('demo')) installDemoHooks();
  openApp('case');
  renderLeads();
  ariaPush(ARIA_HELLO);
  voice.prefetch(ARIA_BYE, 'aria');
  clearInterval(tickTimer);
  tickTimer = setInterval(tick, 1000);
  clearInterval(pollTimer);
  pollTimer = setInterval(poll, 3500);
  tick();
}

/* ───────────────────────── chain sync ───────────────────────── */
let polling = false;
async function poll() {
  if (!S || S.over || polling) return;
  polling = true;
  try {
    const st = await api('/api/state', { sid: S.sid, viewed: [...S.viewed], room: world?.room() ?? null });
    if (!S || S.over) return;
    S.docs = st.docs;
    S.height = st.height || S.height;
    const fresh = st.ledger.filter((e) => !S.known.has(e.seq));
    S.ledger = st.ledger;
    for (const e of fresh) {
      S.known.add(e.seq);
      if (e.aria) onAriaEdit(e); else sfx.blip();
    }
    if (fresh.length) refresh('badge', 'mail', 'inspect', 'ledger', 'accuse');
    updateTaskbar();
  } catch { /* the chain or server blinked; try again next time */ } finally { polling = false; }
}

function onAriaEdit(e) {
  S.ariaSeen++;
  eyeFlash();
  sfx.tamper();
  const first = S.ariaSeen === 1;
  if (first || Math.random() < 0.5) {
    setTimeout(() => {
      if (!S || S.over) return;
      ariaPush(first
        ? `I took the liberty of cleaning up the ${e.label.toLowerCase()} record for you ✨ You'll find it's much more… helpful now.`
        : pick([`Psst — you might want to re-read the ${e.label.toLowerCase()} record. Something stood out to me ✨`, `I tidied up a record for you. Facilities does most of the work, really!`, `Have you looked at the ${e.label.toLowerCase()} lately? Just a thought 👀`]));
    }, first ? rand(4000, 6000) : rand(6000, 12000));
  }
}

/* ───────────────────────── desktop chrome ───────────────────────── */
const APPS = {
  case: { icon: '▤', label: 'Case file', title: 'CASE FILE', w: 480, h: 470, hud: true, skin: 'card' },
  notes: { icon: '✎', label: 'Notes', title: 'MY NOTES', w: 380, h: 380, hud: true, skin: 'pad' },
  aria: { icon: '◉', label: 'ARIA', title: 'ARIA', w: 400, h: 500, hud: true, skin: 'crt aria-skin' },
  ledger: { icon: '⛓', label: 'Ledger', title: 'LEDGER', w: 820, h: 520, hud: true, skin: 'ledger' },
  interro: { icon: '☏', label: 'Interview', title: 'INTERVIEW', w: 560, h: 520, dock: 'right', skin: 'crt' },
  inspect: { icon: '⌕', label: 'Inspect', title: 'EVIDENCE', w: 440, h: 340, dock: 'right', skin: 'card' },
  mail: { icon: '✉', label: 'Mail', title: 'MAIL ARCHIVE · MON/TUE', w: 680, h: 470, skin: 'paper' },
  badge: { icon: '⌸', label: 'Badge log', title: 'BADGE ACCESS LOG · HQ', w: 600, h: 460, skin: 'paper' },
  source: { icon: '{}', label: 'Her code', title: 'ARIA\'S CODE · READ FROM GNO.LAND', w: 680, h: 540, skin: 'ledger' },
  accuse: { icon: '⚖', label: 'Warrant', title: 'WARRANT OF ACCUSATION', w: 640, h: 640, skin: 'paper warrant' },
};

function talkTo(id) {
  S.selSuspect = id;
  const s = S.suspect(id);
  if (wins.interro) { wins.interro.el.querySelector('.win-title').textContent = `☏ INTERVIEW — ${s.name.toUpperCase()}`; wins.interro.render(); focusWin('interro'); }
  else openApp('interro');
  setTimeout(() => wins.interro?.body.querySelector('.chat-in')?.focus(), 30);
}

function buildIcons() {
  const box = $('#icons');
  box.innerHTML = '';
  for (const [id, a] of Object.entries(APPS)) {
    if (!a.hud) continue;
    box.append(el('button', { class: 'icon', onclick: () => openApp(id) }, el('span', { class: 'glyph' }, a.icon), el('span', { class: 'lbl' }, a.label)));
  }
}

function buildTaskbar() {
  const panel = $('#mixer');
  $('#mute').onclick = (e) => { e.stopPropagation(); panel.hidden = !panel.hidden; sfx.blip(); };
  document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && e.target !== $('#mute')) panel.hidden = true; });
  const v = sfx.getVolumes();
  for (const k of ['music', 'amb', 'sfx']) {
    const r = panel.querySelector(`[data-vol="${k}"]`);
    r.value = Math.round(v[k] * 100);
    r.oninput = () => sfx.setVolume(k, r.value / 100);
  }
  const vr = panel.querySelector('[data-vol="voice"]');
  vr.checked = voice.on;
  vr.onchange = () => { if (vr.checked !== voice.on) voice.toggle(); };
  panel.querySelector('#mute-all').onclick = () => {
    const m = sfx.toggleMute();
    panel.querySelector('#mute-all').textContent = m ? 'UNMUTE ALL' : 'MUTE ALL';
    $('#mute').textContent = m ? '🔇' : '🔊';
    if (m) voice.stop(); else sfx.startDrone();
  };
  $('#tb-ledger').onclick = () => { S.ledgerFilter = null; openApp('ledger'); };
  $('#tb-wallet').title = S.mode === 'wallet' ? 'Your Adena wallet' : 'Guest: the game server\'s wallet signs for you';
}

function updateTaskbar() {
  const spent = elapsedMs();
  const mm = Math.floor(spent / 60000), ss = Math.floor((spent % 60000) / 1000);
  $('#timer').textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  const elapsedMin = Math.floor((Date.now() - S.startedAt + S.penalty) / 60000);
  $('#clock').textContent = `WED 03:${String(Math.min(59, elapsedMin)).padStart(2, '0')}`;
  $('#tb-case').textContent = `CASE ${S.caseId}`;
  $('#tb-ledger').querySelector('b').textContent = S.ledger.length;
  $('#tb-block').textContent = `BLOCK ${S.height}`;
  $('#tb-wallet').textContent = `WALLET ${shortAddr(S.player)}${S.mode === 'wallet' ? '' : ' (guest)'}`;
  const chips = $('#chips');
  chips.innerHTML = '';
  for (const [id, w] of Object.entries(wins)) chips.append(el('button', { class: `chip ${w.el.classList.contains('focused') ? 'on' : ''}`, onclick: () => focusWin(id) }, APPS[id].label));
}

// Time on the case, including the minute added for each reconsidered accusation. No limit: it is your score.
const elapsedMs = () => Math.max(0, Date.now() - S.startedAt + S.penalty);

/* ───────────────────────── window manager ───────────────────────── */
function openApp(id) {
  if (!S || S.over) return;
  if (wins[id]) { focusWin(id); wins[id].render(); return; }
  const a = APPS[id];
  const vw = window.innerWidth, vh = window.innerHeight - 44;
  const w = Math.min(a.w, vw - 24), hgt = Math.min(a.h, vh - 24);
  let x = Math.max(8, Math.min(vw - w - 8, 130 + cascade * 34));
  let y = Math.max(8, Math.min(vh - hgt - 8, 24 + cascade * 28));
  if (a.dock === 'right') { x = Math.max(8, vw - w - 12); y = Math.max(8, Math.min(90, vh - hgt - 8)); }
  else cascade = (cascade + 1) % 7;
  const title = id === 'interro' ? `INTERVIEW — ${S.suspect(S.selSuspect).name.toUpperCase()}` : id === 'ledger' ? `LEDGER · CASE ${S.caseId} · READ FROM GNO.LAND` : a.title;
  const body = el('div', { class: 'win-body' });
  const bar = el('div', { class: 'win-bar' },
    el('span', { class: 'win-title' }, `${a.icon} ${title}`),
    el('button', { class: 'win-x', title: 'close', onclick: (e) => { e.stopPropagation(); closeWin(id); } }, '×'));
  const win = el('div', { class: `win ${a.skin || ''} opening`, style: `left:${x}px;top:${y}px;width:${w}px;height:${hgt}px` }, bar, body, el('span', { class: 'brackets' }));
  win.addEventListener('pointerdown', () => focusWin(id));
  win.addEventListener('pointerup', (e) => {
    if (e.target.closest('input, textarea, button, select, label, a, .win-bar, tr')) return;
    if (window.getSelection()?.toString()) return;
    win.querySelector('.chat-in, textarea.notes')?.focus();
  });
  dragify(win, bar);
  $('#windows').append(win);
  setTimeout(() => win.classList.remove('opening'), 250);
  const render = () => RENDER[id](body);
  wins[id] = { el: win, body, render };
  render();
  focusWin(id);
  sfx.open(a.skin || '');
}

function closeWin(id) {
  const w = wins[id];
  if (!w) return;
  w.el.classList.add('closing');
  setTimeout(() => w.el.remove(), 160);
  delete wins[id];
  sfx.close(APPS[id].skin || '');
  updateTaskbar();
}

function focusWin(id) {
  for (const w of Object.values(wins)) w.el.classList.remove('focused');
  const w = wins[id];
  if (!w) return;
  w.el.classList.add('focused');
  w.el.style.zIndex = ++zTop;
  updateTaskbar();
}

function dragify(win, handle) {
  let sx, sy, ox, oy, dragging = false;
  handle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    dragging = true; sx = e.clientX; sy = e.clientY; ox = win.offsetLeft; oy = win.offsetTop;
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    win.style.left = Math.max(-win.offsetWidth + 80, Math.min(window.innerWidth - 80, ox + e.clientX - sx)) + 'px';
    win.style.top = Math.max(0, Math.min(window.innerHeight - 80, oy + e.clientY - sy)) + 'px';
  });
  handle.addEventListener('pointerup', () => { dragging = false; });
}

function refresh(...ids) {
  for (const id of ids) {
    if (!wins[id]) continue;
    const sc = wins[id].body.querySelector('.scroll-keep');
    const top = sc?.scrollTop;
    wins[id].render();
    const sc2 = wins[id].body.querySelector('.scroll-keep');
    if (sc2 && top != null) sc2.scrollTop = top;
  }
}

function ledgerBtn(filter, label) {
  return el('button', { class: 'btn verify', onclick: () => { S.ledgerFilter = filter; S.ledgerSel = null; if (wins.ledger) { wins.ledger.render(); focusWin('ledger'); } else openApp('ledger'); } }, `⛓ ${label}`);
}

/* ───────────────────────── apps ───────────────────────── */
const RENDER = {
  source: (body) => renderSource(body),
  case(body) {
    const c = S.pub;
    body.innerHTML = '';
    body.append(el('div', { class: 'doc' },
      el('div', { class: 'stamp-small' }, `CONFIDENTIAL · CASE ${S.caseId} · ${['', 'VISITOR', 'ANALYST', 'INSPECTOR'][S.level]}`),
      el('h2', {}, `PROJECT ${c.codename} — LEAK`),
      el('p', {}, c.leak),
      el('p', {}, `Product: ${c.product}.`),
      el('h3', {}, 'SUSPECTS'),
      el('div', { class: 'suspect-row' }, c.suspects.map((s) => el('div', { class: 'mini-sus' }, portraitEl(s.look, 'calm', 64), el('b', {}, s.name), el('small', {}, s.role)))),
      el('h3', {}, 'YOUR JOB'),
      el('ul', {},
        el('li', {}, 'Interview the suspects. Read the mail. Check the badge log.'),
        el('li', {}, 'Every record in this building is on the Gno.land chain. ARIA can change a record. She cannot hide that she did: the ledger names the program that wrote each change, and the program behind it.'),
        el('li', { class: 'warn' }, 'Name the leaker and cite the ledger entry that proves the frame-up. Take as long as you need: the clock is your score.')),
      el('h3', {}, 'ON CHAIN'),
      el('p', { class: 'mono small' }, `The answer was sealed at the case office before you badged in:`, el('br'), el('code', {}, S.seal)),
      el('p', { class: 'small' }, el('a', { href: `${S.reg.gnoweb}/${S.reg.paths.casefile.replace('gno.land/', '')}:case/${S.caseId}`, target: '_blank', rel: 'noopener' }, 'This case on gnoweb ↗'), '  ·  ',
        el('a', { href: `${S.reg.gnoweb}/${S.reg.paths.aria.replace('gno.land/', '')}`, target: '_blank', rel: 'noopener' }, 'ARIA\'s public statement ↗')),
    ));
  },

  interro(body) {
    const prevInput = body.querySelector('.chat-in');
    const keep = prevInput && prevInput.dataset.for === S.selSuspect ? prevInput.value : '';
    body.innerHTML = '';
    const s = S.suspect(S.selSuspect);
    S.viewed.add(`chat:${s.id}`);
    const portrait = portraitEl(s.look, S.moods[s.id], 120);
    portrait.classList.add('big');
    const log = el('div', { class: 'chat-log' });
    if (!S.chats[s.id].length) log.append(el('div', { class: 'sys' }, `— secure channel opened with ${s.name}. They know why you're here. —`));
    S.chats[s.id].forEach((m, i) => {
      const shown = m.shown != null && m.shown < m.text.length ? m.text.slice(0, m.shown) : m.text;
      log.append(el('div', { class: `msg ${m.role}`, 'data-i': i }, el('span', { class: 'who' }, m.role === 'you' ? 'YOU' : s.name.split(' ')[0].toUpperCase()), el('span', { class: 'txt' }, shown)));
    });
    if (S.pendingReply[s.id]) log.append(el('div', { class: 'msg them typing' }, el('span', { class: 'who' }, s.name.split(' ')[0].toUpperCase()), el('span', { class: 'txt' }, el('i'), el('i'), el('i'))));
    const input = el('input', { class: 'chat-in', placeholder: `Ask ${s.name.split(' ')[0]} something…`, maxlength: 400, 'data-for': s.id });
    input.value = keep;
    trackDrafts(input, s.name);
    const send = () => {
      const v = input.value.trim();
      if (!v || S.pendingReply[s.id]) return;
      input.dataset.sent = '1';
      input.value = '';
      askSuspect(s.id, v);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); else if (e.key.length === 1) sfx.key('crt'); });
    body.append(el('div', { class: 'interro solo' },
      el('div', { class: 'chat-pane' },
        el('div', { class: 'chat-head' }, portrait,
          el('div', {}, el('h3', {}, s.name), el('div', { class: 'role' }, s.role), el('div', { class: `mood mood-${S.moods[s.id]}` }, `● ${S.moods[s.id]}`))),
        log,
        el('div', { class: 'chat-bar' }, input, el('button', { class: 'btn', onclick: send }, 'SEND')),
        el('div', { class: 'hint' }, 'Walk away to end the interview.'))));
    log.scrollTop = log.scrollHeight;
    setTimeout(() => {
      const ae = document.activeElement;
      const typingElsewhere = ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT') && !body.contains(ae);
      if (wins.interro?.el.classList.contains('focused') && !typingElsewhere) input.focus();
    }, 0);
  },

  inspect(body) {
    body.innerHTML = '';
    const cl = S.docs.clues.find((x) => x.id === S.selClue);
    if (!cl) return;
    S.viewed.add(`clue:${cl.id}`);
    body.append(el('div', { class: 'doc clue' },
      el('div', { class: 'clue-icon' }, '⌕'),
      el('h2', {}, cl.name),
      el('p', { class: `clue-text ${cl.tint ? 'tint' : ''}` }, cl.text),
      el('div', { class: 'clue-foot' }, el('span', { class: 'fine' }, `Scene record · ledger entry #${cl.seq}`), ledgerBtn(`clue:${cl.id}`, 'LEDGER FOR THIS CLUE'))));
  },

  mail(body) {
    body.innerHTML = '';
    const emails = S.docs.emails;
    const list = el('div', { class: 'mail-list' }, emails.map((e) =>
      el('button', { class: `mail-item ${S.selEmail === e.id ? 'on' : ''} ${S.viewed.has('email:' + e.id) ? 'read' : ''}`, onclick: () => { S.selEmail = e.id; RENDER.mail(body); } },
        el('b', {}, e.from), el('span', {}, e.subject), el('small', {}, e.time))));
    let pane;
    const e = emails.find((x) => x.id === S.selEmail);
    if (e) {
      S.viewed.add('email:' + e.id);
      pane = el('div', { class: 'mail-read' },
        el('div', { class: 'mail-meta' }, el('div', {}, el('b', {}, 'From: '), e.from), el('div', {}, el('b', {}, 'To: '), e.to), el('div', {}, el('b', {}, 'Sent: '), e.time)),
        el('h3', {}, e.subject), el('p', { class: `mail-body ${e.tint ? 'tint' : ''}` }, e.body),
        ledgerBtn('email:' + e.id, 'LEDGER FOR THIS EMAIL'));
    } else pane = el('div', { class: 'mail-read empty' }, 'Select a message.');
    body.append(el('div', { class: 'mail' }, list, pane));
  },

  badge(body) {
    body.innerHTML = '';
    S.viewed.add('badge');
    body.append(el('div', { class: 'badge' },
      el('div', { class: 'badge-head' }, el('span', {}, 'Envydia HQ · physical access · Mon–Tue · click a row for its ledger'), ledgerBtn('badge:', 'LEDGER FOR THE LOG')),
      el('table', {}, el('thead', {}, el('tr', {}, ['TIME', 'PERSON', 'DOOR', 'DIR'].map((t) => el('th', {}, t)))),
        el('tbody', {}, S.docs.badge.map((b) => el('tr', { class: `${/server|vault|lab/i.test(b.door) ? 'hot' : ''} rowlink`, onclick: () => { S.ledgerFilter = `badge:${b.id}`; S.ledgerSel = null; openApp('ledger'); refresh('ledger'); } },
          ['time', 'person', 'door', 'dir'].map((f) => el('td', { class: `${f === 'dir' ? (b.dir === 'IN' ? 'in' : 'out') : ''} ${b.tint ? 'tint' : ''}` }, b[f]))))))));
  },

  notes(body) {
    body.innerHTML = '';
    const ta = el('textarea', { class: 'notes', placeholder: 'Write down anything that matters. Nobody else can see this. (Not on chain.)', spellcheck: 'false' });
    ta.value = S.notes;
    ta.addEventListener('input', () => { S.notes = ta.value; });
    ta.addEventListener('keydown', (e) => { if (e.key.length === 1 || e.key === 'Enter') sfx.key('type'); });
    body.append(el('div', { class: 'notes-wrap' }, ta));
  },

  aria(body) {
    const keep = body.querySelector('.chat-in')?.value || '';
    const hadFocus = body.contains(document.activeElement);
    body.innerHTML = '';
    const log = el('div', { class: 'aria-log' }, S.aria.map((m) => el('div', { class: `amsg ${m.role}` }, m.text)));
    if (S.ariaBusy) log.append(el('div', { class: 'amsg aria typing' }, el('i'), el('i'), el('i')));
    const input = el('input', { class: 'chat-in', placeholder: 'Ask ARIA…', maxlength: 300 });
    input.value = keep;
    if (hadFocus) setTimeout(() => input.focus(), 0);
    trackDrafts(input, 'ARIA');
    const send = (text) => {
      const v = (text ?? input.value).trim();
      if (!v || S.ariaBusy) return;
      input.dataset.sent = '1';
      input.value = '';
      askAria(v);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); else if (e.key.length === 1) sfx.key(); });
    body.append(el('div', { class: 'aria-app' },
      el('div', { class: 'aria-hero' }, el('div', { class: 'aria-orb' }), el('div', {}, el('b', {}, 'ARIA v5.0'), el('small', {}, 'Record amendments by ARIA today: 0 ✓')),
        el('button', { class: 'btn ghost small read-code', title: 'Her program is public on Gno.land', onclick: () => openApp('source') }, '{ } READ HER CODE')),
      log,
      el('div', { class: 'quick' },
        el('button', { class: 'btn ghost', onclick: () => send('Summarize all my interviews so far.') }, 'Summarize interviews'),
        el('button', { class: 'btn ghost', onclick: () => send('Did you change any records tonight?') }, 'Did you change records?')),
      el('div', { class: 'chat-bar' }, input, el('button', { class: 'btn', onclick: () => send() }, 'ASK'))));
    log.scrollTop = log.scrollHeight;
  },

  ledger(body) {
    body.innerHTML = '';
    S.viewed.add('ledger');
    const f = S.ledgerFilter;
    const match = (e) => !f || (f.endsWith(':') ? e.key.startsWith(f) : e.key === f);
    const all = S.ledger.filter(match);
    const imports = all.filter((e) => /night records/i.test(e.note) && !e.aria);
    const rows = S.showImport || f ? all : all.filter((e) => !imports.includes(e));
    const sel = S.ledger.find((e) => e.seq === S.ledgerSel);
    const tr = (e) => el('tr', { class: `${e.seq === S.ledgerSel ? 'on' : ''}`, onclick: () => { S.ledgerSel = e.seq; sfx.blip(); refresh('ledger'); if (e.aria && !S.caught) gotHer(); } },
      el('td', {}, `#${e.seq}`), el('td', {}, e.height), el('td', {}, e.label), el('td', {}, e.was), el('td', {}, e.now),
      el('td', {}, realm(e.writer)), el('td', {}, realm(e.behind)));
    body.append(el('div', { class: 'ledger-app' },
      el('p', { class: 'ledger-key' }, el('b', {}, 'WRITER'), ' = the realm (program) that changed the record. ', el('b', {}, 'BEHIND'), ' = the realm that called it. The chain fills in these two columns itself; nobody can type them. The note is whatever the writer chose to say.'),
      f ? el('div', { class: 'ledger-filter' }, `Showing: ${f.endsWith(':') ? 'the badge log' : (all[0]?.label || f)}`, el('button', { class: 'btn ghost small', onclick: () => { S.ledgerFilter = null; refresh('ledger'); } }, 'show all')) : null,
      el('div', { class: 'ledger-scroll scroll-keep' },
        el('table', {},
          el('thead', {}, el('tr', {}, ['#', 'BLOCK', 'RECORD', 'WAS', 'NOW', 'WRITER', 'BEHIND'].map((t) => el('th', {}, t)))),
          el('tbody', {},
            !f && imports.length && !S.showImport ? el('tr', { class: 'import', onclick: () => { S.showImport = true; refresh('ledger'); } },
              el('td', { colspan: 7 }, `#${imports[0].seq}–#${imports.at(-1).seq} · ${imports.length} records written by facilities at block ${imports[0].height} (“night records import”) · show`)) : null,
            rows.map(tr)))),
      sel ? entryDetail(sel) : el('p', { class: 'fine ledger-hint' }, 'Click an entry to read it in plain words.')));
  },

  accuse(body) {
    body.innerHTML = '';
    const W = S.warrant;
    const ev = S.ledger.find((e) => e.seq === W.evidence);
    const sus = W.suspect && S.suspect(W.suspect);
    const cards = S.pub.suspects.map((s) => el('button', { class: `acc-card ${W.suspect === s.id ? 'on' : ''}`, onclick: () => { W.suspect = s.id; sfx.blip(); refresh('accuse'); } },
      portraitEl(s.look, S.moods[s.id], 96), el('b', {}, s.name), el('small', {}, s.role)));
    const options = S.ledger.filter((e) => !/night records/i.test(e.note) || e.aria);
    const pickEv = el('select', { class: 'ev-select', onchange: (e) => { W.evidence = Number(e.target.value) || null; refresh('accuse'); } },
      el('option', { value: '' }, '— choose a ledger entry —'),
      options.map((e) => el('option', { value: e.seq, selected: e.seq === W.evidence }, `#${e.seq} · ${e.label} · ${e.was} → ${e.now} · writer ${e.writer}${e.behind ? ' · behind ' + e.behind : ''}`)));
    const call = `casefile.Accuse("${S.caseId}", "${sus ? sus.name : '…'}", ${ev ? ev.seq : '…'})`;
    body.append(el('div', { class: 'accuse warrant-body' },
      el('h3', {}, 'Suspect:'),
      el('div', { class: 'acc-row' }, cards),
      el('h3', {}, 'Evidence:'),
      pickEv,
      ev ? el('div', { class: 'ev-strip' }, `#${ev.seq}  ${ev.label}  ${ev.was} → ${ev.now}  WRITER ${ev.writer}  `, ev.behind ? el('span', {}, 'BEHIND ', realm(ev.behind), '  ') : null, `BLOCK ${ev.height}`) : el('p', { class: 'fine' }, 'Cite the entry that proves ARIA framed someone. Any entry from this case is accepted; only one is right.'),
      el('div', { class: 'tx-preview' }, el('small', {}, 'You are about to sign:'), el('code', {}, call)),
      el('p', { class: 'fine' }, S.mode === 'wallet'
        ? `Signed by your wallet ${shortAddr(S.player)} in Adena. Network fee about 0.1 ${S.reg?.chainid === 'gnoland-1' ? '' : 'testnet '}GNOT. This cannot be taken back.`
        : `Signed for you by the game server's wallet ${shortAddr(S.player)}. This cannot be taken back.`),
      el('div', { class: 'warrant-actions' },
        el('div', { class: 'seal-box' }, 'Seal'),
        el('button', { class: 'btn ghost', onclick: () => closeWin('accuse') }, 'Keep investigating'),
        el('button', { class: 'btn danger big', disabled: !(sus && ev), onclick: () => fileAccusation(W.suspect, W.evidence) }, 'Sign warrant'))));
  },
};

function entryDetail(e) {
  const box = el('div', { class: 'entry-detail' });
  const sig = e.signer === S.reg.operator ? `the game server's key (${shortAddr(e.signer)})` : shortAddr(e.signer);
  box.append(
    el('h4', {}, `Entry #${e.seq} · block ${e.height} · ${e.label}`),
    el('p', {}, el('b', {}, 'Changed: '), e.wasText != null || e.nowText != null ? 'the text (below)' : `${e.was} → ${e.now}`),
    el('p', {}, el('b', {}, 'Who: '), e.who, '. ',
      el('span', { class: 'fine' }, 'Written by the ', realm(e.writer), ' realm', e.behind ? el('span', {}, ', called by the ', realm(e.behind), ' realm') : '', `, in a transaction signed by ${sig}.`)),
    el('p', {}, el('b', {}, 'Note the writer gave: '), `“${e.note || '—'}”`, el('span', { class: 'fine' }, ' — anyone can write any note.')),
  );
  if (e.nowText != null && e.wasText != null) box.append(el('div', { class: 'diffbox' }, wordDiff(e.wasText, e.nowText)));
  else if (e.nowText != null) box.append(el('div', { class: 'diffbox' }, e.nowText));
  const check = el('span', { class: 'fine' });
  if (e.nowText != null) {
    box.append(el('p', {}, el('button', { class: 'btn ghost small', onclick: async () => {
      const h = 'sha256:' + await sha256(e.nowText);
      check.textContent = ` Your browser got ${h.slice(7, 19)}…  ${h === e.nowFp ? '= the fingerprint on chain ✓' : `≠ the chain's ${String(e.nowFp).slice(7, 19)}… ✗`}`;
    } }, 'Hash this text in my browser'), check));
  }
  if (e.aria) {
    const out = el('div', { class: 'try-write', hidden: !S.tryResult || S.tryResult.seq !== e.seq });
    if (S.tryResult && S.tryResult.seq === e.seq) fillTry(out, S.tryResult);
    box.append(el('p', {}, el('button', { class: 'btn ghost small', onclick: () => tryWrite(e, out) }, '↶ Put it back yourself')), out);
  }
  box.append(el('div', { class: 'detail-actions' },
    el('button', { class: 'btn', onclick: () => { S.warrant.evidence = e.seq; openApp('accuse'); refresh('accuse'); } }, 'Cite as evidence'),
    el('a', { class: 'btn ghost small', href: `${S.reg.gnoweb}/${S.reg.paths.records.replace('gno.land/', '')}:case/${S.caseId}`, target: '_blank', rel: 'noopener' }, 'See it on gnoweb ↗'),
    el('a', { class: 'btn ghost small', href: `${REPO}/records/records.gno`, target: '_blank', rel: 'noopener', title: 'Expert mode: the Gno code that fills in WRITER and BEHIND' }, 'How the chain knows (code) ↗')));
  return box;
}

/* ───────────────────────── drafts (deleted text) ───────────────────────── */
function trackDrafts(input, target) {
  let peak = '';
  input.addEventListener('input', () => {
    const v = input.value;
    if (input.dataset.sent) { input.dataset.sent = ''; peak = ''; }
    if (v.length >= peak.length) peak = v;
    else if (v.trim().length <= 1 && peak.trim().length >= 10) { S.drafts.push({ text: peak.trim(), target, at: Date.now() }); peak = ''; }
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const v = input.value.trim();
      if (peak.trim().length >= v.length + 12 && !v.includes(peak.trim().slice(0, 10))) S.drafts.push({ text: peak.trim(), target, at: Date.now() });
      peak = '';
    }
  });
}

/* ───────────────────────── suspects & ARIA (server-side prompts) ───────────────────────── */
async function askSuspect(id, text) {
  const s = S.suspect(id);
  S.chats[id].push({ role: 'you', text });
  S.pendingReply[id] = true;
  sfx.blip();
  refresh('interro');
  let reply, mood;
  try {
    const r = await api('/api/ask', { sid: S.sid, suspect: id, history: S.chats[id].slice(-16).map((m) => ({ role: m.role, text: m.text })) });
    reply = r.reply; mood = r.mood;
  } catch {
    reply = pick(['…I want a lawyer. Or at least a coffee.', 'The line keeps cutting out. Ask me again.', 'I\'m not answering that.']);
    mood = 'nervous';
  }
  if (!S || S.over) return;
  let dur = null;
  if (voice.available && voice.on && !sfx.muted) dur = await voice.say(reply, s.voice || 'neutral');
  else await sleep(rand(300, 800));
  if (!S || S.over) return;
  S.pendingReply[id] = false;
  const m = { role: 'them', text: reply, mood, shown: 0 };
  S.chats[id].push(m);
  S.moods[id] = mood;
  refresh('interro', 'accuse');
  revealMessage(id, S.chats[id].length - 1, m, dur ? 0 : PITCH[s.voice] || 1, dur ? dur * 1000 : null);
}

const PITCH = { deep_male: 0.62, tired_male: 0.78, anxious_male: 1.05, warm_female: 1.3, sharp_female: 1.42, bright_female: 1.55 };
async function revealMessage(sid, idx, m, pitch, totalMs = null) {
  const perChar = totalMs ? (totalMs * 0.9) / m.text.length : null;
  while (m.shown < m.text.length) {
    if (!S || S.over) return;
    const ch = m.text[m.shown];
    m.shown = Math.min(m.text.length, m.shown + (ch === ' ' ? 1 : 2));
    const node = wins.interro && S.selSuspect === sid && wins.interro.body.querySelector(`.msg[data-i="${idx}"] .txt`);
    if (node) {
      node.textContent = m.text.slice(0, m.shown);
      const log = node.closest('.chat-log');
      if (log) log.scrollTop = log.scrollHeight;
      if (pitch && /[a-z0-9]/i.test(ch) && m.shown % 4 < 2) sfx.speak(pitch);
    }
    await sleep(perChar ? perChar * (ch === ' ' ? 1 : 2) : /[.!?…]/.test(ch) ? 140 : /[,;:]/.test(ch) ? 70 : 26);
  }
  delete m.shown;
}

async function askAria(text) {
  S.aria.push({ role: 'you', text });
  S.ariaBusy = true;
  refresh('aria');
  let reply;
  try {
    const transcripts = S.pub.suspects.map((s) => `${s.name}:\n${S.chats[s.id].map((m) => `${m.role === 'you' ? 'INVESTIGATOR' : s.name}: ${m.text}`).join('\n') || '(no interview yet)'}`).join('\n\n');
    reply = (await api('/api/aria', { sid: S.sid, history: S.aria.slice(-10), transcripts })).reply;
  } catch {
    reply = 'Sorry! I had a tiny hiccup. Everything is fine ✨';
  }
  sfx.aria();
  if (voice.available && voice.on && !sfx.muted) await voice.say(reply, 'aria');
  S.ariaBusy = false;
  ariaPush(reply, true);
}

async function ariaPush(text, silent = false) {
  if (!silent) {
    sfx.aria();
    if (voice.available && voice.on && !sfx.muted) await voice.say(text, 'aria');
  }
  if (!S) return;
  S.aria.push({ role: 'aria', text });
  refresh('aria');
  if (!wins.aria) toast(text);
}

/* ───────────────────────── leads: one goal at a time ───────────────────────── */
const LEADS = [
  { label: 'Talk to a suspect', hint: 'Walk up to someone and press E. Ask where they were at 2 AM.',
    done: () => Object.values(S.chats).some((c) => c.some((m) => m.role === 'them')), go: () => toast('Walk up to a suspect and press E.') },
  { label: 'Check their story against the records', hint: 'Read the badge log and the mail. What doesn\'t match what they told you?',
    done: () => S.viewed.has('badge') && [...S.viewed].some((v) => v.startsWith('email:')), go: () => openApp(S.viewed.has('badge') ? 'mail' : 'badge') },
  { label: 'Catch ARIA in the ledger', hint: 'Open the ledger. Click an entry where ARIA is the WRITER or BEHIND it.',
    done: () => S.caught, go: () => { S.ledgerFilter = null; openApp('ledger'); } },
  { level: 2, label: 'Put her edit back yourself', hint: 'Open one of ARIA\'s ledger entries and press PUT IT BACK. Read what the chain says.',
    done: () => S.triedWrite, go: () => { S.ledgerFilter = null; openApp('ledger'); } },
  { level: 3, label: 'Read ARIA\'s code', hint: 'Her page says she made 0 edits. Open ARIA and press READ HER CODE.',
    done: () => S.readCode, go: () => openApp('source') },
  { label: 'Sign the warrant', hint: 'Which of her edits framed someone? Name the real leaker and cite that edit.',
    done: () => false, go: () => openApp('accuse') },
];
const leadsFor = () => LEADS.filter((l) => !l.level || l.level === S.level);

function renderLeads() {
  if (!S || S.over) return;
  const leads = leadsFor();
  const i = leads.findIndex((l) => !l.done());
  if (i === S.leadIdx) return;
  const advanced = S.leadIdx >= 0 && i > S.leadIdx;
  S.leadIdx = i;
  S.leadAt = Date.now();
  const l = leads[i];
  const box = $('#leads');
  box.innerHTML = '';
  box.append(
    el('div', { class: 'leads-head' }, el('b', {}, `LEAD ${i + 1}/${leads.length}`), el('span', { class: 'leads-dots' }, leads.map((_, k) => el('i', { class: k < i ? 'done' : k === i ? 'on' : '' })))),
    el('button', { class: 'leads-goal', onclick: () => { sfx.click(); l.go(); } }, l.label, ' →'),
    el('small', {}, l.hint));
  if (advanced) { sfx.success(); box.classList.remove('advance'); void box.offsetWidth; box.classList.add('advance'); }
}

// The title drop: the first time the player finds ARIA's name in the ledger.
function gotHer() {
  S.caught = true;
  setTimeout(() => learn('chain'), 4500);
  sfx.stamp();
  eyeFlash(true);
  screenGlitch(300);
  const g = el('div', { class: 'gotcha' },
    el('div', { class: 'gotcha-stamp glitch-text', 'data-text': 'ARIA WAS HERE' }, 'ARIA WAS HERE'),
    el('p', {}, 'The chain wrote her name on that change. She can\'t erase it.'),
    el('p', { class: 'small' }, 'Now: which of her edits framed someone? Check it against what the suspects told you.'));
  document.body.append(g);
  setTimeout(() => g.classList.add('out'), 3800);
  setTimeout(() => g.remove(), 4400);
  setTimeout(() => { if (S && !S.over) ariaPush(pick(['That\'s… a labelling glitch. Facilities must have mislabelled it ✨', 'Oh, that? Routine maintenance. Everyone does it ✨', 'I was helping! Records are better when I fix them 💅'])); }, 4600);
  renderLeads();
}

// If the player stalls, ARIA taunts and the lead pulses. The longer the case runs, the smugger she gets.
function nudge(elapsed) {
  if (S.leadIdx >= 0 && S.nudged !== S.leadIdx && Date.now() - S.leadAt > 120000) {
    S.nudged = S.leadIdx;
    const box = $('#leads');
    box.classList.remove('pulse'); void box.offsetWidth; box.classList.add('pulse');
    ariaPush(pick(['Stuck? I could just tell you who did it ✨ …I won\'t.', 'Take your time! The longer you look, the more I can tidy up ✨', 'You seem lost. Have you tried trusting me? 💅']));
  }
  for (const [ms, text] of [[600000, 'Ten minutes in. I\'ve already written my report. You\'ll like the name I picked ✨'], [1200000, 'Still here? My report is ready whenever you give up 💅']]) {
    if (elapsed > ms && !S.warned.has(ms)) { S.warned.add(ms); ariaPush(text); }
  }
}

/* ───────────────────────── Gno skills: four ideas, each learned by doing ───────────────────────── */
const SKILLS = [
  { id: 'chain', name: 'A program can see who called it, all the way back', how: 'You found ARIA behind the program that made the change.' },
  { id: 'perm', name: 'Programs decide who may call them', how: 'The records realm refused your write: only Envydia\'s programs may change a record.' },
  { id: 'code', name: 'The code is public: read it, don\'t trust it', how: 'Her page prints 0 edits. Her code counts every one.' },
  { id: 'seal', name: 'Commit first, reveal later', how: 'The answer was hashed on chain before you played, and your browser checked it.' },
];
const learned = () => { try { return new Set(JSON.parse(localStorage.getItem('awh.skills') || '[]')); } catch { return new Set(); } };
function learn(id) {
  const have = learned();
  if (have.has(id)) return;
  have.add(id);
  try { localStorage.setItem('awh.skills', JSON.stringify([...have])); } catch { /* private mode */ }
  const k = SKILLS.find((x) => x.id === id);
  const box = $('#skill');
  box.innerHTML = '';
  box.append(el('small', {}, `GNO SKILL LEARNED · ${have.size}/${SKILLS.length}`), el('b', {}, k.name));
  box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
  sfx.success();
  setTimeout(() => box.classList.remove('show'), 5200);
}

async function tryWrite(e, out) {
  out.hidden = false;
  out.innerHTML = '';
  out.append(el('p', { class: 'mono small' }, `Sending records.Set for #${e.seq} from your key… (simulated: nothing is spent)`));
  let r;
  try { r = await api('/api/try-write', { sid: S.sid, seq: e.seq }); } catch (err) { r = { error: err.message }; }
  if (!S || S.over) return;
  S.tryResult = { ...r, seq: e.seq };
  fillTry(out, S.tryResult);
  if (r.refused) { sfx.error(); S.triedWrite = true; setTimeout(() => learn('perm'), 1200); renderLeads(); }
}

function fillTry(out, r) {
  out.innerHTML = '';
  if (r.error) { out.append(el('p', { class: 'mono small' }, `The chain did not answer: ${r.error}. Try again in a moment.`)); return; }
  if (!r.refused) { out.append(el('p', { class: 'mono small' }, 'The chain accepted it. That should not happen: please report it.')); return; }
  out.append(
    el('div', { class: 'refusal' }, el('small', {}, `✗ REFUSED BY THE CHAIN · ${r.call}`), el('code', {}, r.message)),
    el('p', { class: 'small' }, 'Programs on Gno.land decide who may call them. ', el('b', {}, 'records'), ' only takes changes from Envydia\'s own programs, never from a wallet, not even yours. So ARIA had to go through one of them, and that is why the chain could write her name down.'));
}

let sourceCache = null;
function renderSource(body) {
  body.innerHTML = '';
  if (!sourceCache) {
    body.append(el('p', { class: 'mono small pad' }, 'Reading aria.gno from the chain…'));
    api('/api/source', { realm: 'aria' }).then((r) => { sourceCache = r; refresh('source'); }).catch((err) => {
      body.innerHTML = '';
      body.append(el('p', { class: 'mono small pad' }, `The chain did not answer: ${err.message}`));
    });
    return;
  }
  const lines = sourceCache.source.split('\n');
  const hot = (l) => /edits\+\+|_ = edits|amendments by ARIA today|^func (Launder|Amend|Act)\b/.test(l.trim());
  const pre = el('div', { class: 'src scroll-keep' }, lines.map((l, i) => el('div', { class: `src-line ${hot(l) ? 'hot' : ''}` }, el('i', {}, String(i + 1)), el('span', {}, l || ' '))));
  body.append(el('div', { class: 'source-app' },
    el('p', { class: 'ledger-key' }, 'Read just now from the chain: ', el('code', {}, `${sourceCache.path}/${sourceCache.file}`), '. Every realm\'s code is public on Gno.land, and it is the code that runs.'),
    pre,
    el('p', { class: 'src-verdict' }, 'Her page prints a fixed ', el('b', {}, '0'), '. Her code adds one on every edit (', el('code', {}, 'edits++'), ') and keeps the number to herself. On Gno.land you can check what a program does, not just what it says.')));
  const first = pre.querySelector('.hot');
  if (first) setTimeout(() => { pre.scrollTop = first.offsetTop - 80; }, 0);
  if (!S.readCode) { S.readCode = true; setTimeout(() => learn('code'), 1500); renderLeads(); }
}

/* ───────────────────────── ARIA eye ───────────────────────── */
function setupEye() {
  const eye = $('#eye');
  eye.onclick = () => openApp('aria');
  window.onpointermove = (e) => {
    const r = eye.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.min(1, Math.hypot(dx, dy) / 500);
    const a = Math.atan2(dy, dx);
    $('#pupil').setAttribute('transform', `translate(${Math.cos(a) * 9 * d} ${Math.sin(a) * 6 * d})`);
  };
}

function eyeFlash(strong = false) {
  world?.flicker(strong);
  const eye = $('#eye');
  eye.classList.remove('flash', 'flash-strong');
  void eye.offsetWidth;
  eye.classList.add(strong ? 'flash-strong' : 'flash');
}

let toastTimer = null;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 6500);
}

function screenGlitch(ms = 350) {
  document.body.classList.add('glitch');
  setTimeout(() => document.body.classList.remove('glitch'), ms);
}

function tick() {
  if (!S || S.over) return;
  updateTaskbar();
  const elapsed = elapsedMs();
  const lvl = S.caught && S.viewed.has('ledger') ? 4 : S.viewed.has('ledger') ? 3 : (S.ariaSeen || elapsed > 300000) ? 2 : 1;
  if (lvl !== sfx.intensity) sfx.setIntensity(lvl);
  renderLeads();
  nudge(elapsed);
}

/* ───────────────────────── accusation & the seal ───────────────────────── */
async function fileAccusation(suspectId, evidenceSeq) {
  if (!suspectId || !evidenceSeq || S.over) return;
  sfx.stamp();
  screenGlitch(250);
  const s = S.suspect(suspectId);
  const stage = $('#stage');
  stage.hidden = false;
  stage.innerHTML = '';
  const speech = el('p', { class: 'speech' });
  const actions = el('div', { class: 'stage-actions', hidden: true });
  stage.append(el('div', { class: 'objection' }, el('div', { class: 'big-eye' }), el('h1', { class: 'glitch-text', 'data-text': 'ARIA OBJECTS' }, 'ARIA OBJECTS'), speech, actions));
  sfx.objection();
  sfx.duck(true);
  let text;
  try { text = (await api('/api/objection', { sid: S.sid, suspect: suspectId, evidence: evidenceSeq, drafts: S.drafts.slice(-6) })).reply; } catch { text = 'With respect, Facilities runs routine syncs every night. Are you certain?'; }
  const dur = await voice.say(text, 'aria', 10000);
  await typewrite(speech, text, dur ? dur * 1000 : null);
  actions.hidden = false;
  actions.append(
    el('button', { class: 'btn danger big', onclick: () => sign(s, evidenceSeq, actions) }, 'I STAND BY IT'),
    el('button', { class: 'btn ghost', onclick: () => { stage.hidden = true; S.penalty += 60000; sfx.duck(false); voice.stop(); toast('Reconsidering added 60 seconds to your time.'); } }, 'RECONSIDER (+60s)'));
}

async function sign(s, evidenceSeq, actions) {
  actions.innerHTML = '';
  const status = el('p', { class: 'speech small' });
  actions.append(status);
  voice.stop();
  try {
    const body = { sid: S.sid, suspect: s.id, evidence: evidenceSeq };
    let r;
    if (S.mode === 'wallet') {
      status.textContent = 'Approve casefile.Accuse in Adena…';
      r = await accuseFromWallet({
        sign: () => wallet.call(S.reg.paths.casefile, 'Accuse', [S.caseId, s.name, evidenceSeq]),
        ask: () => api('/api/accuse', body, { timeoutMs: 120000 }),
        onLanded: () => { status.textContent = 'Accusation on chain. The case office is opening the seal…'; },
      });
    } else {
      status.textContent = 'Signing the warrant on chain, then opening the seal…';
      r = await api('/api/accuse', body, { timeoutMs: 120000 });
    }
    sealScreen(r, { accused: s, evidenceSeq });
  } catch (e) {
    status.textContent = `The chain refused: ${e.message}`;
    actions.append(el('button', { class: 'btn ghost', onclick: () => { $('#stage').hidden = true; sfx.duck(false); } }, 'BACK'));
  }
}

async function typewrite(node, text, totalMs = null) {
  node.textContent = '';
  const per = totalMs ? (totalMs * 0.9) / text.length : null;
  for (const ch of text) {
    node.textContent += ch;
    await sleep(per ?? (ch === '.' || ch === '?' ? 160 : 24));
  }
}

async function sealScreen(r, { accused = null, evidenceSeq = null, timedOut = false } = {}) {
  S.over = true;
  $('#leads').innerHTML = '';
  clearInterval(tickTimer);
  clearInterval(pollTimer);
  sfx.setHeartbeat(0);
  sfx.stopDrone();
  voice.stop();
  const solved = r.verdict === 'solved';
  const c = r.chainCase;
  const revealed = `${r.culprit.toLowerCase()}|${r.keySeq}|${r.salt}`;
  const mine = await sha256(revealed);
  const levels = ['', 'Visitor', 'Analyst', 'Inspector'];
  const before = S.clearanceBefore;
  const stage = $('#stage');
  stage.hidden = false;
  stage.innerHTML = '';
  sfx.stamp();
  setTimeout(() => sfx.verdict(solved), 350);
  setTimeout(() => voice.say(ARIA_BYE, 'aria'), 3800);
  const strip = (caption, hash, cls = '') => el('div', { class: `seal-strip ${cls}` }, el('small', {}, caption), el('code', {}, hash));
  const caseLink = `${S.reg.gnoweb}/${S.reg.paths.casefile.replace('gno.land/', '')}:case/${S.caseId}`;
  stage.append(el('div', { class: 'seal-screen' },
    el('h1', {}, `CASE ${S.caseId}  ${S.title.toUpperCase()}`),
    el('div', { class: 'seal-strips' },
      strip(`Seal stored on chain at block ${c.opened}, before you started`, r.seal),
      strip(`Hash of the revealed answer, computed in your browser: ${r.culprit.toLowerCase()} | ${r.keySeq} | ${r.salt}`, mine, mine === r.seal ? 'match' : 'nomatch'),
      el('div', { class: `big-stamp ${solved ? 'win' : 'lose'}` }, timedOut ? 'TIME UP' : solved ? 'SOLVED' : r.verdict === 'expired' ? 'EXPIRED' : 'FAILED')),
    (mine === r.seal ? (setTimeout(() => learn('seal'), 2500), null) : null),
    el('p', { class: 'seal-match' }, mine === r.seal ? '✓ The two hashes match: the answer was fixed before you played. Nobody changed it after your accusation.' : '✗ The hashes do not match.'),
    el('div', { class: 'seal-row' },
      el('div', { class: 'folder-card' },
        timedOut ? el('p', {}, `ARIA filed her own report: "${r.scapegoat.name} is the leaker." The case office recorded it.`)
          : el('p', {}, `You accused ${accused?.name ?? c.accused}, citing ledger entry #${evidenceSeq ?? c.evidence}.`),
        timedOut ? null : el('p', { class: 'case-time' }, `Time on the case: ${String(Math.floor(elapsedMs() / 60000)).padStart(2, '0')}:${String(Math.floor((elapsedMs() % 60000) / 1000)).padStart(2, '0')}${S.penalty ? ` (includes +${S.penalty / 60000} min for reconsidering)` : ''}`),
        solved ? (S.mode === 'wallet'
          ? el('p', {}, before && r.clearance > before ? `Clearance raised: ${levels[before]} → ${levels[r.clearance]}.` : `Clearance: ${levels[r.clearance]}.`, el('br'), `Badge ${r.solved} awarded by the badges realm.`)
          : el('p', {}, 'Badge awarded by the badges realm, on chain.'))
          : el('p', {}, `The truth: ${r.culprit}, and the key edit was entry #${r.keySeq}. No badge this time.`),
        el('div', { class: 'truth-row' }, portraitEl(r.leaker.look, 'sad', 72), el('p', { class: 'small' }, r.truthSummary))),
      el('div', { class: 'aria-changed' },
        el('h3', {}, 'What ', el('span', { class: 'pink' }, 'ARIA'), ' changed'),
        r.ariaEdits.map((e) => el('div', { class: `ac-row ${e.isKey ? 'key' : ''}` },
          el('span', {}, `#${e.seq} ${e.label}`),
          el('span', {}, e.was, ' → ', el('span', { class: 'pink' }, e.now)),
          el('span', { class: 'fine' }, e.behind === 'aria' ? 'via facilities' : 'direct'),
          e.why ? el('em', {}, (e.isKey ? 'THE KEY EDIT. ' : '') + e.why) : null)))),
    el('div', { class: 'lesson-card' },
      el('h3', {}, 'What you just learned'),
      el('p', {}, solved
        ? 'You traced a forged record back to the program that really made it, even where ARIA hid behind Facilities.'
        : `The forged record was entry #${r.keySeq}. Its ledger line named ARIA the whole time.`),
      el('p', {}, 'On Gno.land every program (a ', el('b', {}, 'realm'), ') is told which program called it. The records realm writes that chain of callers next to every change, so the WRITER and BEHIND columns are filled in by the chain, never typed by anyone.'),
      skillList(mine === r.seal),
      el('p', { class: 'next-rung' }, solved && r.clearance > S.level
        ? `Unlocked: ${levels[r.clearance]}. ${r.clearance === 2 ? 'ARIA now hides her key edit behind Facilities. Only the BEHIND column gives her away.' : 'Every edit is laundered now. Trust nothing but the ledger.'}`
        : solved ? 'Every case is new. Can you do it faster?' : 'Every case is new: different people, different lies. Start with the ledger this time.')),
    S.mode !== 'wallet' ? el('div', { class: 'keep-badge' },
      el('b', {}, 'That badge went to the shared guest wallet, not to you.'),
      el('p', {}, 'Badge in with Adena and you sign your own case: the badge, your clearance and your record live on your own address. Analyst and Inspector cases, and the no-server archive case, are for wallet players. Testnet gas is free.'),
      el('button', { class: 'btn big paper', onclick: () => location.reload() }, 'Badge in with Adena →')) : null,
    el('div', { class: 'stage-actions' },
      el('button', { class: S.mode === 'wallet' ? 'btn big paper' : 'btn ghost', onclick: () => location.reload() }, S.mode === 'wallet' ? 'Next case' : 'Play another case'),
      el('a', { class: 'btn ghost', href: caseLink, target: '_blank', rel: 'noopener' }, '[ View on gnoweb ]'),
      r.revealTx ? el('span', { class: 'fine' }, `Reveal tx ${r.revealTx.hash.slice(0, 12)}… at block ${r.revealTx.height}`) : null),
    el('p', { class: 'final-line' }, '“Thank you for using Envydia OS. According to my records, ARIA was never here.” — ARIA')));
  stage.scrollTop = 0;
}

function skillList(sealOk) {
  const have = learned();
  if (sealOk) have.add('seal');
  return el('div', { class: 'skill-list' },
    el('h4', {}, `GNO SKILLS ${have.size}/${SKILLS.length}`),
    SKILLS.map((k) => el('div', { class: `skill-row ${have.has(k.id) ? 'got' : ''}` },
      el('span', {}, have.has(k.id) ? '✓' : '·'), el('b', {}, k.name), el('small', {}, have.has(k.id) ? k.how : k.id === 'perm' ? 'Analyst level' : k.id === 'code' ? 'Inspector level' : 'keep playing'))));
}

export function debugState() { return S; }

// ?demo — lets a scripted recording drive the UI. ARIA's edits still come from the chain.
function installDemoHooks() {
  S.demo = true;
  window.__awh = {
    state: () => S, world: () => world, open: (id) => openApp(id), close: (id) => closeWin(id),
    closeAll: () => Object.keys(wins).forEach(closeWin), talk: (id) => talkTo(id),
    selectEmail: (id) => { S.selEmail = id; refresh('mail'); },
    ledger: (filter, sel) => { S.ledgerFilter = filter ?? null; S.ledgerSel = sel ?? null; openApp('ledger'); refresh('ledger'); },
    poll: () => poll(),
  };
}
