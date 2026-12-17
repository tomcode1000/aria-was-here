// The landing page: Exhibit A replays ARIA's edit on a loop, and the numbers come from the chain.
const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function replay() {
  const ex = $('#exhibit');
  const steps = ['s1', 's2', 's3', 's4'];
  if (reduced) { ex.classList.add(...steps); return; }
  for (;;) {
    ex.classList.remove(...steps);
    await sleep(1600);
    ex.classList.add('jolt', 's1');
    await sleep(600); ex.classList.remove('jolt');
    await sleep(700); ex.classList.add('s2');
    await sleep(2200); ex.classList.add('s3');
    await sleep(1000); ex.classList.add('s4');
    await sleep(4600);
  }
}

async function register() {
  const el = $('#register');
  try {
    const r = await (await fetch('/api/register')).json();
    if (!r.chainid) throw new Error('no register');
    el.classList.add('live');
    el.lastChild.textContent = ` Live on Gno.land ${r.chainid} · block ${Number(r.height).toLocaleString()} · ${r.opened} cases opened · ${r.solved} solved`;
    $('#case-no').textContent = `#${String(r.opened + 1).padStart(4, '0')}`;
    $('#r-live').href = `${r.gnoweb.replace(/\/$/, '')}/${r.paths.records.replace('gno.land/', '')}`;
    if (r.paths.archive) $('#r-archive').href = `${r.gnoweb.replace(/\/$/, '')}/${r.paths.archive.replace('gno.land/', '')}`;
    $('#r-live-b').textContent = r.chainid === 'gnoland-1' ? 'LIVE ON GNO.LAND MAINNET' : 'LIVE ON GNO.LAND TESTNET';
    $('#r-live-s').textContent = `Block ${Number(r.height).toLocaleString()} · every record and ARIA edit in gnoweb`;
  } catch {
    el.classList.remove('live');
    el.lastChild.textContent = ' Public register: the chain is not answering right now';
  }
}

async function tests() {
  try {
    const r = await (await fetch('https://raw.githubusercontent.com/tomcode1000/aria-was-here/main/docs/assets/test-summary.json')).json();
    if (r.total && r.failed === 0) $('#r-tests').textContent = `${r.total} TESTS, ALL PASSING`;
  } catch { /* keep the static wording */ }
}

replay();
register();
setInterval(register, 15000);
tests();
