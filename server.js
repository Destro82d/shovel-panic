'use strict';
// Shovel Panic — original multiplayer treasure-dig game. No dependencies.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const WORLD = { w: 1600, h: 1000, cx: 800, cy: 500, rx: 720, ry: 420 };
const WIN_RADIUS = 30;
const DIG_COOLDOWN_MS = 1100;
const MAX_HOLES = 3000;
// Sponsor is ONLY shown if set via env after a sponsor has actually paid.
// Default: no sponsor, no cash prize — points & glory, said plainly.
const SPONSOR = process.env.SPONSOR_NAME
  ? { name: process.env.SPONSOR_NAME, prize: process.env.SPONSOR_PRIZE || '', url: process.env.SPONSOR_URL || '' }
  : null;

const state = {
  round: 0, startedAt: 0, chest: null, holes: [], winner: null,
  clue: '', clueLevel: 0, players: new Map(), board: new Map(), clients: new Set(),
  totalDigs: 0,
};

function inIsland(x, y, pad = 0) {
  const dx = (x - WORLD.cx) / (WORLD.rx - pad), dy = (y - WORLD.cy) / (WORLD.ry - pad);
  return dx * dx + dy * dy <= 1;
}
function randomChest() {
  for (;;) {
    const x = WORLD.cx + (Math.random() * 2 - 1) * (WORLD.rx - 70);
    const y = WORLD.cy + (Math.random() * 2 - 1) * (WORLD.ry - 70);
    if (inIsland(x, y, 60)) return { x: Math.round(x), y: Math.round(y) };
  }
}
function clueFor(level) {
  const c = state.chest; if (!c) return '';
  const ns = c.y < WORLD.cy ? 'north' : 'south';
  const ew = c.x < WORLD.cx ? 'west' : 'east';
  if (level === 1) return `Clue: the chest is in the ${ns} half of the island.`;
  if (level === 2) return `Clue: the chest is in the ${ns}-${ew} quarter.`;
  if (level >= 3) {
    const dCenter = Math.hypot(c.x - WORLD.cx, c.y - WORLD.cy);
    const band = dCenter < 220 ? 'near the middle' : dCenter < 450 ? 'midway out from the middle' : 'out toward the shore';
    return `Clue: ${ns}-${ew} quarter, ${band}.`;
  }
  return '';
}
function broadcast(type, data) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of state.clients) { try { res.write(msg); } catch (_) {} }
}
function leaderboard() {
  return [...state.board.entries()].map(([name, v]) => ({ name, wins: v.wins, digs: v.digs }))
    .sort((a, b) => b.wins - a.wins || b.digs - a.digs).slice(0, 10);
}
function publicState() {
  // NOTE: chest coordinates are never included here.
  return {
    round: state.round, startedAt: state.startedAt, holes: state.holes,
    online: state.players.size, clue: state.clue, winner: state.winner,
    leaderboard: leaderboard(), sponsor: SPONSOR, totalDigs: state.totalDigs,
    players: [...state.players.values()].map(p => ({ id: p.id, name: p.name, x: p.x, y: p.y, color: p.color })),
  };
}
let clueTimers = [];
function startRound() {
  state.round += 1; state.startedAt = Date.now(); state.chest = randomChest();
  state.holes = []; state.winner = null; state.clue = ''; state.clueLevel = 0;
  clueTimers.forEach(clearTimeout); clueTimers = [60, 130, 210].map((s, i) =>
    setTimeout(() => { state.clueLevel = i + 1; state.clue = clueFor(i + 1); broadcast('clue', { clue: state.clue }); }, s * 1000));
  broadcast('round', publicState());
}
function heatFor(dist) {
  const max = 1100;
  const heat = Math.max(0, Math.min(100, Math.round(100 * (1 - dist / max))));
  const label = dist <= WIN_RADIUS ? 'FOUND IT!' : dist < 70 ? 'BURNING' : dist < 140 ? 'Very hot'
    : dist < 260 ? 'Hot' : dist < 420 ? 'Warm' : dist < 650 ? 'Cold' : 'Freezing';
  return { heat, label };
}
const COLORS = ['#ff5d5d', '#ffb84d', '#4dd2ff', '#7dff6a', '#ff6ae0', '#ffe14d', '#9d7bff', '#4dffc3'];
function cleanName(n) {
  return String(n || '').replace(/[<>&"'`]/g, '').trim().slice(0, 16) || 'Digger';
}

// simple per-IP rate limit
const ipHits = new Map();
function rateLimited(ip) {
  const now = Date.now(); const arr = (ipHits.get(ip) || []).filter(t => now - t < 10000);
  arr.push(now); ipHits.set(ip, arr);
  if (ipHits.size > 5000) ipHits.clear();
  return arr.length > 120;
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req) {
  return new Promise(resolve => {
    let data = ''; req.on('data', c => { data += c; if (data.length > 4096) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (_) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

const INDEX = fs.readFileSync(path.join(__dirname, 'public', 'index.html'));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = req.headers['x-forwarded-for']?.split(',')[0] || req.socket.remoteAddress || '?';
  try {
    if (url.pathname === '/' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(INDEX);
    }
    if (url.pathname === '/health') return sendJson(res, 200, { ok: true, game: 'shovel-panic', round: state.round, online: state.players.size });
    if (url.pathname === '/api/state') return sendJson(res, 200, publicState());
    if (url.pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write(`event: init\ndata: ${JSON.stringify(publicState())}\n\n`);
      state.clients.add(res);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch (_) {} }, 25000);
      req.on('close', () => { clearInterval(ping); state.clients.delete(res); });
      return;
    }
    if (req.method === 'POST' && rateLimited(ip)) return sendJson(res, 429, { error: 'slow down' });

    if (url.pathname === '/api/join' && req.method === 'POST') {
      const body = await readBody(req);
      const name = cleanName(body.name);
      const id = crypto.randomBytes(12).toString('hex');
      const angle = Math.random() * Math.PI * 2;
      const p = { id, name, x: Math.round(WORLD.cx + Math.cos(angle) * 200), y: Math.round(WORLD.cy + Math.sin(angle) * 120),
        color: COLORS[state.players.size % COLORS.length], lastDig: 0, lastSeen: Date.now() };
      state.players.set(id, p);
      if (!state.board.has(name)) state.board.set(name, { wins: 0, digs: 0 });
      broadcast('online', { online: state.players.size });
      broadcast('player', { id: p.id, name: p.name, x: p.x, y: p.y, color: p.color });
      return sendJson(res, 200, { id, name, x: p.x, y: p.y, color: p.color, state: publicState() });
    }
    if (url.pathname === '/api/pos' && req.method === 'POST') {
      const body = await readBody(req); const p = state.players.get(body.id);
      if (!p) return sendJson(res, 404, { error: 'join first' });
      const x = Math.max(0, Math.min(WORLD.w, +body.x || p.x)), y = Math.max(0, Math.min(WORLD.h, +body.y || p.y));
      if (Math.hypot(x - p.x, y - p.y) > 260) return sendJson(res, 400, { error: 'too far' }); // anti-teleport
      p.x = Math.round(x); p.y = Math.round(y); p.lastSeen = Date.now();
      broadcast('player', { id: p.id, name: p.name, x: p.x, y: p.y, color: p.color });
      return sendJson(res, 200, { ok: true });
    }
    if (url.pathname === '/api/dig' && req.method === 'POST') {
      const body = await readBody(req); const p = state.players.get(body.id);
      if (!p) return sendJson(res, 404, { error: 'join first' });
      if (state.winner) return sendJson(res, 409, { error: 'round over, next round starting' });
      const now = Date.now();
      if (now - p.lastDig < DIG_COOLDOWN_MS) return sendJson(res, 429, { error: 'cooldown', waitMs: DIG_COOLDOWN_MS - (now - p.lastDig) });
      const x = +body.x, y = +body.y;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !inIsland(x, y)) return sendJson(res, 400, { error: 'dig on the island' });
      if (Math.hypot(x - p.x, y - p.y) > 90) return sendJson(res, 400, { error: 'walk closer to dig there' });
      p.lastDig = now; p.lastSeen = now;
      const hole = { x: Math.round(x), y: Math.round(y), by: p.name };
      state.holes.push(hole); if (state.holes.length > MAX_HOLES) state.holes.splice(0, state.holes.length - MAX_HOLES);
      state.totalDigs += 1;
      const rec = state.board.get(p.name) || { wins: 0, digs: 0 }; rec.digs += 1; state.board.set(p.name, rec);
      const dist = Math.hypot(x - state.chest.x, y - state.chest.y);
      const { heat, label } = heatFor(dist);
      broadcast('dig', { hole, online: state.players.size, totalDigs: state.totalDigs });
      if (dist <= WIN_RADIUS) {
        rec.wins += 1;
        state.winner = { name: p.name, at: now, round: state.round, digs: state.holes.length,
          seconds: Math.round((now - state.startedAt) / 1000), chest: state.chest, sponsor: SPONSOR };
        broadcast('win', { winner: state.winner, leaderboard: leaderboard() });
        setTimeout(startRound, 12000);
        return sendJson(res, 200, { win: true, heat: 100, label, winner: state.winner });
      }
      return sendJson(res, 200, { win: false, heat, label });
    }
    if (url.pathname === '/api/leave' && req.method === 'POST') {
      const body = await readBody(req);
      if (state.players.delete(body.id)) { broadcast('online', { online: state.players.size }); broadcast('gone', { id: body.id }); }
      return sendJson(res, 200, { ok: true });
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found');
  } catch (e) { try { sendJson(res, 500, { error: 'server error' }); } catch (_) {} }
});

// prune idle players so the online count stays honest
setInterval(() => {
  const now = Date.now(); let changed = false;
  for (const [id, p] of state.players) if (now - p.lastSeen > 90000) { state.players.delete(id); broadcast('gone', { id }); changed = true; }
  if (changed) broadcast('online', { online: state.players.size });
}, 30000).unref?.();

startRound();
if (require.main === module) server.listen(PORT, () => console.log(`Shovel Panic on :${PORT}`));
module.exports = { server, state, startRound, publicState };
