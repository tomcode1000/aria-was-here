import { playIntro } from './intro.js';
import { startGame } from './game.js';
import { api, shortAddr } from './api.js';
import { wallet } from './wallet.js';
import { sfx } from './sfx.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let REG = null;
let level = 1;
let clearance = 1;
let levelChosen = false; // until the player picks a rung, play the highest one unlocked

const BOOT = [
  'ENVYDIA OS 12.0 — internal build',
  'mounting /evidence .......... on chain (Gno.land)',
  'loading ARIA v5.0 ........... OK  ✨',
  'ARIA: "Hi! I\'ll take it from here."',
  'records realm ............... append-only',
  'last modified: badge:b6 — by facilities — behind it: aria',
  'warning: ARIA public statement reports 0 amendments today',
];

async function bootLog() {
  const log = $('#bootlog');
  await sleep(700);
  for (const line of BOOT) {
    const d = document.createElement('div');
    const warn = /warning|modified/.test(line);
    if (warn) d.className = 'warnline';
    log.append(d);
    if (warn) sfx.warn();
    if (line.startsWith('ARIA')) sfx.aria();
    let i = 0;
    for (const ch of line) {
      d.textContent += ch;
      if (ch !== ' ' && ch !== '.' && i++ % 2 === 0) sfx.teletype();
      await sleep(ch === '.' ? 4 : 13);
    }
    sfx.lineEnd();
    await sleep(warn ? 420 : 170);
  }
  await sleep(350);
  sfx.titleSting();
  log.classList.add('done');
  $('#title').classList.add('show');
  setTimeout(() => $('#boot-actions').classList.add('show'), 600);
  setTimeout(() => sfx.startTitleMusic(), 2200);
}

function powerOn() {
  const p = $('#power');
  if (p.classList.contains('off')) return;
  sfx.unlock();
  sfx.boot();
  p.classList.add('off');
  setTimeout(() => p.remove(), 600);
  bootLog();
}
$('#power').addEventListener('click', powerOn);
window.addEventListener('keydown', function once(e) { if ($('#power')) { e.preventDefault(); powerOn(); } window.removeEventListener('keydown', once); });

async function health() {
  try {
    const r = await api('/api/health');
    $('#ai-status').textContent = r.llm ? `AI link: ONLINE · chain: ${r.chain}${r.signer ? '' : ' (read-only)'}` : 'AI link: OFFLINE — archived case only';
    $('#ai-status').className = r.llm ? 'ok' : 'bad';
  } catch {
    $('#ai-status').textContent = 'AI link: OFFLINE';
    $('#ai-status').className = 'bad';
  }
}

async function loadRegister() {
  try {
    REG = await api('/api/register');
    $('#register').textContent = `Public register: ${REG.opened} cases opened, ${REG.solved} solved · ${REG.chainid} block ${REG.height}`;
    if (!wallet.address) setClearance(REG.guestClearance);
    caption();
  } catch {
    $('#bi-caption').textContent = 'The chain is not answering. Try again in a minute.';
  }
}

function caption() {
  if (!REG) return;
  $('#bi-caption').innerHTML = wallet.address
    ? `Badged in as <b>${shortAddr(wallet.address)}</b>. Gno.land testnet ${REG.chainid}, block ${REG.height}.`
    : `Your wallet is your badge. Guests play with the game server's wallet. Gno.land testnet ${REG.chainid}, block ${REG.height}.`;
}

function setClearance(c) {
  clearance = Math.max(1, Number(c) || 1);
  level = levelChosen ? Math.min(level, clearance) : clearance;
  for (const r of document.querySelectorAll('.rung')) {
    const l = Number(r.dataset.level);
    r.disabled = l > clearance;
    r.classList.toggle('you', l === level);
    r.querySelector('em').textContent = l === level ? 'YOU' : l > clearance ? 'LOCKED' : '';
  }
}
for (const r of document.querySelectorAll('.rung')) r.onclick = () => { levelChosen = true; level = Number(r.dataset.level); sfx.blip(); setClearance(clearance); };

const GEN_LINES = [
  'ARIA is preparing your case…',
  'inventing three people with something to hide…',
  'writing emails nobody should have sent…',
  'printing badge logs…',
  'deciding what to change later…',
];

async function newCase(mode) {
  sfx.unlock(); sfx.stopTitleMusic(); sfx.boot();
  const btns = document.querySelectorAll('#boot-actions button');
  btns.forEach((b) => (b.disabled = true));
  const prep = $('#prep');
  prep.hidden = false;
  $('#boot-actions').classList.add('preparing');
  const st = $('#gen-status');
  let i = 0;
  const spin = setInterval(() => { st.textContent = GEN_LINES[i++ % GEN_LINES.length]; }, 2400);
  st.textContent = GEN_LINES[0];
  const fail = (msg) => {
    clearInterval(spin);
    st.textContent = msg;
    st.className = 'bad';
    $('#boot-actions').classList.remove('preparing');
    btns.forEach((b) => (b.disabled = false));
    setClearance(clearance);
  };
  try {
    let body = { mode: 'guest', level };
    if (mode === 'wallet') {
      st.textContent = 'Approve "casefile.Open" in Adena. This opens your case on chain.';
      clearInterval(spin);
      const data = await wallet.call(REG.paths.casefile, 'Open', [level]);
      body = { mode: 'wallet', level, player: wallet.address, caseId: parseCaseId(data) };
    }
    const { sid } = await api('/api/case', body);
    // The briefing plays while the chain work runs; BADGE IN appears once the case is sealed.
    let markReady, markFailed;
    const ready = new Promise((res, rej) => { markReady = res; markFailed = rej; });
    const briefing = playIntro($('#intro'), ready, level);
    for (;;) {
      const s = await api('/api/state', { sid });
      drawSteps(s.steps);
      if (s.status === 'ready') { clearInterval(spin); st.textContent = 'Case sealed on chain.'; markReady(); break; }
      if (s.status === 'error') { markFailed(new Error(s.error)); $('#intro').innerHTML = ''; return fail(`Case office error: ${s.error}`); }
      await sleep(1500);
    }
    await briefing;
    startGame(await api('/api/state', { sid, begin: true }), { register: REG, mode });
  } catch (e) {
    $('#intro').innerHTML = '';
    fail(String(e.message || e));
  }
}

// Adena may hand back the realm's return value; if not, the server finds the case.
function parseCaseId(data) {
  const raw = typeof data === 'string' ? data : JSON.stringify(data || '');
  const m = /\\?"(c\d+)\\?"/.exec(raw) || /\((c\d+)/.exec(raw);
  return m ? m[1] : undefined;
}

function drawSteps(steps = []) {
  const ol = $('#prep-steps');
  ol.innerHTML = '';
  for (const s of steps) {
    const li = document.createElement('li');
    li.className = s.state;
    li.textContent = `${s.state === 'done' ? '✓' : s.state === 'failed' ? '✗' : '…'} ${s.label}`;
    if (s.height) {
      const b = document.createElement('small');
      b.textContent = ` · ${s.func} · block ${s.height} · tx ${String(s.tx).slice(0, 10)}…`;
      li.append(b);
    }
    ol.append(li);
  }
}

$('#btn-guest').onclick = () => newCase('guest');
$('#btn-adena').onclick = async () => {
  if (!wallet.available()) { window.open('https://www.adena.app/', '_blank', 'noopener'); return; }
  if (!wallet.address) {
    try {
      await wallet.connect(REG.chainid, REG.rpc);
      $('#btn-adena').textContent = 'Start a case with Adena';
      caption();
      setClearance(await clearanceOf(wallet.address));
    } catch (e) { $('#bi-caption').textContent = String(e.message || e); }
    return;
  }
  newCase('wallet');
};
if (!wallet.available()) $('#btn-adena').textContent = 'Get Adena (Gno.land wallet)';

async function clearanceOf(addr) {
  try { return (await api('/api/clearance', { address: addr })).clearance; } catch { return 1; }
}

$('#btn-how').onclick = () => { sfx.open('paper'); $('#how').hidden = !$('#how').hidden; };

health();
loadRegister();
setInterval(loadRegister, 12000);
