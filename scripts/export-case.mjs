// Saves one case exactly as the chain holds it (case office record + records trail),
// with each trail entry's authorship in plain words, to docs/runs/.
//   node scripts/export-case.mjs c2 [note]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChain, loadDeployment } from '../server/chain.js';
import { authorship } from '../server/evidence.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [id, note = ''] = process.argv.slice(2);
if (!/^c\d+$/.test(id || '')) { console.error('usage: node scripts/export-case.mjs <case id> [note]'); process.exit(1); }
const dep = loadDeployment(root);
const chain = createChain(dep);
const c = JSON.parse(await chain.evaluate('casefile', `CaseJSON("${id}")`));
const trail = JSON.parse(await chain.evaluate('records', `TrailJSON("${id}")`));
const height = await chain.height();
const out = {
  chainid: dep.chainid, remote: dep.remote, readAtHeight: height, readAt: new Date().toISOString(), note,
  realms: dep.paths, case: c,
  trail: trail.map((e) => ({ ...e, who: authorship(e).who })),
  ariaEdits: trail.filter((e) => authorship(e).aria).map((e) => ({ seq: e.seq, height: e.height, key: e.key, old: e.old, new: e.new, who: authorship(e).who, note: e.note })),
};
const file = path.join(root, 'docs', 'runs', `${out.readAt.slice(0, 10)}-case-${id}.json`);
fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
console.log(`${id}: ${c.status}, ${trail.length} trail entries, ${out.ariaEdits.length} by ARIA -> ${path.relative(root, file)}`);
