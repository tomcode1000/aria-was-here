import { playIntro } from './intro.js';
import { startGame, ARIA_HELLO } from './game.js';
import { api, shortAddr } from './api.js';
import { wallet, isNetworkBlip, openFromWallet } from './wallet.js';
import { sfx } from './sfx.js';
import { voice } from './voice.js';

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
    $('#register').textContent = REG.stale
      ? `Public register: the ${netName()} is not answering right now${REG.height ? ` (last seen at block ${REG.height})` : ''}`
      : `Public register: ${REG.opened} cases opened, ${REG.solved} solved · ${REG.chainid} block ${REG.height}`;
    if (onMainnet()) { $('#bi-gas').textContent = 'Each case costs your wallet about 1 GNOT on mainnet.'; $('#bi-net').textContent = 'Gno.land mainnet'; }
    if (!wallet.address) setClearance(1); // without a wallet you play at Visitor
    caption();
  } catch {
    if (!REG) $('#bi-caption').textContent = 'The game server is not answering. Try again in a minute.';
  }
}

const FAUCET = 'https://faucet.gno.land';
// The server says which chain it plays on; mainnet GNOT is real, testnet GNOT is free.
const onMainnet = () => REG?.chainid === 'gnoland-1';
const netName = () => (onMainnet() ? 'Gno.land mainnet' : `${REG.chainid} testnet`);
const minGnot = () => (onMainnet() ? 1 : 0.2);
const PHONE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && !matchMedia('(pointer: fine)').matches);
function caption() {
  if (!REG) return;
  const cap = $('#bi-caption');
  if (REG.stale && wallet.address) {
    cap.innerHTML = `Badged in as <b>${shortAddr(wallet.address)}</b>. The ${netName()} is not answering right now, so cases can't open. This page retries by itself.`;
  } else if (!wallet.available() && PHONE) {
    cap.innerHTML = `Adena, the Gno.land wallet, runs on desktop browsers for now (Chrome, Brave, Edge, Firefox). On this phone, press "No wallet? Play now" below; badge in from a computer to keep your badge.`;
  } else if (!wallet.available()) {
    cap.innerHTML = onMainnet()
      ? `To keep your badge: Adena is a free browser extension, about a minute to set up. Your wallet needs about 1 GNOT on Gno.land mainnet for each case.`
      : `To keep your badge: Adena is a free browser extension, about a minute to set up, and testnet GNOT is free at <a href="${FAUCET}" target="_blank" rel="noopener">faucet.gno.land</a>.`;
  } else if (!wallet.address) {
    cap.innerHTML = `Adena found. Connecting switches it to ${onMainnet() ? 'Gno.land mainnet' : 'the Gno.land testnet'} (${REG.chainid}).`;
  } else if (wallet.gnot < 1) {
    cap.innerHTML = onMainnet()
      ? `<b>${shortAddr(wallet.address)}</b> has ${wallet.gnot.toFixed(2)} GNOT. Each case needs about 1 GNOT on Gno.land mainnet. Add GNOT to this address, then press the button again.`
      : `<b>${shortAddr(wallet.address)}</b> has ${wallet.gnot.toFixed(2)} GNOT. Each case needs about 0.2. Get free testnet GNOT at <a href="${FAUCET}" target="_blank" rel="noopener">faucet.gno.land</a>, then press the button again.`;
  } else {
    cap.innerHTML = `Badged in as <b>${shortAddr(wallet.address)}</b> · ${wallet.gnot.toFixed(1)} ${onMainnet() ? '' : 'testnet '}GNOT · block ${REG.height}. Adena will ask you to sign two things: opening the case, and your accusation.`;
  }
}

function setClearance(c) {
  clearance = Math.max(1, Number(c) || 1);
  level = levelChosen ? Math.min(level, clearance) : clearance;
  for (const r of document.querySelectorAll('.rung')) {
    const l = Number(r.dataset.level);
    r.disabled = l > clearance;
    r.classList.toggle('you', l === level);
    r.querySelector('em').textContent = l === level ? 'YOU' : l > clearance ? (wallet.address ? 'LOCKED' : 'ADENA') : '';
    if (l > 1 && !wallet.address) r.title = 'Clearance is kept on your own address: badge in with Adena to climb';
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
  if (REG?.stale) { $('#bi-caption').textContent = `The ${netName()} is not answering right now, so a case can't be opened on chain. This page retries by itself; try again in a minute.`; return; }
  sfx.unlock(); sfx.stopTitleMusic(); sfx.boot();
  voice.prefetch(ARIA_HELLO, 'aria'); // ready by the time the case opens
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
    let body = { mode: 'guest', level: 1 };
    if (mode === 'wallet') {
      // A case this wallet already opened but never played (tab closed, testnet dropped): resume it, no second signature.
      let caseId = (await api('/api/waiting', { player: wallet.address }).catch(() => ({}))).caseId;
      if (caseId) st.textContent = `Resuming case ${caseId}, which your wallet already opened…`;
      else {
        st.textContent = 'Approve "casefile.Open" in Adena. This opens your case on chain, signed by you.';
        clearInterval(spin);
        caseId = await openFromWallet({
          sign: () => wallet.call(REG.paths.casefile, 'Open', [level]),
          parse: parseCaseId,
          waiting: async () => (await api('/api/waiting', { player: wallet.address })).caseId,
        });
      }
      body = { mode: 'wallet', level, player: wallet.address, caseId };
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
// Adena injects window.adena a moment after the page loads; give it time before sending anyone to install it.
async function adenaReady(ms = 2500) {
  for (const end = Date.now() + ms; !wallet.available() && Date.now() < end;) await sleep(100);
  return wallet.available();
}
$('#btn-adena').onclick = async () => {
  if (!(await adenaReady())) {
    if (PHONE) { caption(); $('#btn-guest').focus(); return; }
    window.open('https://www.adena.app/', '_blank', 'noopener'); return;
  }
  if (!REG) { $('#bi-caption').textContent = 'Still reaching Gno.land… try again in a moment.'; return; }
  if (!wallet.address || wallet.gnot < minGnot()) {
    try {
      await wallet.connect(REG.chainid, REG.rpc);
      $('#btn-adena').textContent = wallet.gnot < minGnot() ? 'Check my balance again' : 'Start my case';
      caption();
      setClearance(await clearanceOf(wallet.address));
    } catch (e) {
      const m = String(e.message || e);
      $('#bi-caption').textContent = isNetworkBlip(m)
        ? `Adena couldn't reach the ${netName()} ("${m}"). The network is having a moment; we already retried three times. Press the button again in a minute.`
        : m;
    }
    return;
  }
  newCase('wallet');
};
// Extensions inject window.adena a moment after load, sometimes many seconds on a busy
// browser: only say Adena is missing once it has had time to appear.
if (PHONE && !wallet.available()) $('#btn-adena').textContent = 'Adena needs a desktop browser';
else adenaReady(15000).then((ok) => {
  if (wallet.address) return;
  $('#btn-adena').textContent = ok ? 'Badge in with Adena' : 'Get Adena, the free Gno.land wallet';
  caption();
});

async function clearanceOf(addr) {
  try { return (await api('/api/clearance', { address: addr })).clearance; } catch { return 1; }
}

$('#btn-how').onclick = () => { sfx.open('paper'); $('#how').hidden = !$('#how').hidden; };

health();
loadRegister();
setInterval(loadRegister, 12000);
