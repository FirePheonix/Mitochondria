// A stand-in for `mitod` so the Electron shell can be tested without Rust.
// Usage: MITO_DATA_DIR=<dir> [MOCK_PROTOCOL=1] node scripts/mock-mitod.mjs
import * as http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';

const dir = process.env.MITO_DATA_DIR;
if (!dir) { console.error('MITO_DATA_DIR is required'); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const token = crypto.randomBytes(32).toString('hex');
const protocol = Number(process.env.MOCK_PROTOCOL ?? 1);
const state = { mode: 'host', sharing: { paused: false, battery: true, memory_pct: 50 }, devices: [], autostart: false };

const send = (res, code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((r) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => r(s ? JSON.parse(s) : {})); });

const server = http.createServer(async (req, res) => {
  const host = (req.headers.host ?? '').split(':')[0];
  if (host !== '127.0.0.1' && host !== 'localhost') return send(res, 403, { error: 'bad host' });
  if (req.headers.authorization !== `Bearer ${token}`) return send(res, 401, { error: 'unauthorized' });
  const route = `${req.method} ${req.url}`;
  const body = req.method === 'POST' ? await readBody(req) : {};
  switch (route) {
    case 'GET /control/version': return send(res, 200, { version: '0.1.3', protocol });
    case 'GET /control/state': return send(res, 200, state);
    case 'POST /control/host': state.mode = 'host'; return send(res, 200, state);
    case 'POST /control/join': return send(res, 200, state);
    case 'POST /control/leave': state.mode = 'none'; return send(res, 200, state);
    case 'POST /control/sharing': Object.assign(state.sharing, body.sharing); return send(res, 200, state);
    case 'POST /control/api': return send(res, 200, { echo: body });
    case 'GET /control/service': return send(res, 200, { enabled: state.autostart });
    case 'POST /control/service': state.autostart = !!body.enabled; return send(res, 200, { enabled: state.autostart });
    default: return send(res, 404, { error: 'not found' });
  }
});

server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  const file = path.join(dir, 'control.json');
  fs.writeFileSync(file, JSON.stringify({ port, token, pid: process.pid, version: '0.1.3', protocol }));
  console.log(`mock mitod on 127.0.0.1:${port}`);
  const bye = () => { try { fs.rmSync(file); } catch {} process.exit(0); };
  process.on('SIGINT', bye); process.on('SIGTERM', bye);
});
