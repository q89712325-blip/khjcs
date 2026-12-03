// fakedb.mjs — 시험용 가짜 Firebase Realtime Database (REST + EventSource 스트림)
// node fakedb.mjs 9100 [지연ms]  — 실제 Firebase처럼 경로별 JSON 저장, put 이벤트 전송
import http from 'http';
const PORT = +process.argv[2] || 9100, LAG = +process.argv[3] || 0;
let root = null;
const subs = new Set();
let pushN = 0;
const parts = p => p.split('/').filter(Boolean);
function get(ps) { let v = root; for (const k of ps) { if (v == null || typeof v !== 'object') return null; v = v[k]; } return v === undefined ? null : v; }
function clean(v) { if (v && typeof v === 'object') { for (const k of Object.keys(v)) { v[k] = clean(v[k]); if (v[k] == null) delete v[k]; } return Object.keys(v).length ? v : null; } return v; }
function sv(v) { if (v && typeof v === 'object') { if (v['.sv'] === 'timestamp') return Date.now(); for (const k of Object.keys(v)) v[k] = sv(v[k]); } return v; }
function set(ps, v) {
  if (!ps.length) { root = clean(v); return; }
  if (root == null || typeof root !== 'object') root = {};
  let o = root;
  for (const k of ps.slice(0, -1)) { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
  o[ps[ps.length - 1]] = v; root = clean(root);
}
function notify(ps) {
  for (const s of subs) {
    const sp = s.ps;
    let path, data;
    if (ps.length >= sp.length && sp.every((k, i) => ps[i] === k)) { path = '/' + ps.slice(sp.length).join('/'); data = get(ps); }
    else if (sp.length > ps.length && ps.every((k, i) => sp[i] === k)) { path = '/'; data = get(sp); }
    else continue;
    const msg = `event: put\ndata: ${JSON.stringify({ path, data })}\n\n`;
    if (LAG) setTimeout(() => s.res.write(msg), LAG * (.5 + Math.random())); else s.res.write(msg);
  }
}
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,POST,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  const u = new URL(req.url, 'http://x');
  if (!u.pathname.endsWith('.json')) { res.writeHead(404); res.end(); return; }
  const ps = parts(decodeURIComponent(u.pathname.slice(0, -5)));
  let body = '';
  req.on('data', d => body += d);
  req.on('end', () => setTimeout(() => {
    if (req.method === 'GET' && (req.headers.accept || '').includes('text/event-stream')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      res.write(`event: put\ndata: ${JSON.stringify({ path: '/', data: get(ps) })}\n\n`);
      const s = { ps, res }; subs.add(s); req.on('close', () => subs.delete(s));
      return;
    }
    if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(get(ps))); return; }
    let target = ps;
    if (req.method === 'POST') target = [...ps, 'k' + String(Date.now()).padStart(15, '0') + String(pushN++).padStart(6, '0')];
    if (req.method === 'DELETE') set(target, null);
    else set(target, sv(JSON.parse(body)));
    notify(target);
    res.writeHead(204); res.end();
  }, LAG ? LAG * Math.random() : 0));
}).listen(PORT, () => console.log('fakedb on', PORT));
