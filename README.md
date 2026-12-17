# ARIA Was Here

**ARIA can rewrite every file at Envydia. She can't rewrite the chain.**

**Play it now, on Gno.land mainnet: [aria-was-here.54-255-109-186.sslip.io](https://aria-was-here.54-255-109-186.sslip.io)** · straight to the game: [/play](https://aria-was-here.54-255-109-186.sslip.io/play)

**Demo video (4:26):** [youtu.be/wcR1128p7Eg](https://youtu.be/wcR1128p7Eg) · **How to play (1:13):** [youtu.be/HNsN32TQ-nU](https://youtu.be/HNsN32TQ-nU)

[![CI](https://github.com/tomcode1000/aria-was-here/actions/workflows/ci.yml/badge.svg)](https://github.com/tomcode1000/aria-was-here/actions/workflows/ci.yml)
[![tests](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/tomcode1000/aria-was-here/main/docs/assets/test-badge.json)](docs/assets/test-summary.json)
[![Gno.land mainnet](https://img.shields.io/badge/Gno.land-mainnet%20(gnoland--1)-0b0b0b)](https://gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/casefile)
[![Onyx testnet](https://img.shields.io/badge/Gno.land-Onyx%20testnet%20(onyx--1)-555)](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/casefile)
[![video](https://img.shields.io/badge/video-demo%204%3A26-e8458b)](https://youtu.be/wcR1128p7Eg)
![gno](https://img.shields.io/badge/gno-v1.8.1-555)
[![live demo](https://img.shields.io/badge/live%20demo-play%20now-e8458b)](https://aria-was-here.54-255-109-186.sslip.io/play)
[![Gnome Tavern](https://img.shields.io/badge/hackathon-Gnome%20Tavern-e8458b)](https://dorahacks.io/hackathon/gnome-tavern/detail)

A detective game on [Gno.land](https://gno.land). Envydia's company AI, ARIA, edits the evidence while
you investigate and swears she didn't. You catch her the only way that works: the chain wrote down
who changed every record, and nobody, ARIA included, can change that trail.

**Play it in three steps, with no time limit:**
Start at the landing page (`/`), or go straight to the game at `/play`. Badge in with Adena, or press **No wallet? Play now**.

1. **Watch ARIA change a record** in the 30-second briefing, then check the ledger and see her name in it.
2. **Investigate:** talk to three suspects, read the badge log and the mail. ARIA keeps editing them while you play.
3. **Find the edit that framed someone, and sign the warrant.** The answer was sealed on chain before you started.

**What you learn:** most blockchains record who signed. Gno.land records which program called which, so an
AI can't hide behind another program. Four Gno skills, each one something you do to win: trace the caller
chain, get refused by a realm's own permission check, read a realm's code from the chain, verify a sealed answer.

**Why it matters:** AI agents are starting to act on chain, and they rarely act directly. They call a
trusted contract, such as a treasury, a router or a maintenance job, and let that contract do the work. On most chains the
record then shows the trusted contract, or the key that signed, and the agent behind it disappears. On
Gno.land every realm call carries the full chain of callers, so a record can name the program behind the
program. ARIA Was Here turns that into something you feel: she launders her edits through facilities, and
the trail still says `Behind: aria`. If AI agents run things, this is how you audit them.

Built for the [Gnome Tavern hackathon](https://dorahacks.io/hackathon/gnome-tavern/detail).

> **Live:** the game at [aria-was-here.54-255-109-186.sslip.io](https://aria-was-here.54-255-109-186.sslip.io) plays on **Gno.land mainnet** (`gnoland-1`), on all six realms ([case office](https://gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/casefile)), with a case already played and solved there by a real Adena wallet ([c1 on mainnet](docs/runs/2026-12-17-case-c1.json)). The same six realms run on the Onyx testnet, where more cases were played ([saved runs](docs/runs/)).
> The `archive` realm plays a whole case on chain with no server at all: [play it in gnoweb](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/archive).

## For judges

> **If a network is slow when you look** (the Onyx testnet's RPC drops out for minutes at a time): every claim below still checks
> out offline. Run the tests (`cd gno && gno test ./...`, `npm test`), read the saved runs in [`docs/runs/`](docs/runs/), which hold the
> transactions and what the chain returned, and try the gnoweb links again a few minutes later. The game itself says when the
> network is not answering and retries by itself.

| Claim | Evidence |
|---|---|
| Every record change names the full chain of callers, captured by the chain, not by the caller | [`records.Set`](gno/r/ariawashere/records/records.gno) · test [`TestLaunderHidesBehindFacilitiesButTrailNamesAria`](gno/r/ariawashere/aria/aria_test.gno) |
| ARIA can launder a change through another realm, and the trail still names her | test [`TestTrailNamesAriaBehindFacilities`](gno/r/ariawashere/casefile/casefile_test.gno) |
| The answer is sealed before you play; nobody, including the game server, can change it after you accuse | [`casefile.Reveal`](gno/r/ariawashere/casefile/casefile.gno) · test [`TestSealCannotBeChangedAfterAccusation`](gno/r/ariawashere/casefile/casefile_test.gno) |
| Only the case office can award badges; the badges realm checks its caller itself | [`badges.Award`](gno/r/ariawashere/badges/badges.gno) · tests [`TestWalletCannotAwardItself`, `TestOtherRealmCannotAward`](gno/r/ariawashere/badges/badges_test.gno) |
| Wallets, even the game server's, cannot write records directly | tests [`TestWalletCannotWriteRecords`, `TestOperatorCannotWriteRecordsDirectly`](gno/r/ariawashere/records/records_test.gno) |
| The browser never holds the answer: the game server builds every AI prompt and keeps the salt; what it sends the page is checked for secrets | [`server/game.js`](server/game.js) · test [`the state sent to the browser never contains the answer`](tests/game.test.js) |
| The documents you read are the chain's records: badge rows as text, emails and clues as sha256 fingerprints you can hash in your browser | [`server/evidence.js`](server/evidence.js) · [tests](tests/evidence.test.js) |
| 515 tests (81 realm tests in Gno, 434 game server and wallet tests in Node), run by CI on every push, with format, lint and CodeQL | [CI workflow](.github/workflows/ci.yml) · [CodeQL](.github/workflows/codeql.yml) · [test summary](docs/assets/test-summary.json) |
| Badge-in with Adena: switches to `onyx-1` only when needed (adding the network with the game's RPC if the wallet has never seen it), retries the testnet's time-outs but never a refusal, and never retries a signature, so nothing is signed twice | [`web/js/wallet.js`](web/js/wallet.js) · [340 wallet tests](tests/wallet-matrix.test.js): every starting network, connection state, time-out count, refusal and signed call ([more](tests/wallet.test.js)) |
| Archive mode: a case staged inside the player's own transaction and judged by contract rule, with no server, seal or operator | [`casefile.OpenArchive`](gno/r/ariawashere/casefile/casefile.gno) · [`archive.Stage`](gno/r/ariawashere/archive/archive.gno) · [21 tests](gno/r/ariawashere/archive/archive_test.gno) |
| Deployed on **Gno.land mainnet** (`gnoland-1`), all six realms, blocks 2325008–2325014, enabled by the Gno package approvers | [deployments/gnoland-1.json](deployments/gnoland-1.json) · gnoweb: [register](https://gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/casefile) · [records trail](https://gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/records) · [ARIA's statement](https://gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/aria) · [archive](https://gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/archive) · [badges](https://gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/badges) · [facilities](https://gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/facilities) |
| Played on **mainnet** on the live site with a real Adena wallet: the player's own address signed `casefile.Open` (block 2344913) and `casefile.Accuse` (block 2345052), named Serena Keating citing ARIA's direct edit #22 (she swapped Serena's 23:44 vault badge to Priya Nair, then flipped Priya's 19:00 exit to IN as cover); the sealed answer matched: solved. Before that, the operator role was handed to the game server's key on mainnet (`SetOperator`, blocks 2344742–2344745) | [c1 on mainnet as the chain holds it](docs/runs/2026-12-17-case-c1.json) · [case c1 on gnoweb](https://gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/casefile:case/c1) · Open tx [bf6c5d52…](https://gnoscan.io/transactions/details?chainId=gnoland-1&txhash=bf6c5d520eafdbbef9a4c884ad225922e8dad653d04522cd562a3815bdda74ee) · Accuse tx [1298ca0c…](https://gnoscan.io/transactions/details?chainId=gnoland-1&txhash=1298ca0cd3e9022119fa03e1e75326a604dc0c3e040b12c183d72e03130c557c) |
| Deployed on the Gno.land testnet (Onyx), all six realms, every upload recorded (earlier deployments: [envydia](deployments/onyx-1-envydia.json), [awh](deployments/onyx-1-awh.json)) | [deployments/onyx-1.json](deployments/onyx-1.json) · gnoweb: [register](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/casefile) · [records trail](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/records) · [ARIA's statement](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/aria) · [archive](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/archive) · [badges](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/badges) |
| Archive mode played live with only a wallet: `OpenArchive` staged the night and ARIA's frame-up in the player's own transaction (62M gas at Visitor, 96M at Analyst), `Accuse` was judged by contract rule, badge awarded, ARIA's exposed count went 0 → 1; the trail read back names aria → archive → casefile → the player | [c1 run](docs/runs/2026-12-10T20-42-14Z-archive-case-c1.json) · [c2 run (Analyst)](docs/runs/2026-12-10T20-42-41Z-archive-case-c2.json) · [script anyone can rerun with their own key](scripts/archive-case.sh) · [play it in gnoweb](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/archive) |
| A full case played on the live testnet: opened, record synced, ARIA launders a change through facilities, answer sealed, accused, revealed and solved; the trail read back from the chain names ARIA behind facilities | [saved run, 6 transactions + read-back](docs/runs/2026-12-10T11-44-18Z-live-case.json) · [case c4 on gnoweb](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/awh/casefile:case/c4) · [script](scripts/live-case.sh) · played on the first deployment, [onyx-1-awh.json](deployments/onyx-1-awh.json) |
| Played in the browser on the live testnet: case c2 solved from the ledger (ARIA's key edit, entry #45); case c3 shows ARIA's live edits at Analyst level, some direct and some laundered through facilities | [c2 as the chain holds it](docs/runs/2026-12-10-case-c2.json) · [c3](docs/runs/2026-12-10-case-c3.json) · [export script](scripts/export-case.mjs) |
| Played in the browser on the live testnet with no wallet (current `hq` deployment): case c4 opened, synced, edited by ARIA, sealed, accused and solved in 59 seconds | [c4 as the chain holds it](docs/runs/2026-12-11-case-c4.json) · [case c4 on gnoweb](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/casefile:case/c4) |
| Played in the browser on the live testnet with a real Adena wallet: the player's own address signed `casefile.Open` and `casefile.Accuse`, named Elena Voss citing ARIA's edit #116, and the case office revealed the seal: solved, and the badges realm raised that wallet's clearance to Analyst | [c5 as the chain holds it](docs/runs/2026-12-11-case-c5.json) · [case c5 on gnoweb](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/casefile:case/c5) |
| Hosted: the game server runs on its own testnet key, and the realms' operator role was handed to it on chain (`casefile`, `facilities` and `aria` `SetOperator`, blocks 1805624–1805626); case c6 was then played on the live site with no wallet and solved | [play it](https://aria-was-here.54-255-109-186.sslip.io/play) · [c6 as the chain holds it](docs/runs/2026-12-12-case-c6.json) · [case c6 on gnoweb](https://onyx.testnets.gno.land/r/g1mf806xf5u6r2adwa3zkzs2tum6dgat89y7k9x4/hq/casefile:case/c6) · [hand-over script](scripts/hand-over.sh) · [server install](deploy/lightsail-add.sh) |
| A dropped testnet request never sends a transaction twice: the server checks the account's sequence number, reads a landed call's result back from the chain, and resends only when nothing landed | [`settle`](server/chain.js) · [tests](tests/settle.test.js) |
| Each Gno idea is something the player does: catch ARIA behind facilities, have the chain refuse your own write to `records` (simulated with `gnokey -simulate only`, nothing broadcast), read ARIA's code from the chain (`vm/qfile`), check the seal; case c6 played this way on the live testnet | [c6 run](docs/runs/2026-12-10-case-c6.json) · [`tryWrite`, `source`](server/game.js) · tests [`putting a record back yourself is refused…`](tests/game.test.js), [`chainError`](tests/chain.test.js) |
| Reviewed against Gno's own contract-review checklist: `cur.IsCurrent()` on every state change, `IsUserCall()` for wallet-only calls, copies instead of pointers, sanitized `Render` | tests [`TestGetEntryReturnsACopy`, `TestRenderEscapesCaseIDAndValues`](gno/r/ariawashere/records/records_test.gno), [`TestAccusedNameCannotInjectMarkdown`](gno/r/ariawashere/casefile/casefile_test.gno) |

## How a case plays

1. **Open a case** from your wallet. The case office realm seals the true answer on chain first (a hash).
2. **ARIA edits records while you investigate.** Sometimes directly, sometimes through the facilities
   realm so the change looks like a routine sync.
3. **Investigate.** The suspects, ARIA among them, can lie to you in interviews. The records trail can't:
   for every change it shows the realm that wrote it and the realm behind that one.
4. **Accuse** from your wallet: name the culprit and point to the trail entry that proves it.
5. **The seal is opened** and checked on chain. Solve it and the badges realm raises your clearance,
   which unlocks harder cases.

## What playing teaches you about Gno

| Gno idea | Where you meet it in the game | Where it is in the code |
|---|---|---|
| Only a realm's own code can change its data | Records only change through `records.Set`, never by a wallet | [records.gno](gno/r/ariawashere/records/records.gno) |
| A realm knows who called it, all the way back to the signer | The trail's *Writer* and *Behind* columns come from `cur.Previous()` | [`callerChain`](gno/r/ariawashere/records/records.gno) |
| Realms call each other and check each other | ARIA calls facilities, facilities calls records; badges refuses anyone but the case office | [aria.gno](gno/r/ariawashere/aria/aria.gno), [badges.gno](gno/r/ariawashere/badges/badges.gno) |
| Code and state are public | ARIA's page says she made 0 edits; her published code and the trail say otherwise | [aria.gno](gno/r/ariawashere/aria/aria.gno) |
| Pages render from the realm itself | The public register, case files and leaderboard are `Render` pages in gnoweb | each realm's `Render` |

## The realms

| Realm | Role |
|---|---|
| [`records`](gno/r/ariawashere/records) | Envydia's record store and the append-only trail |
| [`facilities`](gno/r/ariawashere/facilities) | The building's routine sync (the night's records go in as one batch), and ARIA's favourite cover. She can't batch: each of her edits is its own trail entry |
| [`aria`](gno/r/ariawashere/aria) | The company AI: `Amend` (direct) and `Launder` (through facilities) |
| [`casefile`](gno/r/ariawashere/casefile) | Opens cases, seals answers, takes accusations, judges them |
| [`badges`](gno/r/ariawashere/badges) | Badges, clearance levels and the leaderboard |
| [`archive`](gno/r/ariawashere/archive) | CASE 00 written into the chain, so a case can be played and judged in gnoweb with no game server (generated from [`server/case00.js`](server/case00.js); CI checks it stays in step) |

**What the game server (operator) can and cannot do.** It opens and seals cases and plays ARIA's moves.
It cannot write a record without the trail naming the realm it went through, cannot accuse for you,
cannot change a sealed answer, and cannot award a badge. Its address is written in the code (`// OPERATOR`).

## Run the tests

Needs [gno v1.8.1](https://github.com/gnolang/gno/releases/tag/v1.8.1) with `GNOROOT` pointing at the
same tag's source (Linux/macOS; on Windows use WSL).

```sh
(cd gno && gno test ./... -v)          # realms
npm test                               # game server
node --test --test-reporter=tap tests/*.test.js > /tmp/node.txt
(cd gno && gno test ./... -v 2>&1) | node scripts/test-summary.mjs /tmp/node.txt   # refresh the badge numbers
```

## Run the game

Node 20+, and `gnokey` with the operator key (the deploy key) for the server to sign case transactions.
`.env` holds `DEEPSEEK_API_KEY` (cases, suspects, ARIA) and optionally `FISH_AUDIO_API_KEY` (voices).

```sh
GNOKEY_NAME=awh-operator GNOKEY_PASSFILE=~/.awh/keypass npm start   # http://localhost:5177
```

Each case is one set of transactions: `casefile.Open` → `facilities.SyncAll` (the night's records) →
ARIA's key edit → `casefile.Seed` (the sealed answer) → ARIA's live edits → `casefile.Accuse` → `casefile.Reveal`.
Two ways to play. **With [Adena](https://www.adena.app/):** you sign `Open` and `Accuse` yourself, the badge goes to your
address, and your clearance unlocks the Analyst and Inspector cases. **No wallet:** the game server signs these
transactions for you, at Visitor level.

## Host it

On a Lightsail box that already runs Caddy (Lightsail → instance → Connect using SSH):

```sh
sudo mkdir -p /opt/aria-was-here && sudo chown "$USER":"$USER" /opt/aria-was-here
git clone https://github.com/tomcode1000/aria-was-here.git /opt/aria-was-here
bash /opt/aria-was-here/deploy/lightsail-add.sh aria-was-here.<ip-with-dashes>.sslip.io
```

The script installs a checksum-verified `gnokey`, creates a new key on the server (its recovery phrase never
leaves the box) and prints its address. Fund it at faucet.gno.land, add the AI keys to `/opt/aria-was-here/.env`,
then the current operator hands the role over on chain with `scripts/hand-over.sh <address>` (three public
`SetOperator` transactions). Update later with `bash /opt/aria-was-here/deploy/update.sh`.

## Honest limitations

- **The game server is trusted for the story, not the verdict.** It writes the case and plays ARIA. It cannot
  change the sealed answer, accuse for you, award a badge, or hide a write from the trail.
- **Playing without a wallet means the game server signs for you.** Everything still happens on chain, but the badge goes to the server's shared wallet and you stay at Visitor. With [Adena](https://www.adena.app/) you sign `Open` and `Accuse` yourself, and badges and clearance go to your own address (on mainnet a case takes about 1 GNOT from your wallet). The archive mode needs no server at all.
- **Adena runs on desktop browsers** (Chrome, Brave, Edge, Firefox). On a phone the game offers a guest case instead.
- **Every case costs gas and storage** (about 9–12 transactions), paid by the game server's key; on mainnet a case without a wallet costs it about 15 GNOT, most of it the storage deposit for the case's records.
- **The ledger makes ARIA's edits findable by design.** The puzzle is reading which edit framed whom, not finding
  that she edited; from Analyst up she hides behind facilities, which also makes honest syncs.

## Credits

ARIA Was Here rebuilds the author's earlier game *Tuesday Never Happened* (an off-chain AI deduction game)
around Gno.land. The characters, story and art style carry over; the realms, the on-chain trail and the
sealed answers are new.
