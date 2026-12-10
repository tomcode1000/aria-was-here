// Adena, the Gno.land browser wallet. Optional: guests play with the game server's wallet.
const adena = () => window.adena;

export const wallet = {
  available: () => !!adena(),
  address: null,
  gnot: 0,

  async connect(chainId, rpcUrl) {
    const a = adena();
    if (!a) throw new Error('Adena is not installed');
    const est = await a.AddEstablish('ARIA Was Here');
    if (est?.status === 'failure' && est?.type !== 'ALREADY_CONNECTED') throw new Error(est.message || 'Adena connection refused');
    const sw = await a.SwitchNetwork(chainId).catch(() => null);
    if (!sw || sw.status !== 'success') {
      await a.AddNetwork({ chainId, chainName: 'Gno.land ' + chainId, rpcUrl });
      const again = await a.SwitchNetwork(chainId);
      if (again?.status !== 'success') throw new Error(`Switch Adena to ${chainId} and try again`);
    }
    const acc = await a.GetAccount();
    if (acc?.status !== 'success') throw new Error(acc?.message || 'Adena has no account');
    wallet.address = acc.data.address;
    // coins look like "12345678ugnot"
    wallet.gnot = Number(/(\d+)ugnot/.exec(acc.data.coins || '')?.[1] || 0) / 1e6;
    return wallet.address;
  },

  // A realm call signed in Adena. The player sees and approves every one.
  async call(pkgPath, func, args) {
    const a = adena();
    const r = await a.DoContract({
      messages: [{ type: '/vm.m_call', value: { caller: wallet.address, send: '', pkg_path: pkgPath, func, args: args.map(String) } }],
      gasFee: 100000,
      gasWanted: 30000000,
    });
    if (r?.status !== 'success') throw new Error(r?.message || 'transaction rejected');
    return r.data;
  },
};
