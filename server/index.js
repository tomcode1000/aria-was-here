// ARIA Was Here: game server. Serves web/, runs cases on the Gno.land chain,
// and keeps the AI keys, the operator key and each case's answer off the browser.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createChain, loadDeployment } from './chain.js';
import { createLlm } from './llm.js';
import { createGame } from './game.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch { /* no .env */ }

const PORT = Number(process.env.PORT || 5188);
const WEB = path.join(ROOT, 'web');
const FISH = process.env.FISH_AUDIO_API_KEY || '';
const FISH_MODEL = process.env.FISH_AUDIO_MODEL || 'speech-1.6';
let VOICES = {};
try { VOICES = JSON.parse(fs.readFileSync(path.join(ROOT, 'voices.json'), 'utf8')); } catch { /* optional */ }

const dep = loadDeployment(ROOT);
const chain = createChain(dep);
const llm = createLlm();
const game = createGame({ chain, llm });

/* ───────── limits: a public link must not drain the AI credits or the testnet key ───────── */
const LIMITS = { sim: 60, src: 120, llm: Number(process.env.LLM_PER_HOUR || 150), tts: Number(process.env.TTS_PER_HOUR || 120), case: Number(process.env.CASES_PER_HOUR || 6) };
const MAX_LIVE_CASES = Number(process.env.MAX_LIVE_CASES || 8);
const DAILY_CAP = Number(process.env.DAILY_CAP || 6000);
const hits = new Map();
let day = { date: new Date().toISOString().slice(0, 10), count: 0 };
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').split(',')[0].trim();
function allow(kind, req) {
  const today = new Date().toISOString().slice(0, 10);
  if (day.date !== today) day = { date: today, count: 0 };
  if (day.count >= DAILY_CAP) return false;
  const key = `${kind}:${clientIp(req)}`;
  const t = Date.now();
  const list = (hits.get(key) || []).filter((x) => t - x < 3600_000);
  if (list.length >= LIMITS[kind]) { hits.set(key, list); return false; }
  list.push(t);
  hits.set(key, list);
  day.count++;
  return true;
}
setInterval(() => { const t = Date.now(); for (const [k, v] of hits) if (!v.some((x) => t - x < 3600_000)) hits.delete(k); }, 600_000).unref();

function send(res, code, body, type = 'application/json', cache = 'no-store') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
async function readJson(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 60_000) throw new Error('too big'); }
  return JSON.parse(raw || '{}');
}

const ttsCache = new Map();
async function tts(req, res) {
  if (!FISH) return send(res, 503, { error: 'tts not configured' });
  const { text, voice = 'neutral' } = await readJson(req);
  const clean = String(text || '').replace(/[*_~`]/g, '').slice(0, 600).trim();
  if (!clean) return send(res, 400, { error: 'text required' });
  const ref = VOICES[voice] || VOICES.neutral;
  const ck = `${ref}|${clean}`;
  if (ttsCache.has(ck)) return send(res, 200, ttsCache.get(ck), 'audio/mpeg');
  if (!allow('tts', req)) return send(res, 429, { error: 'voice limit reached' });
  const body = { text: clean, format: 'mp3', mp3_bitrate: 64, latency: 'balanced' };
  if (ref) body.reference_id = ref;
  const r = await fetch('https://api.fish.audio/v1/tts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${FISH}`, 'Content-Type': 'application/json', model: FISH_MODEL },
    body: JSON.stringify(body),
  });
  if (!r.ok) return send(res, 502, { error: `tts upstream ${r.status}` });
  const buf = Buffer.from(await r.arrayBuffer());
  if (ttsCache.size > 300) ttsCache.clear();
  ttsCache.set(ck, buf);
  send(res, 200, buf, 'audio/mpeg');
}

let registerCache = { at: 0, data: null };
// The testnet RPC sometimes drops out. What never changes (chain id, realm paths) is always served,
// with the last numbers the chain gave, so a wallet can still connect and the page says it is stale.
async function register() {
  if (Date.now() - registerCache.at < 4000 && registerCache.data) return registerCache.data;
  let height, stats, clearance;
  try {
    [height, stats, clearance] = await Promise.all([
      chain.height(),
      chain.evaluateAll('casefile', 'Stats()'),
      chain.evaluate('badges', `Clearance(${JSON.stringify(chain.operator)})`),
    ]);
  } catch (e) {
    const last = registerCache.data;
    return { ...(last || { chainid: chain.chainid, height: null, opened: null, solved: null, failed: null, operator: chain.operator, guestClearance: 1, paths: chain.paths, gnoweb: process.env.GNOWEB || 'https://onyx.testnets.gno.land', rpc: chain.remote }), stale: true, chainError: String(e.message || e) };
  }
  const data = { chainid: chain.chainid, height, opened: stats[0], solved: stats[1], failed: stats[2], operator: chain.operator, guestClearance: clearance, paths: chain.paths, gnoweb: process.env.GNOWEB || 'https://onyx.testnets.gno.land', rpc: chain.remote };
  registerCache = { at: Date.now(), data };
  return data;
}

const liveCases = () => [...game.sessions.values()].filter((s) => ['preparing', 'ready', 'accusing'].includes(s.status)).length;

const routes = {
  'GET /api/health': async () => ({ ok: true, llm: llm.ready, model: llm.model, tts: !!FISH, chain: chain.chainid, signer: chain.canSign() }),
  'GET /api/register': async () => register(),
  'POST /api/clearance': async (req, body) => {
    if (!/^g1[0-9a-z]{38}$/.test(String(body.address))) return [400, { error: 'not a g1 address' }];
    const a = JSON.stringify(body.address);
    const [clearance, solved] = await Promise.all([chain.evaluate('badges', `Clearance(${a})`), chain.evaluate('badges', `Solved(${a})`)]);
    return { clearance, solved };
  },
  'POST /api/waiting': async (req, body) => {
    if (!/^g1[0-9a-z]{38}$/.test(String(body.player))) return [400, { error: 'not a g1 address' }];
    return { caseId: await game.waiting(body.player) };
  },
  'POST /api/case': async (req, body) => {
    if (!allow('case', req)) return [429, { error: 'Too many cases from here this hour. Try again later.' }];
    if (liveCases() >= MAX_LIVE_CASES) return [503, { error: 'The case office is full right now. Try again in a few minutes.' }];
    const mode = body.mode === 'wallet' ? 'wallet' : 'guest';
    if (mode === 'wallet' && (!/^g1[0-9a-z]{38}$/.test(String(body.player)) || (body.caseId != null && !/^c\d+$/.test(String(body.caseId))))) return [400, { error: 'wallet cases need a g1 address' }];
    // Without a wallet you play at Visitor: clearance belongs to a player's own address.
    const s = game.start({ level: mode === 'guest' ? 1 : body.level, mode, player: body.player, caseId: body.caseId });
    return { sid: s.sid };
  },
  'POST /api/state': async (req, body) => (await game.state(body.sid, { viewed: Array.isArray(body.viewed) ? body.viewed : [], room: body.room ?? null, begin: body.begin === true })) || [404, { error: 'no such session' }],
  'POST /api/ask': async (req, body) => {
    if (!allow('llm', req)) return [429, { error: 'Slow down, detective — try again in a bit.' }];
    return game.askSuspect(body.sid, body.suspect, body.history);
  },
  'POST /api/aria': async (req, body) => {
    if (!allow('llm', req)) return [429, { error: 'Slow down, detective — try again in a bit.' }];
    return game.askAria(body.sid, body.history, body.transcripts);
  },
  'POST /api/objection': async (req, body) => {
    if (!allow('llm', req)) return [429, { error: 'Slow down, detective.' }];
    return game.objection(body.sid, body.suspect, body.evidence, body.drafts);
  },
  'POST /api/accuse': async (req, body) => game.accuse(body.sid, body.suspect, body.evidence),
  'POST /api/timeout': async (req, body) => game.timeout(body.sid),
  'POST /api/try-write': async (req, body) => {
    if (!allow('sim', req)) return [429, { error: 'Slow down, detective.' }];
    return game.tryWrite(body.sid, body.seq);
  },
  'POST /api/source': async (req, body) => {
    if (!allow('src', req)) return [429, { error: 'Slow down, detective.' }];
    return game.source(String(body.realm || ''));
  },
  'POST /api/tts': null,
};

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  if (p === '/play') p = '/play.html';
  const file = path.normalize(path.join(WEB, p));
  if (!file.startsWith(WEB + path.sep)) return send(res, 403, 'forbidden', 'text/plain');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const cache = p.startsWith('/audio/') ? 'public, max-age=604800' : 'no-cache';
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && p.startsWith('/audio/')) {
      const start = m[1] ? Number(m[1]) : Math.max(0, buf.length - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(Number(m[2]), buf.length - 1) : buf.length - 1;
      if (start >= buf.length || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${buf.length}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Cache-Control': cache, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${buf.length}`, 'Content-Length': end - start + 1 });
      return res.end(buf.subarray(start, end + 1));
    }
    send(res, 200, buf, type, cache);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const route = `${req.method} ${url.pathname}`;
    if (route === 'POST /api/tts') return await tts(req, res);
    if (route in routes) {
      const body = req.method === 'POST' ? await readJson(req) : {};
      const out = await routes[route](req, body);
      return Array.isArray(out) ? send(res, out[0], out[1]) : send(res, 200, out);
    }
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'no such endpoint' });
    serveStatic(req, res, url);
  } catch (e) {
    send(res, 500, { error: String(e.message || e).slice(0, 300) });
  }
});

server.listen(PORT, () => console.log(`ARIA WAS HERE → http://localhost:${PORT}  (chain ${chain.chainid}, signer ${chain.canSign() ? 'ready' : 'MISSING'})`));
