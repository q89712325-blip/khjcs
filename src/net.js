// net.js — 두 폰 협동: Firebase Realtime Database에 외부 라이브러리 없이 연결 (REST + EventSource)
// 방장(0)이 게임을 실제로 돌리고 0.2초마다 화면 상태를 올린다. 친구(1)는 그 상태를 받아 그리고, 누른 버튼은 명령으로 보낸다.
// 저장 위치: /gate/rooms/<4자리>/  m(방 정보) · h(방장이 쓰는 화면 상태) · g(친구가 쓰는 j 입장, p 신호, c 명령)
(function (root) {
'use strict';
const DB = 'https://assd-35054-default-rtdb.asia-southeast1.firebasedatabase.app';
const BASE = DB + '/gate/rooms/';
const L = root.TDLogic;
const { ENEMY, TOWER } = L, TYPES = L.TYPES_ALL;   // 탑 번호: 10종 + 변기탑(태초)
const EK = Object.keys(ENEMY), PH = ['prep', 'countdown', 'wave', 'break', 'won', 'lost', 'cards'], ST = ['build', 'upgrade', 'ready'];
const KINDS = ['arrow', 'ball', 'bolt', 'blob', 'gust', 'poop'], SK = L.SKILLS, CK = L.CARDS;
// 아이템 짧게: f 무료 강화, a 각성 가속, c<칩 번호(종류·등급·옵션)> 칩
const invEnc = inv => (inv || []).map(it => it.k === 'chip' ? 'c' + it.v : it.k[0]).join(',');
const invDec = s => s ? s.split(',').map(x => x[0] === 'c' ? { k: 'chip', v: +x.slice(1) } : { k: x === 'f' ? 'free' : 'accel' }) : [];
const STALE = 3 * 3600 * 1000;   // 3시간 지난 방은 새 방으로 다시 씀
const r2 = v => Math.round(v * 100) / 100;

const url = p => BASE + p + '.json';
async function req(method, p, body) {
  const q = method === 'GET' ? '' : '?print=silent';
  const r = await fetch(url(p) + q, { method, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return method === 'GET' ? r.json() : null;
}
// 실시간 듣기: Firebase가 보내는 put/patch 를 (경로, 값)으로 넘겨줌. 끊기면 브라우저가 알아서 다시 붙음
function listen(p, fn, onState) {
  const es = new EventSource(url(p));
  const h = ev => { let d; try { d = JSON.parse(ev.data); } catch (e) { return; } if (d) fn(d.path, d.data, ev.type); };
  es.addEventListener('put', h); es.addEventListener('patch', h);
  es.onopen = () => onState && onState(true);
  es.onerror = () => onState && onState(false);
  return es;
}
const newId = () => Math.random().toString(36).slice(2, 10);
// 방장 화면 상태 올리기는 따로 일하는 일꾼(Web Worker)이 맡음: 0.2초마다 보내는 일 때문에 방장 화면이 멈칫하지 않게
function makePoster() {
  try {
    const src = "onmessage=e=>{fetch(e.data[0],{method:'PUT',body:e.data[1],cache:'no-store'}).then(r=>postMessage(r.ok?1:0),()=>postMessage(0))}";
    return new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  } catch (e) { return null; }
}

// ===== 방장 =====
async function host(cb) {
  let code = null;
  for (let i = 0; i < 12 && !code; i++) {
    const c = String(1000 + Math.floor(Math.random() * 9000));
    const m = await req('GET', c + '/m');
    if (!m || !(Date.now() - m.t < STALE)) code = c;
  }
  if (!code) throw new Error('빈 방 번호를 못 찾았어요');
  await req('PUT', code, { m: { t: { '.sv': 'timestamp' }, v: 1 } });
  const seen = new Set();
  let guestId = null, lastPing = 0, busy = false, pend = null, closed = false;
  const onCmd = (k, c) => { if (!k || seen.has(k) || !c) return; seen.add(k); cb.cmd && cb.cmd(c); };
  const es = listen(code + '/g', (path, data, type) => {
    if (path === '/') {
      if (!data) return;
      if (type === 'put' || data.j) { if (data.j && data.j.id) join(data.j); }
      if (data.p != null) lastPing = performance.now();
      if (data.c) for (const k of Object.keys(data.c)) onCmd(k, data.c[k]);
    } else if (path === '/j') { if (data && data.id) join(data); }
    else if (path === '/p') lastPing = performance.now();
    else if (path === '/c') { if (data) for (const k of Object.keys(data)) onCmd(k, data[k]); }
    else if (path.startsWith('/c/')) onCmd(path.slice(3), data);
  }, ok => cb.link && cb.link(ok));
  function join(j) { lastPing = performance.now(); if (j.id !== guestId) { guestId = j.id; cb.join && cb.join(); } }
  // 일꾼이 안 되는 브라우저면 예전처럼 화면 쪽에서 직접 보냄
  let wk = makePoster(), wkDone = null;
  const wkFin = () => { const f = wkDone; wkDone = null; if (f) f(); };
  if (wk) { wk.onmessage = wkFin; wk.onerror = () => { wk = null; wkFin(); }; }
  function put(s) {
    if (!wk) return req('PUT', code + '/h', s).catch(() => {});
    return new Promise(res => {
      const tm = setTimeout(() => { if (wkDone === fin) wkFin(); }, 8000);   // 답이 너무 늦으면 다음 것을 보냄
      const fin = () => { clearTimeout(tm); res(); };
      wkDone = fin;
      wk.postMessage([url(code + '/h') + '?print=silent', JSON.stringify(s)]);
    });
  }
  // 화면 상태 보내기: 앞 전송이 안 끝났으면 가장 최근 것만 남겨 두었다가 보냄
  function send(s) {
    if (closed) return;
    if (busy) { pend = s; return; }
    busy = true;
    put(s).finally(() => { busy = false; if (pend && !closed) { const n = pend; pend = null; send(n); } });
  }
  // 탑 정보는 바뀔 때만 /t 에 (순서가 뒤바뀌지 않게 하나씩 차례로)
  let tBusy = false, tPend = null;
  function sendT(t) {
    if (closed) return;
    if (tBusy) { tPend = t; return; }
    tBusy = true;
    req('PUT', code + '/t', t).catch(() => {}).finally(() => { tBusy = false; if (tPend && !closed) { const n = tPend; tPend = null; sendT(n); } });
  }
  return {
    role: 'host', me: 0, code, send, sendT,
    hasGuest: () => !!guestId,
    guestAlive: () => !!guestId && performance.now() - lastPing < 7000,
    close() { closed = true; es.close(); if (wk) wk.terminate(); wk = null; wkFin(); req('DELETE', code).catch(() => {}); },
  };
}

// ===== 친구 =====
async function join(code, cb) {
  const m = await req('GET', code + '/m');
  if (!m || !(Date.now() - m.t < STALE)) { const e = new Error('nope'); e.nope = true; throw e; }
  const id = newId();
  await req('PUT', code + '/g/j', { id, t: { '.sv': 'timestamp' } });
  let lastSnap = 0, n = 0, closed = false;
  const es = listen(code + '/h', (path, data) => {
    if (path === '/' && data) { lastSnap = performance.now(); cb.snap && cb.snap(data); }
    else if (path === '/' && !data && lastSnap) cb.gone && cb.gone();
  }, ok => cb.link && cb.link(ok));
  const est = listen(code + '/t', (path, data) => { if (path === '/' && data) cb.towers && cb.towers(data); });
  const ping = setInterval(() => { if (!closed) req('PUT', code + '/g/p', ++n).catch(() => {}); }, 2000);
  req('PUT', code + '/g/p', ++n).catch(() => {});
  return {
    role: 'guest', me: 1, code,
    send(c) { req('POST', code + '/g/c', c).catch(() => {}); },
    hostAlive: () => lastSnap > 0 && performance.now() - lastSnap < 4000,
    gotSnap: () => lastSnap > 0,
    close() { closed = true; clearInterval(ping); es.close(); est.close(); },
  };
}

// ===== 화면 상태 만들기 (방장) =====
// 효과용 사건: 탑 같은 큰 객체 대신 번호만, 좌표는 소수 둘째 자리까지
const KEEP = new Set(['kill', 'boom', 'pulse', 'chain', 'strike', 'quake', 'flame', 'mine', 'place', 'work', 'done', 'sold', 'leak', 'boss', 'wave', 'clear', 'bonus', 'firstReady', 'skill', 'shot', 'global', 'hit', 'won', 'lost', 'cards', 'card', 'item', 'rs', 'box', 'chip', 'awaken', 'myth', 'mys', 'prime', 'poo']);
function packEvent(e) {
  if (!KEEP.has(e.type)) return null;
  const o = {};
  for (const k in e) {
    const v = e[k];
    if (k === 't') o.tid = v.id;
    else if (k === 'e') continue;
    else if (k === 'pts') o.pts = v.map(p => [r2(p.x), r2(p.y)]);
    else o[k] = typeof v === 'number' ? r2(v) : v;
  }
  return o;
}
// 전송량 줄이기: 탑은 잘 안 바뀌는 정보(TS)를 바뀔 때만 따로 /t 에 올리고,
// 0.2초마다 보내는 /h 에는 움직인 탑의 조준 방향만(TA), 1초마다 처치 수·진행도(TD)만 넣는다.
const r1 = v => Math.round(v * 10) / 10;
function makeEnc() {
  let sig = '', tv = 0, lastA = [];
  return function encode(g, ex) {
    const T = g.towers;
    const rows = T.map(t => [t.id, TYPES.indexOf(t.type), t.c, t.r, t.lv, t.evo, t.et, ST.indexOf(t.state), t.btMax, t.tgt, t.owner, t.spent,
      t.pend ? (t.pend.lv || 0) : -1, t.pend && t.pend.evo != null ? t.pend.evo : -1, t.pend ? (t.pend.et || 0) : 0, t.chip ? L.chipPack(t.chip.c, t.chip.gr, t.chip.x) : -1, t.awk ? 1 : 0]);
    const ns = JSON.stringify(rows);
    let ts = null;
    if (ns !== sig) { sig = ns; tv++; lastA = []; ts = { gid: ex.gid, v: tv, T: rows.map((r, i) => r.concat(r1(T[i].bt))) }; }
    const key = ex.n % 5 === 0;   // 1초마다 전체 갱신
    const TA = [];
    T.forEach((t, i) => {
      const a = Math.round(t.ang * 20), c = Math.round(Math.max(0, t.cd) * 20);
      if (key || lastA[i * 2] !== a || lastA[i * 2 + 1] !== c) { TA.push(i, a, c); lastA[i * 2] = a; lastA[i * 2 + 1] = c; }
    });
    const E = [];
    for (const e of g.enemies) if (!e.dead) E.push(e.id, EK.indexOf(e.type), Math.round(e.dist * 10), Math.round(Math.max(0, e.hp) / e.max * 100),
      (e.slow > 0 ? 1 : 0) | (e.bt > 0 ? 2 : 0) | (e.iceT > 0 ? 4 : 0) | (e.stun > 0 ? 8 : 0) | (e.hitT > 0 ? 16 : 0), Math.min(e.pn, 9));
    const P = [];
    for (const p of g.projs) P.push(r1(p.x), r1(p.y), r1(p.tx), r1(p.ty), p.kind === 'ball' || p.kind === 'poop' ? r1(p.sx) : 0, p.kind === 'ball' || p.kind === 'poop' ? r1(p.sy) : 0, KINDS.indexOf(p.kind), p.evo, p.crit ? 1 : 0, p.chip == null ? -1 : p.chip);
    const h = {
      gid: ex.gid, n: ex.n, w: g.wave, ph: PH.indexOf(g.phase), tm: r1(g.timer), lv: g.lives, k: g.kills, q: g.remaining(), nx: g.nextBonus(),
      pz: ex.paused ? 1 : 0, sp: ex.speed, ga: ex.guestAlive ? 1 : 0, tv,
      p: g.pl.map(p => [Math.floor(p.gold), p.glob.atk, p.glob.spd, p.glob.gold, ...SK.map(k => r1(Math.max(0, p.sk[k].cd))), SK.reduce((a, k, i) => a | (p.sk[k].auto ? 1 << i : 0), 0), r1(Math.max(0, p.goldT)), p.kills, Math.round(p.mineGold),
        p.rs || 0, ...SK.map(k => p.sx ? p.sx[k] : 0), ...SK.map(k => p.sxw ? p.sxw[k] : 0), invEnc(p.inv)]),
      TA, E, P, V: ex.events,
    };
    if (g.phase === 'cards' && g.cards) h.C = [g.cards.hand.map(h => h.map(c => [CK.indexOf(c.k), c.r, c.v])), g.cards.pick];
    if (key) { const TD = []; for (const t of T) TD.push(t.kills, Math.round(t.earned), t.awk ? -1 : Math.floor(t.ap || 0), r1(t.bt)); h.TD = TD; }
    return { h, t: ts };
  };
}
// 친구: 탑 정보(TS)를 받아 탑 목록을 만듦. 같은 번호의 탑은 같은 객체를 계속 씀 (선택한 탑 창이 유지되게)
function applyT(g, ts) {
  const old = new Map(g.towers.map(t => [t.id, t])), list = [];
  g.occ.clear();
  for (const a of ts.T || []) {
    let t = old.get(a[0]);
    if (!t) t = { id: a[0], dmg: 0, _s: null, kills: 0, earned: 0, ap: 0, ang: -Math.PI / 2, cd: 0 };
    old.delete(a[0]);
    const st = ST[a[7]];
    t.type = TYPES[a[1]]; t.c = a[2]; t.r = a[3]; t.x = t.c + .5; t.y = t.r + .5; t.lv = a[4]; t.evo = a[5]; t.et = a[6];
    if (t.state !== st || t.btMax !== a[8]) t.bt = a[17] || 0;
    t.state = st; t.btMax = a[8]; t.tgt = a[9]; t.owner = a[10]; t.spent = a[11];
    t.pend = a[12] >= 0 || a[13] >= 0 || a[14] ? { lv: a[12] > 0 ? a[12] : undefined, evo: a[13] >= 0 ? a[13] : undefined, et: a[14] || undefined } : null;
    t._s = null; t.chip = a[15] >= 0 ? L.chipUnpack(a[15]) : null;
    t.awk = a[16] === 1; if (t.awk) t.ap = L.AWAKEN[t.type].goal;
    list.push(t); g.occ.set(t.r * g.map.COLS + t.c, t);
  }
  for (const t of old.values()) t.dead = true;
  g.towers = list; g._tv = ts.v;
}

// ===== 화면 상태 적용 (친구): 친구 쪽 게임은 규칙을 돌리지 않고 받은 상태를 그대로 보여 줌 =====
function apply(g, s, now) {
  g.wave = s.w; g.phase = PH[s.ph] || 'prep'; g.timer = s.tm; g.lives = s.lv; g.kills = s.k;
  g._q = s.q; g._nx = s.nx;
  (s.p || []).forEach((a, i) => {
    const p = g.pl[i]; if (!p) return;
    p.gold = a[0]; p.glob.atk = a[1]; p.glob.spd = a[2]; p.glob.gold = a[3];
    SK.forEach((k, j) => { p.sk[k].cd = a[4 + j]; p.sk[k].auto = !!(a[7] & (1 << j)); });
    p.goldT = a[8]; p.kills = a[9]; p.mineGold = a[10];
    if (p.sx) { p.rs = a[11] || 0; SK.forEach((k, j) => { p.sx[k] = a[12 + j] || 0; p.sxw[k] = a[15 + j] || 0; }); p.inv = invDec(a[18]); }
  });
  g.cards = s.C ? { hand: s.C[0].map(h => h.map(c => ({ k: CK[c[0]], r: c[1], v: c[2] }))), pick: s.C[1] } : null;
  // 탑: 받은 탑 정보와 같은 판(tv)일 때만 조준 방향·처치 수를 덮어씀
  if (s.tv === g._tv) {
    const T = g.towers, A = s.TA || [], D = s.TD;
    for (let i = 0; i < A.length; i += 3) { const t = T[A[i]]; if (t) { t.ang = A[i + 1] / 20; t.cd = A[i + 2] / 20; } }
    if (D) T.forEach((t, i) => { if (D[i * 4] == null) return; t.kills = D[i * 4]; t.earned = D[i * 4 + 1]; if (!t.awk) t.ap = Math.max(0, D[i * 4 + 2]); if (t.state !== 'ready') t.bt = D[i * 4 + 3]; });
  }
  // 적: 받은 위치를 목표로 두고, 사이 시간은 속도로 이어 그림
  const oe = new Map(g.enemies.map(e => [e.id, e])), el = [], E = s.E || [];
  for (let i = 0; i < E.length; i += 6) {
    const id = E[i], d = E[i + 2] / 10;
    let e = oe.get(id);
    const D = ENEMY[EK[E[i + 1]]];
    if (!e) { e = { id, type: EK[E[i + 1]], boss: !!D.boss, size: D.size, wob: (id * 2.399) % 6.28, dist: d, vd: D.spd * .8 * (g.mp ? L.CFG.mpSpd : 1), td: d, tt: now, max: 100, x: 0, y: 0, dx: 0, dy: 1, pd: 0, bd: 0 }; g.map.posAt(e.dist, e); }
    else { const dt = (now - e.tt) / 1000; if (dt > .05) { const v = (d - e.td) / dt; e.vd = Math.max(0, e.vd * .5 + v * .5); } e.td = d; e.tt = now; }
    e.hp = E[i + 3]; e.max = 100; const f = E[i + 4];
    e.slow = f & 1 ? .3 : 0; e.bt = f & 2 ? 1 : 0; e.iceT = f & 4 ? 1 : 0; e.stun = f & 8 ? 1 : 0; e.hitT = f & 16 ? .12 : 0; e.pn = E[i + 5];
    el.push(e);
  }
  g.enemies = el;
  const PP = s.P || [], pr = [];
  for (let i = 0; i < PP.length; i += 10) {
    const kind = KINDS[PP[i + 6]], ball = kind === 'ball' || kind === 'poop';
    pr.push({ x: PP[i], y: PP[i + 1], tx: PP[i + 2], ty: PP[i + 3], sx: ball ? PP[i + 4] : PP[i], sy: ball ? PP[i + 5] : PP[i + 1], kind, evo: PP[i + 7], crit: !!PP[i + 8], chip: PP[i + 9],
      spd: (TOWER[{ arrow: 'arrow', ball: 'cannon', bolt: 'magic', blob: 'poison', gust: 'wind', poop: 'toilet' }[kind]] || {}).pspd || 10 });
  }
  g.projs = pr;
  // 효과 사건
  const byId = new Map(g.towers.map(t => [t.id, t]));
  for (const e of s.V || []) {
    if (e.tid != null) { const t = byId.get(e.tid); if (!t) continue; e.t = t; }
    if (e.pts) e.pts = e.pts.map(p => ({ x: p[0], y: p[1] }));
    g.events.push(e);
  }
}
// 친구 화면: 스냅샷 사이를 부드럽게 (적 이동, 투사체, 공사 막대, 쿨타임)
function tick(g, dt, sp) {
  const d = dt * sp, now = performance.now();
  for (const e of g.enemies) {
    const ahead = e.td + e.vd * Math.min(.4, (now - e.tt) / 1000) * sp;
    e.dist += (ahead - e.dist) * Math.min(1, dt * 10);
    g.map.posAt(Math.max(0, e.dist), e);
    if (e.hitT > 0) e.hitT -= dt;
  }
  for (const p of g.projs) {
    const dx = p.tx - p.x, dy = p.ty - p.y, l = Math.hypot(dx, dy), mv = p.spd * d;
    if (l <= mv) { p.x = p.tx; p.y = p.ty; p.done = true; } else { p.x += dx / l * mv; p.y += dy / l * mv; }
  }
  if (g.projs.some(p => p.done)) g.projs = g.projs.filter(p => !p.done);
  for (const t of g.towers) { if (t.state !== 'ready' && t.bt < t.btMax) t.bt = Math.min(t.btMax, t.bt + d); if (t.cd > 0) t.cd = Math.max(0, t.cd - d); }
  if ((g.phase === 'break' || g.phase === 'countdown' || g.phase === 'cards') && g.timer > 0) g.timer = Math.max(0, g.timer - d);
  for (const p of g.pl) { for (const k of SK) if (p.sk[k].cd > 0) p.sk[k].cd = Math.max(0, p.sk[k].cd - d); if (p.goldT > 0) p.goldT -= d; }
}

root.TDNet = { host, join, makeEnc, packEvent, apply, applyT, tick };
})(window);
