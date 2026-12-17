// Adena, the Gno.land browser wallet. Optional: guests play with the game server's wallet.
// makeWallet takes the Adena object as a function so tests can hand it a fake one.

// The Onyx RPC drops out for seconds at a time; Adena reports that as a time-out or a network error.
export const isNetworkBlip = (m) => /timed? ?out|timeout|network ?error|network request|network response|ERR_NETWORK|failed to fetch|\b50[234]\b|ECONN|ETIMEDOUT/i.test(String(m || ''));

// Adena's coins look like "12345678ugnot" (sometimes with other denoms after a comma).
export const gnotOf = (coins) => Number(/(\d+)ugnot/.exec(String(coins || ''))?.[1] || 0) / 1e6;

// One call to Adena, retried while the testnet is blipping. Refusals and real errors are not retried.
async function steady(fn, { tries, wait, sleep }) {
  for (let i = 1; ; i++) {
    try {
      const r = await fn();
      if (r?.status === 'failure' && isNetworkBlip(r.message) && i < tries) { await sleep(wait * i); continue; }
      return r;
    } catch (e) {
      if (!isNetworkBlip(e?.message || e) || i >= tries) throw e;
      await sleep(wait * i);
    }
  }
}

export function makeWallet(getAdena, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)), tries = 3, wait = 2500 } = {}) {
  const opt = { sleep, tries, wait };
  const w = {
    available: () => !!getAdena(),
    address: null,
    gnot: 0,

    async connect(chainId, rpcUrl) {
      const a = getAdena();
      if (!a) throw new Error('Adena is not installed');
      const est = await a.AddEstablish('ARIA Was Here');
      if (est?.status === 'failure' && est?.type !== 'ALREADY_CONNECTED') throw new Error(est.message || 'Adena connection refused');
      // Already on the right chain? Then there is nothing to switch.
      const net = a.GetNetwork ? await a.GetNetwork().catch(() => null) : null;
      if (net?.data?.chainId !== chainId) {
        const sw = await steady(() => a.SwitchNetwork(chainId), opt).catch(() => null);
        if (!sw || sw.status !== 'success') {
          await a.AddNetwork({ chainId, chainName: 'Gno.land ' + chainId, rpcUrl }).catch(() => null);
          const again = await steady(() => a.SwitchNetwork(chainId), opt);
          if (again?.status !== 'success') throw new Error(isNetworkBlip(again?.message) ? again.message : `Switch Adena to ${chainId} and try again`);
        }
      }
      const acc = await steady(() => a.GetAccount(), opt);
      if (acc?.status !== 'success') throw new Error(acc?.message || 'Adena has no account');
      w.address = acc.data.address;
      w.gnot = gnotOf(acc.data.coins);
      return w.address;
    },

    // A realm call signed in Adena. The player sees and approves every one; never retried, so nothing is signed twice.
    async call(pkgPath, func, args, gasWanted = 30000000) {
      const a = getAdena();
      if (!a) throw new Error('Adena is not installed');
      if (!w.address) throw new Error('Badge in with Adena first');
      const r = await a.DoContract({
        messages: [{ type: '/vm.m_call', value: { caller: w.address, send: '', pkg_path: pkgPath, func, args: args.map(String) } }],
        gasFee: 100000,
        gasWanted,
      });
      if (r?.status !== 'success') throw new Error(r?.message || 'transaction rejected');
      return r.data;
    },
  };
  return w;
}

export const wallet = makeWallet(() => globalThis.window?.adena);

// The same for opening a case: Adena can lose its reply to casefile.Open even
// though the case opened on chain. While Adena is open, the game keeps asking the
// server for a case this wallet opened and has not played yet, and goes on as soon
// as there is one. A rejection in Adena stops it; nothing is ever signed twice.
export async function openFromWallet({ sign, waiting, parse = (d) => d, every = 5000, giveUpMs = 180000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
  let done = false;
  let data;
  let failed = null;
  const signing = Promise.resolve().then(sign).then((d) => { data = d; done = true; }, (e) => { failed = e; done = true; });
  const started = now();
  for (;;) {
    if (!done) await Promise.race([signing, sleep(every)]);
    if (failed && !isNetworkBlip(failed.message)) throw failed;
    const fromAdena = done && !failed ? parse(data) : undefined;
    if (fromAdena) return fromAdena;
    const opened = await Promise.resolve().then(waiting).catch(() => undefined);
    if (opened) return opened;
    if (done && !failed) return undefined; // signed, no id handed back: the server finds the case
    if (now() - started > giveUpMs) throw failed || new Error('your case has not reached the chain yet. Press Start my case again: if it opened, it resumes with no second signature');
    if (done) await sleep(every);
  }
}

// Adena can lose its reply when a testnet node drops the connection, even
// though the signed accusation landed. So while the wallet is open, the game
// keeps asking the case office, which opens the seal only once the chain itself
// shows the case as accused. A rejection in Adena still stops everything.
export async function accuseFromWallet({ sign, ask, onLanded = () => {}, every = 5000, giveUpMs = 180000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
  let signed = false;
  let failed = null;
  const signing = Promise.resolve().then(sign).then(() => { signed = true; onLanded(); }, (e) => { failed = e; });
  const started = now();
  for (let asked = false; ; asked = true) {
    // Wait for Adena or the next check; once Adena has answered, just pace the checks.
    if (!signed && !failed) await Promise.race([signing, sleep(every)]);
    else if (asked) await sleep(every);
    if (failed && !isNetworkBlip(failed.message)) throw failed;
    try {
      return await ask();
    } catch (e) {
      if (!/sign the warrant/i.test(String(e?.message))) throw e;
      if (now() - started > giveUpMs) throw failed || new Error('your accusation has not reached the chain yet');
    }
  }
}
