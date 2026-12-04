// ui.js — Canvas 화면, 효과, 터치/마우스/키보드 조작, HUD와 하단 명령판
(function () {
'use strict';
const L = window.TDLogic;
const { STEP, TOWER, TYPES, EVO, GLOBAL, ENEMY, TARGETS, CFG, DIFF, DIFFS, SKILL, SKILLS } = L;
// 지금 판의 맵 (혼자 하기는 기본 맵, 협동은 큰 맵). big: 화면을 끌어서 움직이는 큰 맵
let { COLS, ROWS, PATH, DECOR, BUILDABLE } = L.MAP, big = false;
const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d'), stage = $('stage');
const infoEl = $('info'), cmdEl = $('cmd'), tipEl = $('tip'), popEl = $('pop');

let g, sel = null, buildType = null, ghost = null, hover = null;
let paused = false, speed = 1, acc = 0, last = 0;
// ===== 두 폰 협동 상태 =====
// net: 연결(없으면 혼자 하기), me: 0=방장 1=친구. 탑 테두리 색: 방장 파랑, 친구 주황
let net = null, me = 0, mpGid = 0, mpN = 0, outEv = [], snapT = 0, autoPaused = false, guestGone = false, overGid = -1, waitMsg = '';
const OWN_COL = ['#42a5f5', '#ffa726'], OWN_NAME = ['방장', '친구'];
const my = () => g.pl[me];
const isGuest = () => !!net && net.role === 'guest';
let ts = 32, ox = 0, oy = 0, dpr = 1, W = 0, H = 0, bg = null, mapBg = null, hudH = 0;
// 카메라: 화면 왼쪽 위에 보이는 칸 좌표 (혼자 하기는 항상 0)
let camX = 0, camY = 0;
let fx = [], texts = [], flashT = 0, shakeT = 0, poos = [];   // poos: 똥 웅덩이 그림 (사건으로 받아 시간만큼 보여 줌)
let sellArm = 0, infoTip = null, infoTipT = 0, toastMsg = null, toastT = 0;
let cmdSig = '', btns = [];
const X = x => ox + (x - camX) * ts, Y = y => oy + (y - camY) * ts;
const MAX_FX = 90, MAX_TXT = 45;
let diff = 'normal', aimSkill = null;

// ===== 기록 저장 (localStorage) =====
const REC_KEY = 'gateTD_rec_v1';
function loadRec() { try { return JSON.parse(localStorage.getItem(REC_KEY)) || {}; } catch (e) { return {}; } }
function saveRec(r) { try { localStorage.setItem(REC_KEY, JSON.stringify(r)); } catch (e) {} }
const rec = loadRec(); rec.clear = rec.clear || {}; rec.best = rec.best || {}; rec.endless = rec.endless || 0; rec.auto = rec.auto || {}; rec.mp = rec.mp || 0;
// 보통·어려움은 처음부터, 지옥·무한은 어려움을 깨면 열림
const unlocked = d => d === 'normal' || d === 'hard' || !!rec.clear.hard;

// ===== 효과음 (코드로 만든 소리만, 파일 없음) =====
// 같은 소리는 정해진 간격 안에 다시 안 나고, 한꺼번에 나는 소리 수도 제한한다.
const SND_KEY = 'gateTD_snd_v1';
let sndOn = true; try { sndOn = localStorage.getItem(SND_KEY) !== '0'; } catch (e) {}
let AC = null, OUT = null, NOISE = null, voices = 0;
const sLast = {}, MAX_VOICES = 10;
function audioUnlock() {
  try {
    if (!AC) {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      AC = new C(); OUT = AC.createGain(); OUT.gain.value = .5;
      const comp = AC.createDynamicsCompressor(); OUT.connect(comp); comp.connect(AC.destination);
      const n = (AC.sampleRate * .6) | 0; NOISE = AC.createBuffer(1, n, AC.sampleRate);
      const d = NOISE.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    if (AC.state === 'suspended') AC.resume();
  } catch (e) { AC = null; }
}
addEventListener('pointerdown', () => { if (sndOn) audioUnlock(); }, true);
addEventListener('keydown', () => { if (sndOn) audioUnlock(); }, true);
function env(gn, t, d, v) { gn.gain.setValueAtTime(.0001, t); gn.gain.exponentialRampToValueAtTime(v, t + .006); gn.gain.exponentialRampToValueAtTime(.0001, t + d); }
function tone(f1, f2, d, type, v, at) {
  const t = AC.currentTime + (at || 0), o = AC.createOscillator(), gn = AC.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(f1, t); if (f2 !== f1) o.frequency.exponentialRampToValueAtTime(f2, t + d);
  env(gn, t, d, v); o.connect(gn); gn.connect(OUT); o.start(t); o.stop(t + d + .03);
}
function noise(d, v, f1, f2, ft, at) {
  const t = AC.currentTime + (at || 0), s = AC.createBufferSource(), fl = AC.createBiquadFilter(), gn = AC.createGain();
  s.buffer = NOISE; fl.type = ft || 'lowpass'; fl.frequency.setValueAtTime(f1, t); if (f2 !== f1) fl.frequency.exponentialRampToValueAtTime(f2, t + d);
  env(gn, t, d, v); s.connect(fl); fl.connect(gn); gn.connect(OUT); s.start(t); s.stop(t + d + .03);
}
const notes = (fs, d, type, v, gap) => fs.forEach((f, i) => tone(f, f, i === fs.length - 1 ? d * 2.5 : d, type, v, i * gap));
// [같은 소리 최소 간격(초), 소리 길이(초), 만드는 법]
const SFX = {
  arrow:   [.07, .1,  () => { noise(.06, .1, 4000, 1800, 'highpass'); tone(900, 400, .05, 'triangle', .04); }],
  ball:    [.1,  .2,  () => { tone(160, 55, .18, 'sine', .35); noise(.12, .15, 900, 150); }],
  bolt:    [.1,  .15, () => { tone(500, 1400, .14, 'sawtooth', .04); tone(1000, 2200, .12, 'sine', .05); }],
  blob:    [.1,  .15, () => tone(380, 140, .12, 'sine', .18)],
  gust:    [.15, .3,  () => noise(.3, .22, 500, 1800, 'bandpass')],
  boom:    [.12, .4,  () => { noise(.4, .35, 1200, 90); tone(90, 40, .35, 'sine', .3); }],
  splat:   [.12, .2,  () => { noise(.15, .15, 700, 200); tone(260, 120, .12, 'sine', .12); }],
  zap:     [.09, .2,  () => { noise(.12, .2, 6000, 2500, 'highpass'); tone(1800, 200, .14, 'square', .045); }],
  quake:   [.25, .5,  () => { tone(62, 35, .45, 'sine', .45); noise(.35, .25, 300, 60); }],
  pulse:   [.25, .2,  () => { tone(1400, 900, .18, 'sine', .07); tone(2100, 1500, .14, 'sine', .04); }],
  flame:   [.2,  .2,  () => noise(.18, .12, 1500, 600, 'bandpass')],
  kill:    [.05, .1,  () => tone(520, 880, .07, 'square', .035)],
  bossdie: [.5,  1,   () => { noise(.6, .4, 1500, 60); notes([523, 659, 784], .1, 'triangle', .12, .1); }],
  coin:    [.08, .25, () => { tone(988, 988, .07, 'square', .045); tone(1319, 1319, .16, 'square', .045, .07); }],
  jackpot: [.3,  .7,  () => notes([784, 988, 1175, 1568], .09, 'square', .05, .07)],
  build:   [.08, .15, () => { noise(.08, .25, 700, 200); tone(180, 120, .1, 'square', .05); }],
  done:    [.1,  .25, () => { tone(660, 660, .08, 'triangle', .08); tone(990, 990, .14, 'triangle', .08, .08); }],
  wave:    [.5,  .7,  () => { tone(220, 220, .25, 'sawtooth', .07); tone(330, 330, .4, 'sawtooth', .07, .22); }],
  boss:    [1,   1.1, () => { tone(110, 55, .9, 'sawtooth', .1); tone(82, 41, 1, 'square', .06); noise(.8, .15, 400, 80); }],
  clear:   [.5,  .4,  () => { tone(587, 587, .1, 'triangle', .09); tone(880, 880, .25, 'triangle', .09, .1); }],
  leak:    [.2,  .35, () => tone(320, 110, .35, 'sawtooth', .1)],
  meteor:  [.3,  .7,  () => { noise(.7, .5, 2000, 60); tone(70, 30, .6, 'sine', .45); }],
  freeze:  [.3,  .6,  () => { tone(1800, 600, .6, 'sine', .07); noise(.5, .08, 6000, 3000, 'highpass'); }],
  pierce:  [.12, .15, () => noise(.12, .12, 5000, 2000, 'highpass')],
  rico:    [.1,  .15, () => tone(1600, 2400, .08, 'triangle', .05)],
  split:   [.12, .15, () => { tone(900, 500, .08, 'square', .03); noise(.07, .08, 3000, 1200, 'bandpass'); }],
  exec:    [.15, .35, () => { noise(.18, .2, 6000, 800, 'bandpass'); tone(300, 90, .25, 'sawtooth', .07); }],
  awaken:  [.4,  1,   () => { notes([523, 784, 1047, 1568], .08, 'triangle', .1, .08); tone(2093, 3136, .5, 'sine', .04, .3); noise(.5, .05, 8000, 5000, 'highpass', .25); }],
  myth:    [.5,  1.4, () => { notes([392, 523, 659, 784, 1047, 1319], .07, 'triangle', .1, .07); tone(1568, 3136, .7, 'sine', .05, .45); noise(.8, .08, 9000, 4000, 'highpass', .3); tone(98, 49, .9, 'sine', .25); }],
  poop:    [.12, .2,  () => { tone(760, 260, .2, 'triangle', .07); noise(.12, .06, 2500, 900, 'bandpass'); }],
  squish:  [.12, .3,  () => { tone(170, 55, .22, 'sawtooth', .1); tone(120, 70, .16, 'square', .04, .05); noise(.18, .22, 700, 140); }],
  flush:   [.8,  1.6, () => { noise(1.3, .3, 350, 2600, 'bandpass'); noise(1.1, .22, 2400, 280, 'bandpass', .35); tone(330, 140, .5, 'sine', .06, .9); tone(260, 120, .4, 'sine', .05, 1.1); }],
  buzz:    [.3,  .5,  () => { tone(190, 215, .45, 'sawtooth', .035); tone(245, 225, .4, 'sawtooth', .025, .05); }],
  mys:     [.2,  .4,  () => { tone(880, 1760, .18, 'triangle', .06); tone(1320, 2640, .22, 'sine', .04, .06); }],
  card:    [.3,  .5,  () => { noise(.12, .12, 3000, 1200, 'bandpass'); notes([660, 880, 1175], .07, 'triangle', .09, .07); }],
  win:     [2,   1.2, () => notes([523, 659, 784, 1047], .15, 'triangle', .14, .15)],
  lose:    [2,   1.4, () => notes([392, 330, 262, 196], .22, 'triangle', .14, .22)],
};
function sfx(k) {
  if (!sndOn || !AC || AC.state !== 'running') return;
  const S = SFX[k]; if (!S) return;
  const now = AC.currentTime;
  if (sLast[k] != null && now - sLast[k] < S[0]) return;
  if (voices >= MAX_VOICES) return;
  sLast[k] = now; voices++;
  try { S[2](); } catch (e) {}
  setTimeout(() => { voices--; }, S[1] * 1000 + 30);
}
function setSnd(on) {
  sndOn = on; try { localStorage.setItem(SND_KEY, on ? '1' : '0'); } catch (e) {}
  $('bSnd').textContent = on ? '🔊' : '🔇'; $('bSnd').classList.toggle('off', !on);
  if (on) { audioUnlock(); setTimeout(() => sfx('done'), 60); }
}
$('bSnd').textContent = sndOn ? '🔊' : '🔇'; $('bSnd').classList.toggle('off', !sndOn);
$('bSnd').addEventListener('click', () => setSnd(!sndOn));

// ---------- 시작 ----------
function newGame(d) {
  if (d) diff = d;
  me = 0;
  g = L.createGame(null, diff);
  for (const k of SKILLS) my().sk[k].auto = !!rec.auto[k];
  resetView();
  banner(`${DIFF[diff].icon} ${DIFF[diff].name} · 타워를 지어 보세요!`, '첫 타워가 완성되면 3초 뒤 1웨이브 시작', false, 3.5);
}
function resetView() {
  setMap();
  aimSkill = null;
  sel = null; buildType = null; ghost = null; fx = []; texts = []; poos = []; paused = false; speed = 1; acc = 0;
  $('bPause').classList.remove('on'); $('bSpeed').textContent = '1x'; $('bSpeed').classList.remove('on');
  $('over').classList.remove('show'); $('start').classList.remove('show');
  cmdSig = ''; popSig = ''; autoPaused = false; waitMsg = '';
  itemMode = null; rsMode = false; invSig = ''; cardSig = ''; invEl.innerHTML = ''; cardsEl.classList.remove('show');
  $('bPause').textContent = '⏸'; $('oBtn').disabled = false;
}

// 판이 바뀌면 그 판의 맵으로 (맵이 바뀌면 배경을 다시 그림)
function setMap() {
  const M = g.map || L.MAP;
  if (M.PATH !== PATH) { ({ COLS, ROWS, PATH, DECOR, BUILDABLE } = M); mapBg = null; mmBg = null; }
  big = M !== L.MAP;
  bg = null; layout();
  // 처음 보는 곳: 방장은 왼쪽(입구), 친구는 오른쪽(성문)
  camX = big && me === 1 ? 1e9 : -1e9; camY = -1e9; clampCam();
}
const viewW = () => (W - ox) / ts, viewH = () => (H - oy) / ts;
function clampCam() {
  if (!big) { camX = 0; camY = 0; return; }
  const vw = viewW(), vh = viewH(), mx = .6, myT = 1.6, myB = .8;
  camX = COLS + 2 * mx <= vw ? (COLS - vw) / 2 : Math.max(-mx, Math.min(COLS + mx - vw, camX));
  camY = ROWS + myT + myB <= vh ? (ROWS - vh) / 2 : Math.max(-myT, Math.min(ROWS + myB - vh, camY));
  popPos = '';
}
// 지금 화면 한가운데 칸 좌표 (가운데 글자 띄울 때)
const midX = () => (W / 2 - ox) / ts + camX, midY = () => ((H + hudH) / 2 - oy) / ts + camY;
// 화면에 보이는지 (큰 맵에서 안 보이는 것은 그리지 않음)
const onView = (x, y, m) => !big || (x > camX - m && x < camX + viewW() + m && y > camY - m && y < camY + viewH() + m);

// ---------- 화면 크기 ----------
// 상단 바(hud)는 맵 위에 겹쳐 뜬다. 맵은 상단 바 바로 아래부터 그린다(칸을 가리지 않게).
// 화질: 선명하게(3배) / 가볍게(2배). 폰이 버벅이면 시작 화면에서 가볍게로 바꿈 (설정 기억)
const Q_KEY = 'gateTD_q_v1';
let hiQ = true; try { hiQ = localStorage.getItem(Q_KEY) !== '0'; } catch (e) {}
const wantDpr = () => Math.min(window.devicePixelRatio || 1, hiQ ? 3 : 2);
function setQ(on) {
  hiQ = on; try { localStorage.setItem(Q_KEY, on ? '1' : '0'); } catch (e) {}
  qLabel(); bg = null; layout();
}
function qLabel() { const b = $('bQ'); if (b) { b.innerHTML = hiQ ? '🖼️ 화질: <b>선명하게</b> (3배) · 누르면 가볍게' : '🖼️ 화질: <b>가볍게</b> (2배) · 누르면 선명하게'; b.classList.toggle('lo', !hiQ); } }
function layout() {
  document.body.classList.toggle('land', innerWidth > innerHeight && innerWidth >= 700);
  const r = stage.getBoundingClientRect(), hh = $('hud').offsetHeight;
  if (bg && r.width === W && r.height === H && hh === hudH && dpr === wantDpr()) return;
  W = r.width; H = r.height; hudH = hh;
  dpr = wantDpr();
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  // 칸 크기는 기본 맵(12×16)이 화면에 꼭 맞는 크기. 큰 맵도 같은 크기로 그리고 끌어서 봄
  ts = Math.max(8, Math.min(W / L.COLS, (H - hudH) / (L.ROWS + 0.3)));
  if (big) { ox = 0; oy = hudH; }
  else { ox = (W - COLS * ts) / 2; oy = hudH + (H - hudH - ROWS * ts) / 2; }
  sprites = {}; mapBg = null; mmBg = null;
  clampCam();
  drawBg();
  placeSkills();
  popSig = '';
}
// 스킬 3개: 맵 오른쪽 위 구석 (0~1줄 오른쪽은 길도 없고 탑도 못 짓는 빈 풀밭)
function placeSkills() {
  const sz = Math.round(Math.min(56, Math.max(38, ts * 1.22))), gap = 4;
  // 큰 맵은 화면이 움직이므로 화면 오른쪽 위에 고정
  // (큰 맵은 스킬 위에 '스킬 초기화' 버튼 자리를 비워 둠)
  const x0 = big ? W - 3 * sz - 2 * gap - 6 : ox + COLS * ts - 3 * sz - 2 * gap - 3, y0 = big ? hudH + 36 : oy + 3;
  skEl.style.left = Math.round(x0) + 'px';
  skEl.style.top = Math.round(y0) + 'px';
  skEl.style.setProperty('--sk', sz + 'px');
  skRect = { x: x0, y: y0 - (big ? 32 : 0), w: 3 * sz + 2 * gap, h: sz + (big ? 32 : 0) };
  invEl.style.right = '6px'; invEl.style.top = Math.round(y0 + sz + 8) + 'px';
}
let skRect = null;

// 작은 결정적 난수 (배경 무늬 고정용)
function hash(a, b) { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

// 배경은 두 장: 화면 크기 숲(bg) + 맵 그림(mapBg, 맵 둘레 여유 포함). 큰 맵은 mapBg를 카메라만큼 옮겨 그림
const MX = 1, MY = 1.5;
let mmBg = null;
function drawBg() {
  bg = document.createElement('canvas'); bg.width = cv.width; bg.height = cv.height;
  const b = bg.getContext('2d'); b.setTransform(dpr, 0, 0, dpr, 0, 0);
  // 바깥 숲
  b.fillStyle = '#1e3a1a'; b.fillRect(0, 0, W, H);
  for (let i = 0; i < 160; i++) {
    const x = hash(i, 1) * W, y = hash(i, 2) * H;
    b.fillStyle = hash(i, 3) < .5 ? '#234520' : '#1a3317';
    b.beginPath(); b.arc(x, y, ts * (.3 + hash(i, 4) * .5), 0, 7); b.fill();
  }
}
function drawMapBg() {
  mapBg = document.createElement('canvas');
  mapBg.width = Math.ceil((COLS + MX * 2) * ts * dpr); mapBg.height = Math.ceil((ROWS + MY * 2) * ts * dpr);
  const b = mapBg.getContext('2d'); b.setTransform(dpr, 0, 0, dpr, 0, 0);
  const X = x => (x + MX) * ts, Y = y => (y + MY) * ts;
  // 맵 테두리
  b.fillStyle = '#0d1a0b'; b.fillRect(X(0) - 4, Y(0) - 4, COLS * ts + 8, ROWS * ts + 8);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const k = r * COLS + c, x = X(c), y = Y(r);
    if (PATH.cells.has(k)) continue;
    const can = BUILDABLE.has(k);
    b.fillStyle = can ? ((r + c) % 2 ? '#5f9e3f' : '#67a845') : ((r + c) % 2 ? '#3e6e2c' : '#437531');
    b.fillRect(x, y, ts + .5, ts + .5);
    // 풀 무늬
    b.fillStyle = can ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.12)';
    for (let i = 0; i < 3; i++) { b.fillRect(x + hash(k, i) * ts * .8, y + hash(k, i + 9) * ts * .8, ts * .08, ts * .16); }
    if (can) { b.strokeStyle = 'rgba(255,255,220,.13)'; b.lineWidth = 1; b.strokeRect(x + 1.5, y + 1.5, ts - 3, ts - 3); }
  }
  // 길 (넓은 흙길)
  const pw = ts * .86;
  b.lineCap = 'square'; b.lineJoin = 'miter';
  const pathLine = (w, col) => {
    b.strokeStyle = col; b.lineWidth = w; b.beginPath();
    PATH.pts.forEach((p, i) => i ? b.lineTo(X(p.x), Y(p.y)) : b.moveTo(X(p.x), Y(p.y))); b.stroke();
  };
  b.save(); b.beginPath(); b.rect(X(0), Y(-1.5), COLS * ts, (ROWS + 3) * ts); b.clip();
  pathLine(pw + ts * .14, '#6d4c2a'); pathLine(pw, '#c9a46a');
  b.restore();
  for (const k of PATH.cells) {
    const c = k % COLS, r = (k / COLS) | 0;
    b.fillStyle = 'rgba(120,85,45,.35)';
    for (let i = 0; i < 4; i++) { b.beginPath(); b.arc(X(c) + hash(k, i + 20) * ts, Y(r) + hash(k, i + 30) * ts, ts * .04 + hash(k, i) * ts * .04, 0, 7); b.fill(); }
  }
  // 장식
  for (const [c, r, kind] of DECOR) {
    const x = X(c + .5), y = Y(r + .5);
    if (kind === 'tree') {
      b.fillStyle = '#5d4037'; b.fillRect(x - ts * .06, y, ts * .12, ts * .35);
      b.fillStyle = '#1b5e20'; b.beginPath(); b.arc(x, y - ts * .05, ts * .36, 0, 7); b.fill();
      b.fillStyle = '#2e7d32'; b.beginPath(); b.arc(x - ts * .1, y - ts * .14, ts * .22, 0, 7); b.fill();
    } else {
      b.fillStyle = '#616161'; b.beginPath(); b.ellipse(x, y + ts * .08, ts * .38, ts * .26, 0, 0, 7); b.fill();
      b.fillStyle = '#8d8d8d'; b.beginPath(); b.ellipse(x - ts * .06, y, ts * .26, ts * .17, 0, 0, 7); b.fill();
    }
  }
  // 입구(차원문)와 성문 (성문이 맵 위쪽이면 뒤집어서 그림)
  const sp = PATH.pts[0], gp = PATH.pts[PATH.pts.length - 1];
  const sx = X(sp.x), sy = Y(0) + ts * .02;
  const grd = b.createRadialGradient(sx, sy, 2, sx, sy, ts * .6);
  grd.addColorStop(0, '#e1bee7'); grd.addColorStop(.5, '#7b1fa2'); grd.addColorStop(1, 'rgba(40,0,60,0)');
  b.fillStyle = grd; b.beginPath(); b.ellipse(sx, sy, ts * .55, ts * .32, 0, 0, 7); b.fill();
  const up = gp.y < 0, gx = X(gp.x), gy = up ? Y(0) + ts * .08 : Y(ROWS) - ts * .08;
  b.save(); b.translate(gx, gy); if (up) b.scale(1, -1);
  b.fillStyle = '#757575'; b.fillRect(-ts * .75, -ts * .45, ts * 1.5, ts * .75);
  b.fillStyle = '#9e9e9e'; for (let i = 0; i < 4; i++) b.fillRect(-ts * .75 + i * ts * .42, -ts * .62, ts * .24, ts * .2);
  b.fillStyle = '#4e342e'; b.beginPath(); b.moveTo(-ts * .3, ts * .3); b.lineTo(-ts * .3, -ts * .1); b.arc(0, -ts * .1, ts * .3, Math.PI, 0); b.lineTo(ts * .3, ts * .3); b.fill();
  b.restore();
}
// 미니맵 바탕 (길·지을 칸) — 큰 맵에서만
function mmRect() {
  const w = Math.round(Math.min(W * .3, 124, (H - hudH) * .26 * COLS / ROWS)), h = Math.round(w * ROWS / COLS);
  return { x: 6, y: H - h - 6, w, h, s: w / COLS };
}
function drawMmBg() {
  const R = mmRect();
  mmBg = document.createElement('canvas'); mmBg.width = Math.ceil(R.w * dpr); mmBg.height = Math.ceil(R.h * dpr);
  const b = mmBg.getContext('2d'); b.setTransform(dpr, 0, 0, dpr, 0, 0);
  b.fillStyle = 'rgba(20,40,16,.88)'; b.fillRect(0, 0, R.w, R.h);
  b.fillStyle = 'rgba(120,180,80,.35)';
  for (const k of BUILDABLE) b.fillRect((k % COLS) * R.s, ((k / COLS) | 0) * R.s, R.s, R.s);
  b.strokeStyle = '#c9a46a'; b.lineWidth = Math.max(2, R.s * .8); b.lineJoin = 'miter'; b.beginPath();
  PATH.pts.forEach((p, i) => { const x = Math.max(0, Math.min(R.w, p.x * R.s)), y = Math.max(0, Math.min(R.h, p.y * R.s)); i ? b.lineTo(x, y) : b.moveTo(x, y); }); b.stroke();
}
// 미니맵: 몹(빨강), 탑(주인 색), 내 화면(흰 네모). 누르거나 끌면 그곳으로 이동
function drawMinimap() {
  if (!big) return;
  const R = mmRect();
  if (!mmBg) drawMmBg();
  ctx.drawImage(mmBg, R.x, R.y, R.w, R.h);
  for (const t of g.towers) { ctx.fillStyle = OWN_COL[t.owner] || '#fff'; ctx.fillRect(R.x + t.c * R.s, R.y + t.r * R.s, R.s, R.s); }
  ctx.fillStyle = '#ff5252';
  for (const e of g.enemies) { if (e.y < 0) continue; const r = e.boss ? 2.6 : 1.3; ctx.fillRect(R.x + e.x * R.s - r, R.y + e.y * R.s - r, r * 2, r * 2); }
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
  const vx = Math.max(0, camX), vy = Math.max(0, camY), vx2 = Math.min(COLS, camX + viewW()), vy2 = Math.min(ROWS, camY + viewH());
  ctx.strokeRect(R.x + vx * R.s, R.y + vy * R.s, (vx2 - vx) * R.s, (vy2 - vy) * R.s);
  ctx.strokeStyle = 'rgba(201,160,64,.9)'; ctx.lineWidth = 1.5; ctx.strokeRect(R.x - .5, R.y - .5, R.w + 1, R.h + 1);
}
const inMm = (x, y) => { if (!big) return false; const R = mmRect(); return x >= R.x - 4 && x <= R.x + R.w + 4 && y >= R.y - 4 && y <= R.y + R.h + 4; };
function mmGo(x, y) { const R = mmRect(); camX = (x - R.x) / R.s - viewW() / 2; camY = (y - R.y) / R.s - viewH() / 2; clampCam(); }

// ---------- 이모지 그림 캐시 ----------
let sprites = {};
function sprite(ch, size) {
  const key = ch + '|' + Math.round(size);
  let s = sprites[key]; if (s) return s;
  s = document.createElement('canvas'); const px = Math.ceil(size * dpr * 1.3); s.width = s.height = px;
  const c = s.getContext('2d'); c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = `${Math.round(size * dpr)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  c.fillText(ch, px / 2, px / 2 + size * dpr * .06);
  sprites[key] = s; return s;
}
function drawSprite(ch, x, y, size, alpha) {
  const s = sprite(ch, size), w = size * 1.3;
  if (alpha != null) ctx.globalAlpha = alpha;
  ctx.drawImage(s, x - w / 2, y - w / 2, w, w);
  ctx.globalAlpha = 1;
}

// ---------- 코드로 그린 그림 (미리 그려 저장해 두고 다시 씀) ----------
// 탑 10종, 몬스터 6종 모두 코드로 그림 (이모지는 버튼·아이콘에만 씀)
function rrc(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function cached(key, w, h, draw, fin) {
  let s = sprites[key]; if (s) return s;
  s = document.createElement('canvas'); s.width = Math.ceil(w * dpr); s.height = Math.ceil(h * dpr);
  const c = s.getContext('2d', fin ? { willReadFrequently: true } : undefined); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.lineJoin = 'round'; c.lineCap = 'round';
  c.save(); draw(c, w, h); c.restore();
  if (fin) finish(c, fin);
  sprites[key] = s; return s;
}
// 그림 마무리 (미리 그릴 때 한 번만): 
// sh = 색조 이동 명암 — 빛 받는 왼쪽 위는 따뜻한 노랑, 그늘진 오른쪽 아래는 푸른 보라로 물들여 입체감
// ol = 색 외곽선 — 그림 둘레를 그 그림에 맞는 진한 색으로 한 겹 감쌈 (반투명 그림자는 빼고)
function finish(c, o) {
  const cv0 = c.canvas, W0 = cv0.width, H0 = cv0.height;
  if (o.sh) {
    const [x0, y0, x1, y1] = o.sh;
    c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'source-atop';
    const gr = c.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(255,238,170,.30)'); gr.addColorStop(.4, 'rgba(255,238,170,0)');
    gr.addColorStop(.6, 'rgba(60,34,140,0)'); gr.addColorStop(1, 'rgba(48,22,120,.24)');
    c.fillStyle = gr; c.fillRect(0, 0, W0, H0); c.restore();
  }
  if (o.ol) {
    const m = document.createElement('canvas'); m.width = W0; m.height = H0;
    const mk = m.getContext('2d'), id = c.getImageData(0, 0, W0, H0), d = id.data, md = mk.createImageData(W0, H0), q = md.data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 150) q[i] = 255;
    mk.putImageData(md, 0, 0);
    const t = document.createElement('canvas'); t.width = W0; t.height = H0;
    const tk = t.getContext('2d'), r = Math.max(1, (o.lw || 1) * dpr);
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; tk.drawImage(m, Math.cos(a) * r, Math.sin(a) * r); }
    tk.globalCompositeOperation = 'source-in'; tk.fillStyle = o.ol; tk.fillRect(0, 0, W0, H0);
    tk.globalCompositeOperation = 'source-over'; tk.drawImage(cv0, 0, 0);
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W0, H0); c.drawImage(t, 0, 0); c.restore();
  }
}

// 고블린: 큰 귀, 노란 눈, 송곳니, 몽둥이. 정면(아래로 걸을 때)·옆모습, 걸음 4장면
function goblinArt(c, u, side, f) {
  const ol = '#1a2a0c', skin = '#7cb342', skinD = '#4f7d24', skinL = '#a5d66b', cloth = '#8d6e63', clothD = '#5d4037';
  const lw = Math.max(1, u * .14), step = [0, 1, 0, -1][f];
  c.lineWidth = lw; c.strokeStyle = ol;
  const fs = col => { c.fillStyle = col; c.fill(); c.stroke(); };
  const ear = (sx, back) => {
    // back: 옆모습일 때 머리 뒤쪽 위로 솟은 귀
    const P = back ? [[-.1, -.8], [-.9, -1.02], [-.4, -.42]] : [[sx * .42, -.62], [sx * 1.2, -.72], [sx * .5, -.22]];
    const Q = back ? [[-.2, -.74], [-.75, -.92], [-.4, -.52]] : [[sx * .5, -.52], [sx * .98, -.65], [sx * .53, -.32]];
    c.beginPath(); c.moveTo(P[0][0] * u, P[0][1] * u); c.lineTo(P[1][0] * u, P[1][1] * u); c.lineTo(P[2][0] * u, P[2][1] * u); c.closePath(); fs(skin);
    c.fillStyle = '#e57373'; c.beginPath(); c.moveTo(Q[0][0] * u, Q[0][1] * u); c.lineTo(Q[1][0] * u, Q[1][1] * u); c.lineTo(Q[2][0] * u, Q[2][1] * u); c.closePath(); c.fill();
  };
  const club = (hx, hy, a) => {
    const ex = hx + Math.cos(a) * u * .75, ey = hy + Math.sin(a) * u * .75;
    c.strokeStyle = ol; c.lineWidth = u * .26 + lw; c.beginPath(); c.moveTo(hx, hy); c.lineTo(ex, ey); c.stroke();
    c.strokeStyle = '#a1785a'; c.lineWidth = u * .26; c.beginPath(); c.moveTo(hx, hy); c.lineTo(ex, ey); c.stroke();
    c.lineWidth = lw; c.strokeStyle = ol; c.beginPath(); c.arc(ex, ey, u * .2, 0, 7); fs('#8d6e63');
  };
  if (!side) {
    // 다리
    for (const sx of [-1, 1]) { const lift = step * sx * u * .13; rrc(c, sx * .27 * u - .13 * u, .5 * u - lift, .26 * u, .42 * u, .08 * u); fs(skinD); }
    // 몸통(옷)
    rrc(c, -.48 * u, .02 * u, .96 * u, .66 * u, .24 * u); fs(cloth);
    c.fillStyle = clothD; c.fillRect(-.46 * u, .36 * u, .92 * u, .1 * u);
    // 팔과 몽둥이
    club(.6 * u, .3 * u, -1.25 - step * .12);
    c.beginPath(); c.arc(-.58 * u, .32 * u + step * u * .04, .17 * u, 0, 7); fs(skin);
    c.beginPath(); c.arc(.6 * u, .3 * u, .17 * u, 0, 7); fs(skin);
    // 귀와 머리
    ear(-1); ear(1);
    c.beginPath(); c.arc(0, -.38 * u, .58 * u, 0, 7); fs(skin);
    c.fillStyle = skinL; c.globalAlpha = .55; c.beginPath(); c.arc(-.2 * u, -.62 * u, .2 * u, 0, 7); c.fill(); c.globalAlpha = 1;
    // 눈 (노랑) + 눈썹
    c.lineWidth = lw * .7;
    for (const sx of [-1, 1]) { c.beginPath(); c.ellipse(sx * .22 * u, -.42 * u, .15 * u, .13 * u, 0, 0, 7); fs('#ffee58'); c.fillStyle = '#111'; c.beginPath(); c.arc(sx * .22 * u, -.4 * u, .07 * u, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(sx * .22 * u - .03 * u, -.43 * u, .028 * u, 0, 7); c.fill(); }
    c.lineWidth = lw * 1.1; c.beginPath(); c.moveTo(-.4 * u, -.64 * u); c.lineTo(-.1 * u, -.54 * u); c.moveTo(.4 * u, -.64 * u); c.lineTo(.1 * u, -.54 * u); c.stroke();
    // 코, 입, 송곳니
    c.fillStyle = skinD; c.beginPath(); c.arc(0, -.29 * u, .07 * u, 0, 7); c.fill();
    c.lineWidth = lw * .7; rrc(c, -.22 * u, -.2 * u, .44 * u, .11 * u, .05 * u); fs('#3e1f12');
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(-.16 * u, -.2 * u); c.lineTo(-.11 * u, -.12 * u); c.lineTo(-.06 * u, -.2 * u); c.moveTo(.06 * u, -.2 * u); c.lineTo(.11 * u, -.12 * u); c.lineTo(.16 * u, -.2 * u); c.fill();
  } else {
    // 옆모습 (오른쪽을 봄): 뒷다리 → 몸 → 앞다리
    rrc(c, -.13 * u - step * .18 * u, .52 * u, .26 * u, .42 * u, .08 * u); fs('#3f661c');
    rrc(c, -.42 * u, .02 * u, .8 * u, .66 * u, .24 * u); fs(cloth);
    c.fillStyle = clothD; c.fillRect(-.4 * u, .36 * u, .76 * u, .1 * u);
    rrc(c, -.13 * u + step * .18 * u, .52 * u, .26 * u, .42 * u, .08 * u); fs(skinD);
    // 뒤쪽 귀, 머리
    ear(-1, true);
    c.beginPath(); c.arc(.08 * u, -.38 * u, .56 * u, 0, 7); fs(skin);
    c.fillStyle = skinL; c.globalAlpha = .55; c.beginPath(); c.arc(-.08 * u, -.62 * u, .2 * u, 0, 7); c.fill(); c.globalAlpha = 1;
    // 뾰족 코
    c.beginPath(); c.moveTo(.56 * u, -.5 * u); c.lineTo(1.02 * u, -.32 * u); c.lineTo(.56 * u, -.2 * u); c.closePath(); fs(skin);
    // 눈, 눈썹, 입
    c.lineWidth = lw * .7; c.beginPath(); c.ellipse(.34 * u, -.45 * u, .13 * u, .12 * u, 0, 0, 7); fs('#ffee58');
    c.fillStyle = '#111'; c.beginPath(); c.arc(.39 * u, -.44 * u, .065 * u, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(.36 * u, -.47 * u, .026 * u, 0, 7); c.fill();
    c.lineWidth = lw * 1.1; c.beginPath(); c.moveTo(.16 * u, -.64 * u); c.lineTo(.48 * u, -.56 * u); c.stroke();
    c.lineWidth = lw * .8; c.beginPath(); c.moveTo(.28 * u, -.16 * u); c.lineTo(.6 * u, -.18 * u); c.stroke();
    c.fillStyle = '#fff'; c.beginPath(); c.moveTo(.46 * u, -.18 * u); c.lineTo(.5 * u, -.08 * u); c.lineTo(.55 * u, -.18 * u); c.fill();
    // 팔과 몽둥이 (걸을 때 흔들림)
    c.lineWidth = lw; club(.32 * u, .3 * u, -1.0 + step * .25);
    c.beginPath(); c.arc(.3 * u, .3 * u, .17 * u, 0, 7); fs(skin);
  }
}
// 늑대: 옆모습은 네 발로 달리고, 정면은 얼굴과 앞다리
function wolfArt(c, u, side, f) {
  const U = v => v * u, fur = '#8d7b6a', furD = '#5d4e42', belly = '#cdbda9', ol = '#2e1c10';
  const lw = Math.max(1, u * .13), st = [0, 1, 0, -1][f];
  c.lineWidth = lw; c.strokeStyle = ol;
  const fs = col => { c.fillStyle = col; c.fill(); c.stroke(); };
  if (side) {
    c.beginPath(); c.moveTo(U(-.6), U(-.12)); c.quadraticCurveTo(U(-1.05), U(-.2), U(-1.22), U(-.5 + st * .06)); c.quadraticCurveTo(U(-.95), U(-.02), U(-.55), U(.1)); c.closePath(); fs(fur);
    const leg = (lx, ph, col) => { const o = ph * .16; rrc(c, U(lx + o - .08), U(.15), U(.16), U(.45 - Math.abs(o) * .3), U(.06)); fs(col); };
    leg(-.42, -st, furD); leg(.42, st, furD);
    c.beginPath(); c.ellipse(0, 0, U(.72), U(.34), 0, 0, 7); fs(fur);
    c.fillStyle = belly; c.beginPath(); c.ellipse(U(.05), U(.14), U(.5), U(.15), 0, 0, 7); c.fill();
    leg(-.28, st, fur); leg(.55, -st, fur);
    c.beginPath(); c.moveTo(U(.5), U(-.58)); c.lineTo(U(.58), U(-.92)); c.lineTo(U(.76), U(-.58)); c.closePath(); fs(furD);
    c.beginPath(); c.arc(U(.66), U(-.32), U(.3), 0, 7); fs(fur);
    c.beginPath(); c.moveTo(U(.82), U(-.44)); c.lineTo(U(1.22), U(-.25)); c.lineTo(U(.86), U(-.1)); c.closePath(); fs(fur);
    c.fillStyle = belly; c.beginPath(); c.moveTo(U(.88), U(-.2)); c.lineTo(U(1.15), U(-.21)); c.lineTo(U(.9), U(-.12)); c.closePath(); c.fill();
    c.fillStyle = '#111'; c.beginPath(); c.arc(U(1.19), U(-.26), U(.065), 0, 7); c.fill();
    c.lineWidth = lw * .7; c.beginPath(); c.ellipse(U(.74), U(-.38), U(.09), U(.07), 0, 0, 7); fs('#ffd54f');
    c.fillStyle = '#111'; c.beginPath(); c.arc(U(.77), U(-.38), U(.04), 0, 7); c.fill();
  } else {
    c.beginPath(); c.ellipse(0, U(.1), U(.46), U(.42), 0, 0, 7); fs(fur);
    for (const sx of [-1, 1]) { rrc(c, U(sx * .2 - .08), U(.3 - st * sx * .1), U(.16), U(.38), U(.06)); fs(fur); }
    for (const sx of [-1, 1]) { c.beginPath(); c.moveTo(U(sx * .14), U(-.55)); c.lineTo(U(sx * .38), U(-.95)); c.lineTo(U(sx * .4), U(-.42)); c.closePath(); fs(furD); }
    c.beginPath(); c.arc(0, U(-.3), U(.38), 0, 7); fs(fur);
    c.fillStyle = belly; c.beginPath(); c.ellipse(0, U(-.1), U(.2), U(.16), 0, 0, 7); c.fill();
    c.fillStyle = '#111'; c.beginPath(); c.ellipse(0, U(-.17), U(.07), U(.05), 0, 0, 7); c.fill();
    c.lineWidth = lw * .7;
    for (const sx of [-1, 1]) { c.beginPath(); c.ellipse(U(sx * .16), U(-.36), U(.08), U(.07), 0, 0, 7); fs('#ffd54f'); c.fillStyle = '#111'; c.beginPath(); c.arc(U(sx * .16), U(-.35), U(.035), 0, 7); c.fill(); }
    c.lineWidth = lw; c.beginPath(); c.moveTo(U(-.28), U(-.5)); c.lineTo(U(-.06), U(-.43)); c.moveTo(U(.28), U(-.5)); c.lineTo(U(.06), U(-.43)); c.stroke();
  }
}

// 쥐: 분홍 귀·꼬리, 작아도 알아보게 단순하게
function ratArt(c, u, side, f) {
  const U = v => v * u, fur = '#9e9e9e', furL = '#c4c4c4', pink = '#f48fb1', ol = '#2a2238';
  const lw = Math.max(1, u * .14), st = [0, 1, 0, -1][f];
  c.lineWidth = lw; c.strokeStyle = ol;
  const fs = col => { c.fillStyle = col; c.fill(); c.stroke(); };
  const tail = (x1, y1, cx, cy, x2, y2) => {
    c.lineCap = 'round'; c.strokeStyle = ol; c.lineWidth = U(.1) + lw; c.beginPath(); c.moveTo(U(x1), U(y1)); c.quadraticCurveTo(U(cx), U(cy), U(x2), U(y2)); c.stroke();
    c.strokeStyle = pink; c.lineWidth = U(.1); c.stroke(); c.strokeStyle = ol; c.lineWidth = lw;
  };
  if (side) {
    tail(-.5, .15, -.9, .38 + st * .15, -1.25, -st * .1);
    for (const [fx, ph] of [[-.3, st], [.3, -st]]) { c.beginPath(); c.ellipse(U(fx + ph * .08), U(.42), U(.13), U(.08), 0, 0, 7); fs(pink); }
    c.beginPath(); c.ellipse(U(-.05), U(.08), U(.58), U(.36), 0, 0, 7); fs(fur);
    c.beginPath(); c.moveTo(U(.28), U(-.27)); c.quadraticCurveTo(U(.75), U(-.3), U(1.02), U(.02)); c.quadraticCurveTo(U(.7), U(.22), U(.28), U(.22)); c.closePath(); fs(fur);
    c.fillStyle = pink; c.beginPath(); c.arc(U(1.02), U(.02), U(.08), 0, 7); c.fill();
    c.beginPath(); c.arc(U(.4), U(-.32), U(.18), 0, 7); fs(fur);
    c.fillStyle = pink; c.beginPath(); c.arc(U(.4), U(-.32), U(.1), 0, 7); c.fill();
    c.fillStyle = '#111'; c.beginPath(); c.arc(U(.66), U(-.07), U(.07), 0, 7); c.fill();
  } else {
    tail(.25, .4, .75, .6 + st * .1, 1.05, .2);
    for (const sx of [-1, 1]) { c.beginPath(); c.ellipse(U(sx * .22), U(.5 - st * sx * .06), U(.12), U(.08), 0, 0, 7); fs(pink); }
    c.beginPath(); c.ellipse(0, U(.14), U(.48), U(.4), 0, 0, 7); fs(fur);
    for (const sx of [-1, 1]) { c.beginPath(); c.arc(U(sx * .36), U(-.34), U(.2), 0, 7); fs(fur); c.fillStyle = pink; c.beginPath(); c.arc(U(sx * .36), U(-.34), U(.11), 0, 7); c.fill(); }
    c.beginPath(); c.arc(0, U(-.08), U(.36), 0, 7); fs(fur);
    c.fillStyle = furL; c.beginPath(); c.ellipse(0, U(.08), U(.17), U(.13), 0, 0, 7); c.fill();
    c.fillStyle = pink; c.beginPath(); c.arc(0, U(.02), U(.07), 0, 7); c.fill();
    for (const sx of [-1, 1]) { c.fillStyle = '#111'; c.beginPath(); c.arc(U(sx * .14), U(-.13), U(.06), 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(U(sx * .14 - .02), U(-.15), U(.022), 0, 7); c.fill(); }
    c.fillStyle = '#fff'; c.fillRect(U(-.05), U(.17), U(.1), U(.08));
  }
}

// 바위 골렘: 둥근 바위 몸, 빛나는 금과 눈
function golemArt(c, u, side, f) {
  const U = v => v * u, st0 = '#78909c', stD = '#546e7a', stL = '#a7b6bd', glow = '#4dd0e1', ol = '#13253a';
  const lw = Math.max(1, u * .11), st = [0, 1, 0, -1][f];
  c.lineWidth = lw; c.strokeStyle = ol;
  const fs = col => { c.fillStyle = col; c.fill(); c.stroke(); };
  const crack = pts => { c.strokeStyle = glow; c.lineWidth = lw; c.beginPath(); pts.forEach(([a, b], i) => i ? c.lineTo(U(a), U(b)) : c.moveTo(U(a), U(b))); c.stroke(); c.strokeStyle = ol; };
  const torso = (x0, w0) => {
    rrc(c, U(x0), U(-.55), U(w0), U(1.05), U(.38)); fs(st0);
    c.fillStyle = stL; c.globalAlpha = .55; rrc(c, U(x0 + .12), U(-.47), U(w0 * .42), U(.24), U(.12)); c.fill(); c.globalAlpha = 1;
    c.fillStyle = '#7cb342'; c.beginPath(); c.ellipse(U(x0 + .35), U(-.47), U(.2), U(.07), 0, 0, 7); c.fill();
    crack([[x0 + .5, -.1], [x0 + .65, .1], [x0 + .55, .32]]); crack([[x0 + w0 - .35, -.32], [x0 + w0 - .45, -.05]]);
    c.lineWidth = lw;
  };
  if (!side) {
    for (const sx of [-1, 1]) { rrc(c, U(sx * .32 - .2), U(.45 - st * sx * .08), U(.4), U(.5), U(.1)); fs(stD); }
    torso(-.72, 1.44);
    c.strokeStyle = glow; c.lineWidth = lw; c.beginPath(); c.arc(0, U(.1), U(.12), 0, 7); c.stroke(); c.strokeStyle = ol;
    for (const sx of [-1, 1]) { c.beginPath(); c.arc(U(sx * .88), U(.05 + st * sx * .1), U(.3), 0, 7); fs(st0); }
    rrc(c, U(-.3), U(-.88), U(.6), U(.42), U(.14)); fs(st0);
    c.fillStyle = glow; for (const sx of [-1, 1]) c.fillRect(U(sx * .13 - .06), U(-.72), U(.12), U(.07));
  } else {
    rrc(c, U(-.2 - st * .15), U(.45), U(.4), U(.5), U(.1)); fs('#455a64');
    c.beginPath(); c.arc(U(-.5), U(.05 - st * .1), U(.3), 0, 7); fs('#5f7480');
    torso(-.68, 1.36);
    rrc(c, U(-.2 + st * .15), U(.45), U(.4), U(.5), U(.1)); fs(stD);
    rrc(c, U(-.12), U(-.88), U(.6), U(.42), U(.14)); fs(st0);
    c.fillStyle = glow; c.fillRect(U(.26), U(-.72), U(.15), U(.07));
    c.beginPath(); c.arc(U(.6), U(.1 + st * .1), U(.33), 0, 7); fs(st0);
  }
}

// 오우거 대장(중간 보스): 뿔, 금관, 송곳니, 가시 몽둥이
function ogreArt(c, u, side, f) {
  const U = v => v * u, sk = '#c0614a', skD = '#8e3b2b', skL = '#e59a7f', bone = '#efe6d2', ol = '#3a0c06', cloth = '#6d4c2a';
  const lw = Math.max(1.2, u * .1), st = [0, 1, 0, -1][f];
  c.lineWidth = lw; c.strokeStyle = ol;
  const fs = col => { c.fillStyle = col; c.fill(); c.stroke(); };
  const horn = (hx, dir) => { c.beginPath(); c.moveTo(U(hx), U(-.76)); c.quadraticCurveTo(U(hx + dir * .38), U(-.92), U(hx + dir * .34), U(-1.2)); c.quadraticCurveTo(U(hx + dir * .14), U(-.98), U(hx - dir * .1), U(-.88)); c.closePath(); fs(bone); };
  const crown = cx => { c.beginPath(); c.moveTo(U(cx - .22), U(-.86)); c.lineTo(U(cx - .22), U(-1.06)); c.lineTo(U(cx - .11), U(-.96)); c.lineTo(U(cx), U(-1.13)); c.lineTo(U(cx + .11), U(-.96)); c.lineTo(U(cx + .22), U(-1.06)); c.lineTo(U(cx + .22), U(-.86)); c.closePath(); fs('#ffd54f'); c.fillStyle = '#e53935'; c.beginPath(); c.arc(U(cx), U(-.93), U(.05), 0, 7); c.fill(); };
  const club = (hx, hy, a) => {
    const ex = U(hx) + Math.cos(a) * U(.95), ey = U(hy) + Math.sin(a) * U(.95);
    c.lineCap = 'round'; c.strokeStyle = ol; c.lineWidth = U(.2) + lw; c.beginPath(); c.moveTo(U(hx), U(hy)); c.lineTo(ex, ey); c.stroke();
    c.strokeStyle = '#8d6e63'; c.lineWidth = U(.2); c.stroke(); c.strokeStyle = ol; c.lineWidth = lw;
    for (let k = 0; k < 5; k++) { const b = a - 1.6 + k * .8; c.beginPath(); c.moveTo(ex + Math.cos(b - .25) * U(.22), ey + Math.sin(b - .25) * U(.22)); c.lineTo(ex + Math.cos(b) * U(.4), ey + Math.sin(b) * U(.4)); c.lineTo(ex + Math.cos(b + .25) * U(.22), ey + Math.sin(b + .25) * U(.22)); c.closePath(); fs('#cfd8dc'); }
    c.beginPath(); c.arc(ex, ey, U(.26), 0, 7); fs('#6d4c41');
  };
  const waist = (dx) => {
    c.beginPath(); c.moveTo(U(dx - .6), U(.35)); c.lineTo(U(dx + .6), U(.35)); c.lineTo(U(dx + .5), U(.6));
    [[.3, .52], [.1, .64], [-.1, .54], [-.3, .64], [-.5, .56]].forEach(([a, b]) => c.lineTo(U(dx + a), U(b))); c.closePath(); fs(cloth);
    c.fillStyle = '#3e2723'; c.fillRect(U(dx - .62), U(.3), U(1.24), U(.1));
    rrc(c, U(dx - .09), U(.27), U(.18), U(.16), U(.03)); fs('#ffd54f');
  };
  if (!side) {
    for (const sx of [-1, 1]) { rrc(c, U(sx * .34 - .17), U(.5 - st * sx * .08), U(.34), U(.48), U(.12)); fs(skD); }
    club(.82, .2, -1.35 - st * .1);
    c.beginPath(); c.ellipse(0, U(.15), U(.72), U(.58), 0, 0, 7); fs(sk);
    c.fillStyle = skL; c.beginPath(); c.ellipse(0, U(.22), U(.45), U(.33), 0, 0, 7); c.fill();
    waist(0);
    c.beginPath(); c.arc(U(-.82), U(.25 + st * .05), U(.22), 0, 7); fs(sk);
    c.beginPath(); c.arc(U(.82), U(.2), U(.22), 0, 7); fs(sk);
    horn(-.28, -1); horn(.28, 1);
    c.beginPath(); c.arc(0, U(-.5), U(.44), 0, 7); fs(sk);
    crown(0);
    c.fillStyle = skD; c.beginPath(); c.ellipse(0, U(-.64), U(.32), U(.08), 0, 0, 7); c.fill();
    c.lineWidth = lw * .8;
    for (const sx of [-1, 1]) { c.beginPath(); c.arc(U(sx * .16), U(-.52), U(.09), 0, 7); fs('#fff'); c.fillStyle = '#d50000'; c.beginPath(); c.arc(U(sx * .16), U(-.51), U(.05), 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(U(sx * .16 - .02), U(-.54), U(.02), 0, 7); c.fill(); }
    c.fillStyle = skD; c.beginPath(); c.ellipse(0, U(-.41), U(.1), U(.07), 0, 0, 7); c.fill();
    rrc(c, U(-.22), U(-.31), U(.44), U(.09), U(.03)); fs('#3e1209');
    for (const sx of [-1, 1]) { c.beginPath(); c.moveTo(U(sx * .18), U(-.27)); c.lineTo(U(sx * .21), U(-.46)); c.lineTo(U(sx * .1), U(-.29)); c.closePath(); fs(bone); }
  } else {
    rrc(c, U(-.17 - st * .15), U(.5), U(.34), U(.48), U(.12)); fs('#7a3022');
    c.beginPath(); c.arc(U(-.45), U(.25 - st * .08), U(.2), 0, 7); fs(skD);
    c.beginPath(); c.ellipse(0, U(.15), U(.66), U(.58), 0, 0, 7); fs(sk);
    c.fillStyle = skL; c.beginPath(); c.ellipse(U(.15), U(.22), U(.4), U(.32), 0, 0, 7); c.fill();
    waist(0);
    rrc(c, U(-.17 + st * .15), U(.5), U(.34), U(.48), U(.12)); fs(skD);
    horn(-.02, -1);
    c.beginPath(); c.arc(U(.18), U(-.5), U(.42), 0, 7); fs(sk);
    crown(.12);
    c.fillStyle = skD; c.beginPath(); c.ellipse(U(.32), U(-.63), U(.22), U(.07), 0, 0, 7); c.fill();
    c.lineWidth = lw * .8; c.beginPath(); c.arc(U(.38), U(-.52), U(.08), 0, 7); fs('#fff');
    c.fillStyle = '#d50000'; c.beginPath(); c.arc(U(.42), U(-.51), U(.045), 0, 7); c.fill();
    c.lineWidth = lw; c.beginPath(); c.moveTo(U(.55), U(-.5)); c.lineTo(U(.72), U(-.4)); c.lineTo(U(.55), U(-.35)); c.closePath(); fs(sk);
    c.beginPath(); c.moveTo(U(.46), U(-.27)); c.lineTo(U(.5), U(-.46)); c.lineTo(U(.38), U(-.3)); c.closePath(); fs(bone);
    club(.4, .2, -1.0 + st * .2);
    c.beginPath(); c.arc(U(.4), U(.2), U(.22), 0, 7); fs(sk);
  }
}

// 어둠의 군주(최종 보스): 떠다니는 해골 왕, 망토, 금관, 지팡이
function lordArt(c, u, side, f) {
  const U = v => v * u, robe = '#4a148c', robeL = '#7b1fa2', bone = '#e8eaf6', ol = '#1e0538', gold = '#ffd54f';
  const lw = Math.max(1.2, u * .09), w8 = [0, .06, 0, -.06][f];
  const fs = col => { c.fillStyle = col; c.fill(); c.stroke(); };
  const gr = c.createRadialGradient(0, 0, U(.2), 0, 0, U(1.25)); gr.addColorStop(0, 'rgba(170,0,255,.38)'); gr.addColorStop(1, 'rgba(170,0,255,0)');
  c.fillStyle = gr; c.beginPath(); c.arc(0, 0, U(1.25), 0, 7); c.fill();
  c.lineWidth = lw; c.strokeStyle = ol;
  c.beginPath(); c.moveTo(U(-.5), U(-.3)); c.lineTo(U(-.98), U(.86 + w8)); c.lineTo(U(.98), U(.86 - w8)); c.lineTo(U(.5), U(-.3)); c.closePath(); fs('#2a0845');
  // 지팡이와 구슬
  c.lineCap = 'round'; c.strokeStyle = ol; c.lineWidth = U(.12); c.beginPath(); c.moveTo(U(.8), U(.9)); c.lineTo(U(.8), U(-.7)); c.stroke();
  c.strokeStyle = '#5d4037'; c.lineWidth = U(.06); c.stroke(); c.strokeStyle = ol; c.lineWidth = lw;
  const og = c.createRadialGradient(U(.8), U(-.84), 1, U(.8), U(-.84), U(.32)); og.addColorStop(0, 'rgba(105,240,174,.8)'); og.addColorStop(1, 'rgba(105,240,174,0)');
  c.fillStyle = og; c.beginPath(); c.arc(U(.8), U(-.84), U(.32), 0, 7); c.fill();
  c.beginPath(); c.arc(U(.8), U(-.84), U(.14), 0, 7); fs('#69f0ae');
  c.fillStyle = '#fff'; c.beginPath(); c.arc(U(.76), U(-.88), U(.04), 0, 7); c.fill();
  // 로브 (밑단이 펄럭임)
  c.beginPath(); c.moveTo(U(-.42), U(-.3)); c.lineTo(U(.42), U(-.3)); c.lineTo(U(.72), U(.85));
  for (let i = 1; i <= 6; i++) c.lineTo(U(.72 - i * .24), U(.85 + (i % 2 ? .13 : 0) + (i % 2 ? w8 : -w8)));
  c.closePath(); fs(robe);
  c.strokeStyle = robeL; c.lineWidth = lw; c.beginPath(); c.moveTo(U(-.25), U(-.1)); c.lineTo(U(-.4), U(.75)); c.moveTo(U(.25), U(-.1)); c.lineTo(U(.4), U(.75)); c.stroke(); c.strokeStyle = ol;
  c.fillStyle = gold; c.fillRect(U(-.05), U(-.25), U(.1), U(1.05));
  for (const sx of [-1, 1]) {
    c.beginPath(); c.moveTo(U(sx * .4), U(-.38)); c.lineTo(U(sx * .62), U(-.62)); c.lineTo(U(sx * .62), U(-.28)); c.closePath(); fs('#9e9e9e');
    c.beginPath(); c.arc(U(sx * .45), U(-.24), U(.2), 0, 7); fs('#311b92');
  }
  c.beginPath(); c.arc(U(-.62), U(.12), U(.11), 0, 7); fs(bone);
  c.beginPath(); c.arc(U(.74), U(.04), U(.11), 0, 7); fs(bone);
  // 두건과 해골
  c.beginPath(); c.arc(0, U(-.48), U(.4), 0, 7); fs('#2a0845');
  c.beginPath(); c.arc(0, U(-.47), U(.28), 0, 7); fs(bone);
  for (const sx of [-1, 1]) { c.fillStyle = '#111'; c.beginPath(); c.ellipse(U(sx * .11), U(-.51), U(.08), U(.09), 0, 0, 7); c.fill(); c.fillStyle = '#ff1744'; c.beginPath(); c.arc(U(sx * .11), U(-.5), U(.045), 0, 7); c.fill(); }
  c.fillStyle = '#111'; c.beginPath(); c.moveTo(0, U(-.42)); c.lineTo(U(.04), U(-.35)); c.lineTo(U(-.04), U(-.35)); c.closePath(); c.fill();
  c.fillRect(U(-.13), U(-.3), U(.26), U(.05));
  c.fillStyle = bone; for (let i = 0; i < 4; i++) c.fillRect(U(-.11 + i * .065), U(-.3), U(.035), U(.05));
  // 금관
  c.beginPath(); c.moveTo(U(-.26), U(-.74)); c.lineTo(U(-.26), U(-.95)); c.lineTo(U(-.13), U(-.84)); c.lineTo(0, U(-1.02)); c.lineTo(U(.13), U(-.84)); c.lineTo(U(.26), U(-.95)); c.lineTo(U(.26), U(-.74)); c.closePath(); fs(gold);
  c.fillStyle = '#ff1744'; c.beginPath(); c.arc(0, U(-.82), U(.05), 0, 7); c.fill();
}

// 몬스터 공통: 종류별 크기·걸음 속도·그림자, 미리 그려 둔 그림을 꺼내 씀
// ol: 바깥 외곽선 색 (검정 대신 몬스터 색에 맞춘 진한 색)
const CRE = {
  normal: { k: 1.1,  fps: 7,  art: goblinArt, sh: .75, shY: .95, top: 1.0, ol: '#16300a' },
  fast:   { k: 1.15, fps: 11, art: wolfArt,   sh: .85, shY: .66, top: 1.0, ol: '#33200f' },
  swarm:  { k: 1.3,  fps: 12, art: ratArt,    sh: .6,  shY: .55, top: .85, ol: '#2c2440' },
  tank:   { k: 1.22, fps: 4,  art: golemArt,  sh: .85, shY: .97, top: 1.1, ol: '#0f2238' },
  boss:   { k: 1.05, fps: 4,  art: ogreArt,   sh: .85, shY: .98, top: 1.2, ol: '#3d0a06' },
  fboss:  { k: 1.0,  fps: 3,  art: lordArt,   sh: .7,  shY: 1.1, top: 1.05, ol: '#1c0436', front: true, float: true },
};
function drawCreature(e, x, y, r, bob, now) {
  const C = CRE[e.type], u = r * C.k, side = !C.front && e.dx !== 0;
  const f = e.stun > 0 ? 0 : (Math.floor(now * C.fps + e.wob * 3) & 3), hit = e.hitT > 0 ? 1 : 0;
  const w = u * 2.8 + 6, h = u * 2.6 + 6;
  if (C.float) bob = (Math.sin(now * 2.5 + e.wob) - 1) * u * .08;
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y + u * C.shY, u * C.sh, u * .22, 0, 0, 7); ctx.fill();
  const key = `cr|${e.type}|${side ? 1 : 0}|${f}|${Math.round(u * 10)}`;
  let s = cached(key, w, h, (c) => { c.translate(w / 2, h / 2); C.art(c, u, side, f); },
    { ol: C.ol, lw: Math.max(.9, u * .07), sh: [w / 2 - u, h / 2 - u, w / 2 + u, h / 2 + u] });
  // 맞으면 하얗게 번쩍 (외곽선까지 같이)
  if (hit) s = cached(key + '|h', w, h, (c) => { c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(s, 0, 0); c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(255,255,255,.75)'; c.fillRect(0, 0, c.canvas.width, c.canvas.height); });
  if (side && e.dx < 0) { ctx.save(); ctx.translate(x, y + bob); ctx.scale(-1, 1); ctx.drawImage(s, -w / 2, -h / 2, w, h); ctx.restore(); }
  else ctx.drawImage(s, x - w / 2, y + bob - h / 2, w, h);
}

// ===== 탑 그림 =====
// 공통: 돌 받침, Lv3·진화 깃발. 탑마다 뒤(back)·앞(front)은 미리 그려 두고, 움직이는 부분(live)만 매번 그림
// Lv2: 받침이 밝아지고 쇠띠, Lv3: 깃발, 진화: 갈래마다 색, 5단계: 금색
// TOL: 지금 그리는 탑의 선 색 (검정 대신 탑 색에 맞춘 진한 색), DT: 지금 그리는 탑 정보 (받침 장식용)
let TOL = '#2b1d10', DT = null;
function stoneBase(c, s, lv, cols) {
  const lw = Math.max(1, s * .035);
  c.fillStyle = 'rgba(0,0,0,.3)'; c.beginPath(); c.ellipse(0, s * .36, s * .44, s * .13, 0, 0, 7); c.fill();
  c.lineWidth = lw; c.strokeStyle = TOL;
  rrc(c, -s * .42, 0, s * .84, s * .38, s * .1); c.fillStyle = (cols || ['#8d8478', '#a89e8e'])[lv >= 2 ? 1 : 0]; c.fill(); c.stroke();
  c.save(); rrc(c, -s * .42, 0, s * .84, s * .38, s * .1); c.clip();
  c.fillStyle = 'rgba(46,24,112,.14)'; c.fillRect(-s * .45, s * .27, s * .9, s * .14); c.fillRect(s * .26, 0, s * .2, s * .4);
  c.restore();
  c.fillStyle = 'rgba(255,240,200,.3)'; rrc(c, -s * .39, s * .02, s * .78, s * .09, s * .05); c.fill();
  c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = lw * .8; c.beginPath();
  c.moveTo(-s * .4, s * .22); c.lineTo(s * .4, s * .22);
  for (const xx of [-.2, .1, .3]) { c.moveTo(s * xx, s * .11); c.lineTo(s * xx, s * .22); }
  for (const xx of [-.3, -.05, .2]) { c.moveTo(s * xx, s * .22); c.lineTo(s * xx, s * .36); }
  c.stroke(); c.lineWidth = lw; c.strokeStyle = TOL;
  if (DT) baseDeco(c, s);
}
// 받침대 속성 장식: 궁수 덩굴·대포 쇠못·냉기 서리·마법 보라 룬·독 방울·번개 무늬·바람 소용돌이·지진 용암 금·금광 금덩이·깃발 장식 줄
function baseDeco(c, s) {
  const k = DT.type, S = v => v * s, lw = Math.max(1, s * .028);
  c.save(); c.lineWidth = lw; c.strokeStyle = TOL; c.lineJoin = 'round'; c.lineCap = 'round';
  if (k === 'arrow') {
    for (const [a, b, r] of [[-.37, .06, 1], [.36, .28, -1]]) for (let i = 0; i < 3; i++) {
      c.fillStyle = i % 2 ? '#7cc576' : '#3f8f3a'; c.beginPath(); c.ellipse(S(a + i * .06 * r), S(b + (i % 2) * .04), S(.055), S(.03), r * .7, 0, 7); c.fill(); c.stroke();
    }
  } else if (k === 'cannon') {
    for (const xx of [-.32, -.16, .16, .32]) { c.fillStyle = '#b0bec5'; c.beginPath(); c.arc(S(xx), S(.17), S(.032), 0, 7); c.fill(); c.stroke(); c.fillStyle = '#fff'; c.beginPath(); c.arc(S(xx - .01), S(.16), S(.011), 0, 7); c.fill(); }
  } else if (k === 'frost') {
    c.fillStyle = '#f2fbff'; c.beginPath(); c.moveTo(S(-.41), S(.09)); c.lineTo(S(-.41), S(.03)); c.quadraticCurveTo(S(-.41), 0, S(-.32), 0); c.lineTo(S(.32), 0); c.quadraticCurveTo(S(.41), 0, S(.41), S(.03)); c.lineTo(S(.41), S(.08));
    for (const [a, d] of [[.33, .13], [.22, .07], [.1, .15], [-.04, .08], [-.17, .14], [-.3, .07]]) { c.lineTo(S(a + .04), S(.07)); c.quadraticCurveTo(S(a), S(d + .05), S(a - .04), S(.07)); }
    c.closePath(); c.fill(); c.strokeStyle = '#6fb7dc'; c.stroke();
    c.strokeStyle = '#e1f5fe'; for (const [a, b] of [[-.28, .26], [.3, .22]]) { c.beginPath(); for (let i = 0; i < 3; i++) { const q = i * 1.047; c.moveTo(S(a + Math.cos(q) * .04), S(b + Math.sin(q) * .04)); c.lineTo(S(a - Math.cos(q) * .04), S(b - Math.sin(q) * .04)); } c.stroke(); }
  } else if (k === 'magic') {
    for (const [a, i] of [[-.27, 0], [0, 1], [.27, 2]]) {
      const x = S(a), y = S(.25), gr = c.createRadialGradient(x, y, 1, x, y, S(.09)); gr.addColorStop(0, 'rgba(234,128,252,.85)'); gr.addColorStop(1, 'rgba(234,128,252,0)');
      c.fillStyle = gr; c.beginPath(); c.arc(x, y, S(.09), 0, 7); c.fill();
      c.strokeStyle = '#fbe9ff'; c.lineWidth = Math.max(1, s * .022); c.beginPath();
      if (i === 0) { c.moveTo(x, y - S(.05)); c.lineTo(x, y + S(.05)); c.moveTo(x - S(.035), y - S(.02)); c.lineTo(x + S(.035), y + S(.02)); }
      else if (i === 1) { c.moveTo(x - S(.04), y + S(.04)); c.lineTo(x, y - S(.05)); c.lineTo(x + S(.04), y + S(.04)); c.moveTo(x - S(.025), y + S(.005)); c.lineTo(x + S(.025), y + S(.005)); }
      else { c.arc(x, y, S(.035), 0, 7); c.moveTo(x, y - S(.055)); c.lineTo(x, y + S(.055)); }
      c.stroke();
    }
  } else if (k === 'poison') {
    const g0 = DT.evo >= 0 ? DT.acc : '#8bc34a';
    c.fillStyle = g0;
    for (const [a, l] of [[-.3, .14], [.04, .2], [.29, .11]]) { c.beginPath(); c.moveTo(S(a - .05), 0); c.lineTo(S(a + .05), 0); c.lineTo(S(a + .025), S(l)); c.arc(S(a), S(l), S(.028), 0, Math.PI); c.closePath(); c.fill(); c.stroke(); }
    c.beginPath(); c.ellipse(S(-.25), S(.37), S(.1), S(.03), 0, 0, 7); c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.6)'; c.beginPath(); c.arc(S(.03), S(.17), S(.01), 0, 7); c.fill();
  } else if (k === 'lightning') {
    c.strokeStyle = TOL; c.lineWidth = S(.06); const zz = () => { c.beginPath(); c.moveTo(S(-.38), S(.25)); for (let i = 1; i <= 8; i++) c.lineTo(S(-.38 + i * .095), S(.25 + (i % 2 ? -.05 : .05))); c.stroke(); };
    zz(); c.strokeStyle = DT.et >= 2 ? '#ffd54f' : '#ffeb3b'; c.lineWidth = S(.03); zz();
    c.lineWidth = lw; c.strokeStyle = TOL; c.fillStyle = '#c77b30'; for (const xx of [-.34, .34]) { c.beginPath(); c.arc(S(xx), S(.1), S(.03), 0, 7); c.fill(); c.stroke(); }
  } else if (k === 'wind') {
    c.strokeStyle = '#4db6ac'; c.lineWidth = Math.max(1, s * .03);
    for (const [a, d] of [[-.26, 1], [.24, -1]]) { c.beginPath(); for (let i = 0; i <= 14; i++) { const q = i / 14 * 5.2, r = .012 + q * .013; c.lineTo(S(a + Math.cos(q) * r * d), S(.24 + Math.sin(q) * r)); } c.stroke(); }
    c.fillStyle = '#9ccc65'; c.beginPath(); c.ellipse(S(.36), S(.08), S(.04), S(.02), -.6, 0, 7); c.fill(); c.stroke();
  } else if (k === 'quake') {
    const lava = DT.et >= 2 ? '#ffd54f' : DT.evo >= 0 ? DT.acc : '#ff9100';
    const cr = () => { c.beginPath(); c.moveTo(S(-.36), S(.15)); c.lineTo(S(-.26), S(.22)); c.lineTo(S(-.3), S(.31)); c.moveTo(S(-.26), S(.22)); c.lineTo(S(-.14), S(.25)); c.moveTo(S(.2), S(.13)); c.lineTo(S(.27), S(.24)); c.lineTo(S(.37), S(.27)); c.moveTo(S(.27), S(.24)); c.lineTo(S(.24), S(.34)); c.stroke(); };
    c.strokeStyle = 'rgba(255,120,0,.45)'; c.lineWidth = S(.07); cr(); c.strokeStyle = lava; c.lineWidth = S(.028); cr();
  } else if (k === 'mine') {
    for (const [a, b, r] of [[-.33, .26, .045], [.31, .2, .04], [-.12, .31, .035], [.17, .32, .03]]) {
      c.fillStyle = DT.et >= 2 ? '#fff176' : '#ffca28'; c.beginPath(); for (let i = 0; i < 6; i++) { const q = i * 1.047 + .3, rr2 = r * (i % 2 ? .75 : 1); c.lineTo(S(a + Math.cos(q) * rr2), S(b + Math.sin(q) * rr2)); } c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(S(a - r * .3), S(b - r * .3), S(r * .25), 0, 7); c.fill();
    }
  } else if (k === 'flag') {
    c.strokeStyle = '#5d4037'; c.lineWidth = Math.max(1, s * .02); c.beginPath(); c.moveTo(S(-.4), S(.07)); c.quadraticCurveTo(0, S(.19), S(.4), S(.07)); c.stroke();
    const cols = DT.et >= 2 ? ['#ffd54f', '#fff8e1'] : [DT.evo >= 0 ? DT.acc : '#e53935', '#fafafa'];
    for (let i = 0; i < 7; i++) { const q = (i + .5) / 7, x = -.4 + q * .8, y = .07 + 4 * .12 * q * (1 - q) * .97; c.fillStyle = cols[i % 2]; c.beginPath(); c.moveTo(S(x - .045), S(y)); c.lineTo(S(x + .045), S(y)); c.lineTo(S(x), S(y + .09)); c.closePath(); c.fill(); c.strokeStyle = TOL; c.lineWidth = Math.max(1, s * .018); c.stroke(); }
  }
  c.restore();
}
function towerFlag(c, s, lv, evo, et, acc, fx, fy) {
  if (lv < 3 && evo < 0) return;
  c.strokeStyle = '#4e342e'; c.lineWidth = s * .035; c.beginPath(); c.moveTo(s * fx, s * fy); c.lineTo(s * fx, s * (fy - .38)); c.stroke();
  c.lineWidth = Math.max(1, s * .028); c.strokeStyle = TOL; c.beginPath(); c.moveTo(s * (fx + .01), s * (fy - .37)); c.lineTo(s * (fx + .25), s * (fy - .29)); c.lineTo(s * (fx + .01), s * (fy - .21)); c.closePath();
  c.fillStyle = et >= 2 ? '#ffd54f' : acc; c.fill(); c.stroke();
  c.lineWidth = Math.max(1, s * .035);
}
// 사다리꼴 몸통 + 오른쪽 그늘 + 쇠띠
function towerBody(c, s, lv, et, col, x0, x1, y0, y1, extra) {
  const body = () => { c.beginPath(); c.moveTo(-s * x0, s * y1); c.lineTo(-s * x1, s * y0); c.lineTo(s * x1, s * y0); c.lineTo(s * x0, s * y1); c.closePath(); };
  body(); c.fillStyle = col; c.fill();
  c.save(); body(); c.clip();
  c.fillStyle = 'rgba(42,20,112,.3)'; c.fillRect(s * .04, s * (y0 - .1), s * .4, s * (y1 - y0 + .2));
  c.fillStyle = 'rgba(255,236,180,.22)'; c.fillRect(-s * x0, s * (y0 - .1), s * .09, s * (y1 - y0 + .2));
  if (extra) extra();
  if (lv >= 2) { c.fillStyle = et >= 2 ? '#ffd54f' : '#90a4ae'; c.fillRect(-s * .4, s * (y1 - .16), s * .8, s * .05); c.fillRect(-s * .4, s * (y0 + .1), s * .8, s * .05); }
  c.restore();
  c.lineWidth = Math.max(1, s * .035); c.strokeStyle = TOL; body(); c.stroke();
}

// --- 궁수탑 ---
function arrowBack(c, s, lv, evo, et, acc) {
  const lw = Math.max(1, s * .035);
  stoneBase(c, s, lv);
  towerBody(c, s, lv, et, '#9a6332', .27, .22, -.42, .1, () => {
    c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = lw * .7; c.beginPath();
    for (const xx of [-.12, 0, .12]) { c.moveTo(s * xx * 1.12, s * .1); c.lineTo(s * xx, -s * .42); } c.stroke();
    c.strokeStyle = '#5d3a1a'; c.lineWidth = s * .045; c.beginPath();
    c.moveTo(-s * .25, s * .05); c.lineTo(s * .22, -s * .22); c.moveTo(s * .25, s * .05); c.lineTo(-s * .22, -s * .22); c.stroke();
  });
  c.fillStyle = '#1a1009'; rrc(c, -s * .035, -s * .3, s * .07, s * .13, s * .03); c.fill();
  towerFlag(c, s, lv, evo, et, acc, .33, -.6);
  c.lineWidth = lw; c.strokeStyle = TOL;
  rrc(c, -s * .4, -s * .6, s * .8, s * .2, s * .05); c.fillStyle = '#b07842'; c.fill(); c.stroke();
  c.fillStyle = '#8a5a2e';
  for (const xx of [-.36, -.13, .1]) { rrc(c, s * xx, -s * .7, s * .08, s * .12, s * .02); c.fill(); c.stroke(); }
}
function arrowFront(c, s, lv, evo, et, acc) {
  c.lineWidth = Math.max(1, s * .035); c.strokeStyle = TOL;
  rrc(c, -s * .4, -s * .47, s * .8, s * .11, s * .03); c.fillStyle = '#7a4a22'; c.fill(); c.stroke();
  c.fillStyle = et >= 2 ? '#ffd54f' : evo >= 0 ? acc : lv >= 3 ? '#ffca28' : '#a1673a';
  c.fillRect(-s * .38, -s * .46, s * .76, s * .035);
  c.fillStyle = '#8a5a2e';
  for (const xx of [-.4, .32]) { rrc(c, s * xx, -s * .56, s * .08, s * .17, s * .02); c.fill(); c.stroke(); }
}
function arrowLive(t, x, y, s, P) {
  const ang = t.ang, evo = t.evo;
  y -= s * .56;
  ctx.lineWidth = Math.max(1, s * .03); ctx.strokeStyle = TOL; ctx.lineJoin = 'round';
  ctx.fillStyle = evo >= 0 ? P.acc : '#2e7d32';
  ctx.beginPath(); ctx.moveTo(x - s * .13, y + s * .1); ctx.lineTo(x, y - s * .14); ctx.lineTo(x + s * .13, y + s * .1); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffcc80'; ctx.beginPath(); ctx.arc(x, y - s * .17, s * .08, 0, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = evo >= 0 ? '#37474f' : '#1b5e20'; ctx.beginPath(); ctx.arc(x, y - s * .18, s * .085, Math.PI * 1.02, Math.PI * 1.98); ctx.closePath(); ctx.fill();
  const bx = x + Math.cos(ang) * s * .05, by = y - s * .04 + Math.sin(ang) * s * .05, R = s * .19, k = 1.1;
  ctx.strokeStyle = '#4e2f12'; ctx.lineWidth = Math.max(1.5, s * .05); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(bx, by, R, ang - k, ang + k); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(bx + Math.cos(ang - k) * R, by + Math.sin(ang - k) * R); ctx.lineTo(bx + Math.cos(ang + k) * R, by + Math.sin(ang + k) * R); ctx.stroke();
  ctx.lineCap = 'butt';
}

// --- 대포탑: 둥근 돌 포대 + 적을 따라 도는 포신 (쏘면 뒤로 반동) ---
function cannonBack(c, s, lv, evo, et, acc) {
  stoneBase(c, s, lv);
  const lw = Math.max(1, s * .035), drum = () => { c.beginPath(); c.moveTo(-s * .36, -s * .3); c.lineTo(-s * .36, s * .12); c.ellipse(0, s * .12, s * .36, s * .12, 0, Math.PI, 0, true); c.lineTo(s * .36, -s * .3); c.closePath(); };
  drum(); c.fillStyle = lv >= 2 ? '#9aa0a8' : '#80868e'; c.fill();
  c.save(); drum(); c.clip();
  c.fillStyle = 'rgba(42,20,112,.3)'; c.fillRect(s * .06, -s * .5, s * .4, s * .8);
  c.fillStyle = 'rgba(255,236,180,.22)'; c.fillRect(-s * .36, -s * .5, s * .1, s * .8);
  c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = lw * .8; c.beginPath();
  for (const yy of [-.14, .02]) { c.moveTo(-s * .4, s * yy); c.lineTo(s * .4, s * yy); }
  for (const xx of [-.2, .05, .28]) { c.moveTo(s * xx, -s * .14); c.lineTo(s * xx, s * .02); }
  for (const xx of [-.08, .17]) { c.moveTo(s * xx, s * .02); c.lineTo(s * xx, s * .2); }
  c.stroke();
  if (lv >= 2) { c.fillStyle = et >= 2 ? '#ffd54f' : '#b0bec5'; c.fillRect(-s * .4, -s * .26, s * .8, s * .05); }
  c.restore();
  c.lineWidth = lw; c.strokeStyle = TOL; drum(); c.stroke();
  towerFlag(c, s, lv, evo, et, acc, .38, -.28);
  c.lineWidth = lw; c.strokeStyle = TOL;
  c.beginPath(); c.ellipse(0, -s * .3, s * .36, s * .13, 0, 0, 7); c.fillStyle = '#b0b5bc'; c.fill(); c.stroke();
  c.beginPath(); c.ellipse(0, -s * .3, s * .25, s * .08, 0, 0, 7); c.fillStyle = '#4a4f55'; c.fill();
  c.fillStyle = '#9aa0a8';
  for (const xx of [-.3, -.1, .1]) { rrc(c, s * xx - s * .05, -s * .47, s * .1, s * .11, s * .02); c.fill(); c.stroke(); }
}
function cannonFront(c, s) {
  const lw = Math.max(1, s * .035); c.lineWidth = lw; c.strokeStyle = TOL; c.fillStyle = '#a3a8ae';
  for (const xx of [-.36, .26]) { rrc(c, s * xx, -s * .3, s * .1, s * .12, s * .02); c.fill(); c.stroke(); }
}
function cannonLive(t, x, y, s, P, now) {
  const st = g.stats(t), since = 1 / st.rate - t.cd;
  const rec = t.state === 'ready' && since >= 0 && since < .15 ? (1 - since / .15) * s * .09 : 0;
  const px = x, py = y - s * .33, a = t.ang, evo = t.evo, lw = Math.max(1, s * .035);
  const L = (evo === 0 ? .34 : evo === 1 ? .4 : .46) * s, bw = (evo === 0 ? .25 : evo === 1 ? .13 : .18) * s;
  ctx.save(); ctx.translate(px, py); ctx.rotate(a); ctx.lineWidth = lw; ctx.strokeStyle = TOL;
  rr(-s * .06 - rec, -bw / 2, L, bw, bw * .3); ctx.fillStyle = evo === 1 ? '#6d4c41' : '#37474f'; ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fillRect(-rec, -bw * .35, L - s * .12, bw * .18);
  rr(L - s * .14 - rec, -bw * .62, s * .09, bw * 1.24, s * .02); ctx.fillStyle = t.et >= 2 ? '#ffd54f' : evo >= 0 ? P.acc : '#263238'; ctx.fill(); ctx.stroke();
  if (evo === 1 && t.state === 'ready') { ctx.fillStyle = '#ffab40'; ctx.beginPath(); ctx.arc(L - s * .04 - rec, 0, s * (.04 + .015 * Math.sin(now * 20)), 0, 7); ctx.fill(); }
  ctx.restore();
  ctx.lineWidth = lw; ctx.strokeStyle = TOL;
  ctx.beginPath(); ctx.arc(px, py, s * .13, 0, 7); ctx.fillStyle = t.et >= 2 ? '#ffd54f' : '#6d4c2a'; ctx.fill(); ctx.stroke();
  ctx.fillStyle = TOL; ctx.beginPath(); ctx.arc(px, py, s * .04, 0, 7); ctx.fill();
}

// --- 냉기탑: 얼음 기둥 위에 떠서 빛나는 수정 ---
function frostBack(c, s, lv, evo, et, acc) {
  stoneBase(c, s, lv, ['#8ea3ad', '#a7bcc6']);
  const lw = Math.max(1, s * .035);
  towerBody(c, s, lv, et, '#d6eef8', .22, .15, -.38, .1, null);
  c.strokeStyle = '#4fc3f7'; c.lineWidth = lw * 1.1; c.beginPath();
  for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3; c.moveTo(Math.cos(a) * s * .07, -s * .14 + Math.sin(a) * s * .07); c.lineTo(-Math.cos(a) * s * .07, -s * .14 - Math.sin(a) * s * .07); }
  c.stroke();
  towerFlag(c, s, lv, evo, et, acc, .3, -.05);
  c.lineWidth = lw; c.strokeStyle = TOL;
  c.beginPath(); c.ellipse(0, -s * .4, s * .26, s * .08, 0, 0, 7); c.fillStyle = '#90a4ae'; c.fill(); c.stroke();
  c.beginPath(); c.ellipse(0, -s * .4, s * .18, s * .05, 0, 0, 7); c.fillStyle = '#455a64'; c.fill();
}
function frostFront(c, s) {
  c.lineWidth = Math.max(1, s * .03); c.strokeStyle = '#0d3a5c'; c.fillStyle = '#b3e5fc';
  for (const [a, b, d] of [[-.38, .32, .16], [.2, .34, .16], [-.05, .36, .1]]) { c.beginPath(); c.moveTo(s * a, s * b); c.lineTo(s * (a + d * .45), s * (b - d * 1.5)); c.lineTo(s * (a + d), s * b); c.closePath(); c.fill(); c.stroke(); }
}
function crystalSprite(s, col, et) {
  return cached(`cry|${col}|${et}|${Math.round(s * 10)}`, s * .5, s * .7, c => {
    c.translate(s * .25, s * .35);
    const P = [[0, -.3], [.15, -.08], [.11, .17], [0, .27], [-.11, .17], [-.15, -.08]];
    const gr = c.createLinearGradient(0, -s * .3, 0, s * .27); gr.addColorStop(0, '#ffffff'); gr.addColorStop(.45, col); gr.addColorStop(1, '#01579b');
    c.beginPath(); P.forEach(([a, b], i) => i ? c.lineTo(s * a, s * b) : c.moveTo(s * a, s * b)); c.closePath();
    c.fillStyle = gr; c.fill(); c.lineWidth = Math.max(1, s * .03); c.strokeStyle = et >= 2 ? '#ffd54f' : '#0d3a5c'; c.stroke();
    c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = Math.max(1, s * .018); c.beginPath();
    c.moveTo(0, -s * .3); c.lineTo(s * .04, 0); c.lineTo(0, s * .27); c.moveTo(-s * .15, -s * .08); c.lineTo(s * .04, 0); c.lineTo(s * .15, -s * .08); c.stroke();
    c.fillStyle = 'rgba(255,255,255,.8)'; c.beginPath(); c.moveTo(-s * .06, -s * .17); c.lineTo(-s * .02, -s * .24); c.lineTo(-s * .03, -s * .1); c.closePath(); c.fill();
  }, { ol: TW.frost.ln, lw: Math.max(.9, s * .03), sh: [0, 0, s * .5, s * .7] });
}
function frostLive(t, x, y, s, P, now) {
  const col = t.evo >= 0 ? P.acc : '#81d4fa', cy = y - s * .7 + Math.sin(now * 2.5 + t.id) * s * .04;
  ctx.globalAlpha = .3 + .12 * Math.sin(now * 3 + t.id);
  glow(x, cy, s * .34, col, 'rgba(129,212,250,0)'); ctx.globalAlpha = 1;
  const cs = crystalSprite(s, col, t.et);
  ctx.drawImage(cs, x - s * .25, cy - s * .35, s * .5, s * .7);
}

// --- 마법탑: 보라 돌 첨탑 + 뾰족 지붕 + 떠 있는 마법 구슬 ---
function magicBack(c, s, lv, evo, et, acc) {
  stoneBase(c, s, lv, ['#857a8f', '#9b90a5']);
  const lw = Math.max(1, s * .035);
  towerBody(c, s, lv, et, '#7d6b9e', .25, .19, -.48, .1, () => {
    c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = lw * .7; c.beginPath();
    for (const yy of [-.05, -.2, -.35]) { c.moveTo(-s * .3, s * yy); c.lineTo(s * .3, s * yy); }
    for (const [xx, y0] of [[-.08, -.05], [.12, -.05], [.02, -.2], [-.1, -.35], [.1, -.35]]) { c.moveTo(s * xx, s * y0); c.lineTo(s * xx, s * (y0 + .15)); }
    c.stroke();
  });
  c.lineWidth = lw; c.strokeStyle = TOL;
  c.beginPath(); c.moveTo(-s * .06, -s * .15); c.lineTo(-s * .06, -s * .27); c.arc(0, -s * .27, s * .06, Math.PI, 0); c.lineTo(s * .06, -s * .15); c.closePath();
  c.fillStyle = evo >= 0 ? acc : '#e040fb'; c.fill(); c.stroke();
  const S = v => v * s, roof = () => {
    c.beginPath();
    if (evo === 1) { c.moveTo(S(-.3), S(-.46)); c.bezierCurveTo(S(-.44), S(-.62), S(-.12), S(-.66), 0, S(-.86)); c.bezierCurveTo(S(.12), S(-.66), S(.44), S(-.62), S(.3), S(-.46)); }
    else if (evo === 2) { c.moveTo(S(-.3), S(-.46)); c.lineTo(S(-.45), S(-.54)); c.quadraticCurveTo(S(-.12), S(-.52), 0, S(-.86)); c.quadraticCurveTo(S(.12), S(-.52), S(.45), S(-.54)); c.lineTo(S(.3), S(-.46)); }
    else { c.moveTo(S(-.32), S(-.46)); c.lineTo(0, S(-.86)); c.lineTo(S(.32), S(-.46)); }
    c.quadraticCurveTo(0, S(-.36), S(-.3), S(-.46)); c.closePath();
  };
  roof(); c.fillStyle = '#4a148c'; c.fill();
  c.save(); roof(); c.clip(); c.fillStyle = 'rgba(30,8,90,.4)'; c.fillRect(s * .02, -s * 1.05, s * .5, s * .7);
  c.fillStyle = 'rgba(255,214,255,.18)'; c.fillRect(-s * .5, -s * 1.05, s * .3, s * .7);
  c.fillStyle = 'rgba(255,255,255,.6)'; for (const [a, b] of [[-.12, -.58], [.05, -.68], [-.04, -.51], [.14, -.54]]) { c.beginPath(); c.arc(s * a, s * b, s * .018, 0, 7); c.fill(); }
  c.restore();
  c.lineWidth = lw; c.strokeStyle = TOL; roof(); c.stroke();
  c.strokeStyle = et >= 2 ? '#ffd54f' : evo >= 0 ? acc : lv >= 3 ? '#ffca28' : '#9575cd'; c.lineWidth = s * .045;
  c.beginPath(); c.moveTo(-s * .3, -s * .47); c.quadraticCurveTo(0, -s * .38, s * .3, -s * .47); c.stroke();
}
function magicLive(t, x, y, s, P, now) {
  const col = t.evo >= 0 ? P.acc : '#e040fb', oy2 = y - s * .93 + Math.sin(now * 3 + t.id) * s * .03;
  ctx.globalAlpha = .45 + .2 * Math.sin(now * 4 + t.id);
  glow(x, oy2, Math.round(s * .26), col, 'rgba(224,64,251,0)'); ctx.globalAlpha = 1;
  // 행성 폭발 갈래: 구슬 둘레 고리 (뒤쪽 반)
  const ring = half => { ctx.strokeStyle = t.et >= 2 ? '#ffd54f' : col; ctx.lineWidth = Math.max(1.5, s * .035); ctx.beginPath(); ctx.ellipse(x, oy2, s * .19, s * .055, -.35, half ? 0 : Math.PI, half ? Math.PI : Math.PI * 2); ctx.stroke(); };
  if (t.evo === 2) ring(0);
  const g2 = ctx.createRadialGradient(x - s * .03, oy2 - s * .03, 1, x, oy2, s * .1); g2.addColorStop(0, '#ffffff'); g2.addColorStop(1, col);
  ctx.fillStyle = g2; ctx.lineWidth = Math.max(1, s * .025); ctx.strokeStyle = t.et >= 2 ? '#ffd54f' : TOL;
  ctx.beginPath(); ctx.arc(x, oy2, s * .1, 0, 7); ctx.fill(); ctx.stroke();
  if (t.evo === 2) ring(1);
}

// --- 독탑: 돌 받침 위 쇠 가마솥, 독 거품이 보글보글 ---
function poisonBack(c, s, lv, evo, et, acc) {
  stoneBase(c, s, lv, ['#7f8a6f', '#9aa38a']);
  const lw = Math.max(1, s * .035), liq = evo >= 0 ? acc : '#8bc34a';
  c.lineWidth = lw; c.strokeStyle = TOL; c.fillStyle = '#263238';
  for (const sx of [-1, 1]) { rrc(c, s * (sx * .2 - .05), -s * .02, s * .1, s * .1, s * .02); c.fill(); c.stroke(); }
  const pot = () => { c.beginPath(); c.ellipse(0, -s * .2, s * .34, s * .27, 0, 0, 7); };
  pot(); c.fillStyle = '#2f3b40'; c.fill();
  c.save(); pot(); c.clip();
  c.fillStyle = 'rgba(255,255,255,.14)'; c.beginPath(); c.ellipse(-s * .14, -s * .26, s * .1, s * .16, 0, 0, 7); c.fill();
  if (lv >= 2) { c.fillStyle = et >= 2 ? '#ffd54f' : '#78909c'; c.fillRect(-s * .4, -s * .1, s * .8, s * .045); }
  c.restore();
  c.lineWidth = lw; c.strokeStyle = TOL; pot(); c.stroke();
  c.beginPath(); c.arc(0, -s * .17, s * .075, 0, 7); c.fillStyle = '#e0e0e0'; c.fill(); c.stroke();
  c.fillStyle = '#212121'; for (const sx of [-1, 1]) { c.beginPath(); c.arc(s * sx * .028, -s * .18, s * .02, 0, 7); c.fill(); }
  c.fillRect(-s * .03, -s * .125, s * .06, s * .018);
  towerFlag(c, s, lv, evo, et, acc, .36, -.18);
  c.lineWidth = lw; c.strokeStyle = TOL;
  c.beginPath(); c.ellipse(0, -s * .4, s * .3, s * .09, 0, 0, 7); c.fillStyle = '#455a64'; c.fill(); c.stroke();
  c.beginPath(); c.ellipse(0, -s * .4, s * .24, s * .06, 0, 0, 7); c.fillStyle = liq; c.fill();
  c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.ellipse(-s * .06, -s * .41, s * .09, s * .02, 0, 0, 7); c.fill();
}
function poisonFront(c, s, lv, evo, et, acc) {
  c.fillStyle = evo >= 0 ? acc : '#8bc34a'; c.strokeStyle = TOL; c.lineWidth = Math.max(1, s * .025);
  for (const [a, h] of [[-.17, .1], [.12, .07]]) { c.beginPath(); c.moveTo(s * (a - .035), -s * .34); c.lineTo(s * (a + .035), -s * .34); c.lineTo(s * (a + .02), -s * (.34 - h)); c.arc(s * a, -s * (.34 - h), s * .02, 0, Math.PI); c.closePath(); c.fill(); c.stroke(); }
}
function poisonLive(t, x, y, s, P, now) {
  const col = t.evo >= 0 ? P.acc : '#8bc34a';
  ctx.lineWidth = Math.max(1, s * .02); ctx.strokeStyle = 'rgba(20,40,10,.8)'; ctx.fillStyle = col;
  for (let i = 0; i < 3; i++) {
    const ph = (now * .9 + i / 3 + t.id * .37) % 1;
    const bx = x + (i - 1) * s * .1 + Math.sin(ph * 6 + i) * s * .03, by = y - s * .42 - ph * s * .4;
    ctx.globalAlpha = 1 - ph; ctx.beginPath(); ctx.arc(bx, by, s * (.035 + .035 * (1 - ph)), 0, 7); ctx.fill(); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

// --- 번개탑: 어두운 돌탑 + 피뢰침과 코일, 위에 먹구름이 떠 있음 ---
function lightningBack(c, s, lv, evo, et, acc) {
  stoneBase(c, s, lv, ['#7d7f86', '#979aa3']);
  const lw = Math.max(1, s * .035);
  towerBody(c, s, lv, et, '#4a5568', .26, .2, -.5, .1, () => {
    c.fillStyle = evo >= 0 ? acc : '#ffd54f'; c.beginPath();
    c.moveTo(s * .05, -s * .42); c.lineTo(-s * .1, -s * .17); c.lineTo(-s * .01, -s * .17); c.lineTo(-s * .06, s * .03); c.lineTo(s * .1, -s * .24); c.lineTo(s * .01, -s * .24); c.closePath(); c.fill();
  });
  towerFlag(c, s, lv, evo, et, acc, .32, -.42);
  c.lineWidth = lw; c.strokeStyle = TOL;
  c.beginPath(); c.ellipse(0, -s * .5, s * .24, s * .07, 0, 0, 7); c.fillStyle = '#90a4ae'; c.fill(); c.stroke();
  c.strokeStyle = TOL; c.lineWidth = s * .075; c.beginPath(); c.moveTo(0, -s * .52); c.lineTo(0, -s * .7); c.stroke();
  c.strokeStyle = et >= 2 ? '#ffd54f' : '#cfd8dc'; c.lineWidth = s * .035; c.stroke();
  c.strokeStyle = '#c77b30'; c.lineWidth = Math.max(1, s * .03);
  for (const yy of [-.57, -.62, -.67]) { c.beginPath(); c.ellipse(0, s * yy, s * .075, s * .022, 0, 0, 7); c.stroke(); }
}
function cloudSprite(s, et) {
  return cached(`cloud|${et}|${Math.round(s * 10)}`, s * .9, s * .46, c => {
    c.translate(s * .45, s * .25);
    const B = [[-.22, .03, .12], [0, -.06, .17], [.22, .03, .12], [-.1, .07, .12], [.11, .07, .12]];
    const path = () => { c.beginPath(); for (const [a, b, r] of B) { c.moveTo(s * (a + r), s * b); c.arc(s * a, s * b, s * r, 0, 7); } };
    path(); c.strokeStyle = '#1c262b'; c.lineWidth = Math.max(2, s * .05); c.stroke();
    c.fillStyle = et >= 2 ? '#6d5a2a' : '#546e7a'; c.fill();
    c.fillStyle = 'rgba(255,255,255,.28)'; c.beginPath(); c.arc(-s * .04, -s * .1, s * .09, 0, 7); c.arc(-s * .22, 0, s * .06, 0, 7); c.fill();
  }, { ol: TW.lightning.ln, lw: Math.max(.9, s * .03), sh: [0, 0, s * .9, s * .46] });
}
function lightningLive(t, x, y, s, P, now) {
  const col = t.et >= 2 ? '#ffd54f' : t.evo >= 0 ? P.acc : '#ffee58', fl = .5 + .5 * Math.sin(now * 17 + t.id * 3);
  const tx = x, ty = y - s * (t.evo === 1 ? .92 : t.evo === 2 ? .75 : .72);
  ctx.globalAlpha = .3 + .4 * fl;
  glow(tx, ty, s * .18, col, 'rgba(255,238,88,0)'); ctx.globalAlpha = 1;
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tx, ty, s * .035, 0, 7); ctx.fill();
  const cy = y - s * (t.evo === 1 ? 1.04 : .93) + Math.sin(now * 2 + t.id) * s * .03;
  ctx.drawImage(cloudSprite(s, t.et), x - s * .38, cy - s * .21, s * .765, s * .39);
  // 구름에서 가끔 작은 번쩍임
  if (((now * 1.7 + t.id * .31) % 1) < .08) {
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(1, s * .03); ctx.beginPath();
    ctx.moveTo(x + s * .05, cy + s * .1); ctx.lineTo(x - s * .02, cy + s * .2); ctx.lineTo(x + s * .03, cy + s * .22); ctx.lineTo(x - s * .03, cy + s * .32); ctx.stroke();
  }
}

// --- 바람탑: 하얀 풍차, 날개가 빙글빙글 ---
function windBack(c, s, lv, evo, et, acc) {
  stoneBase(c, s, lv);
  const lw = Math.max(1, s * .035);
  towerBody(c, s, lv, et, '#eee6d4', .27, .17, -.55, .1, () => {
    c.fillStyle = '#6d4c41'; rrc(c, -s * .06, -s * .12, s * .12, s * .2, s * .05); c.fill();
    c.fillStyle = '#4fc3f7'; c.beginPath(); c.arc(0, -s * .33, s * .045, 0, 7); c.fill();
  });
  towerFlag(c, s, lv, evo, et, acc, .3, -.3);
  c.lineWidth = lw; c.strokeStyle = TOL;
  c.beginPath(); c.moveTo(-s * .23, -s * .53); c.lineTo(0, -s * .82); c.lineTo(s * .23, -s * .53); c.closePath();
  c.fillStyle = et >= 2 ? '#ffd54f' : evo >= 0 ? acc : '#26a69a'; c.fill(); c.stroke();
}
function windLive(t, x, y, s, P, now) {
  const cx = x, cy = y - s * .62, ev = t.evo, sp = t.state === 'ready' ? (ev === 1 ? 6 : 3.5) : .6, a0 = now * sp + t.id;
  const n = ev === 0 ? 3 : ev === 1 ? 6 : 4, sail = t.et >= 2 ? '#ffe082' : '#fafafa', lw = Math.max(1, s * .028);
  ctx.lineWidth = lw; ctx.strokeStyle = TOL; ctx.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(a0 + i * Math.PI * 2 / n);
    if (ev === 2) {
      ctx.fillStyle = '#6d4c41'; ctx.fillRect(0, -s * .02, s * .13, s * .04);
      ctx.beginPath(); ctx.moveTo(s * .11, -s * .045); ctx.lineTo(s * .34, -s * .04); ctx.lineTo(s * .43, 0); ctx.lineTo(s * .34, s * .04); ctx.lineTo(s * .11, s * .045); ctx.closePath();
      ctx.fillStyle = t.et >= 2 ? '#ffe082' : '#cfd8dc'; ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(1, s * .014); ctx.beginPath(); ctx.moveTo(s * .13, -s * .018); ctx.lineTo(s * .36, -s * .014); ctx.stroke();
      ctx.strokeStyle = TOL; ctx.lineWidth = lw; rr(s * .085, -s * .075, s * .045, s * .15, s * .015); ctx.fillStyle = P.acc; ctx.fill(); ctx.stroke();
    } else if (ev === 0) {
      ctx.fillStyle = '#6d4c41'; ctx.fillRect(0, -s * .02, s * .22, s * .04);
      ctx.beginPath(); ctx.moveTo(s * .08, -s * .02); ctx.quadraticCurveTo(s * .3, -s * .2, s * .43, -s * .09); ctx.quadraticCurveTo(s * .3, -s * .01, s * .1, s * .08); ctx.closePath();
      ctx.fillStyle = sail; ctx.fill(); ctx.stroke();
      ctx.strokeStyle = P.acc; ctx.beginPath(); ctx.moveTo(s * .14, s * .01); ctx.quadraticCurveTo(s * .28, -s * .08, s * .38, -s * .08); ctx.stroke(); ctx.strokeStyle = TOL;
    } else if (ev === 1) {
      ctx.fillStyle = '#6d4c41'; ctx.fillRect(0, -s * .015, s * .42, s * .03);
      rr(s * .13, -s * .015, s * .29, s * .075, s * .02); ctx.fillStyle = i % 2 ? P.acc : sail; ctx.fill(); ctx.stroke();
    } else {
      ctx.fillStyle = '#6d4c41'; ctx.fillRect(0, -s * .02, s * .43, s * .04);
      rr(s * .1, -s * .02, s * .32, s * .12, s * .02); ctx.fillStyle = sail; ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }
  ctx.beginPath(); ctx.arc(cx, cy, s * .06, 0, 7); ctx.fillStyle = t.et >= 2 ? '#ffd54f' : t.evo >= 0 ? P.acc : '#5d4037'; ctx.fill(); ctx.stroke();
}

// --- 지진탑: 쌓인 바위 + 빛나는 금, 위에 떠 있는 큰 돌이 쿵 하고 내려찍음 ---
function quakeBack(c, s, lv, evo, et, acc) {
  stoneBase(c, s, lv, ['#7b6a5a', '#94806c']);
  const lw = Math.max(1, s * .035); c.lineWidth = lw; c.strokeStyle = TOL;
  const rock = (pts, col) => { c.beginPath(); pts.forEach(([a, b], i) => i ? c.lineTo(s * a, s * b) : c.moveTo(s * a, s * b)); c.closePath(); c.fillStyle = col; c.fill(); c.stroke(); };
  rock([[-.38, .08], [-.4, -.12], [-.24, -.3], [-.02, -.26], [.02, .08]], '#8d6e63');
  rock([[0, .08], [-.04, -.22], [.14, -.36], [.34, -.2], [.38, .08]], '#795548');
  rock([[-.2, -.18], [-.16, -.42], [0, -.56], [.18, -.44], [.2, -.2], [0, -.12]], '#a1887f');
  const lava = et >= 2 ? '#ffd54f' : evo >= 0 ? acc : '#ffab40';
  c.strokeStyle = lava; c.lineWidth = lw * 1.3; c.beginPath();
  c.moveTo(0, -s * .5); c.lineTo(-s * .04, -s * .36); c.lineTo(s * .03, -s * .28); c.lineTo(-s * .02, -s * .16);
  c.moveTo(-s * .3, -s * .16); c.lineTo(-s * .2, -s * .04); c.moveTo(s * .24, -s * .24); c.lineTo(s * .17, -s * .06); c.stroke();
  if (lv >= 2) { c.strokeStyle = et >= 2 ? '#ffd54f' : '#90a4ae'; c.lineWidth = s * .045; c.beginPath(); c.moveTo(-s * .2, -s * .34); c.quadraticCurveTo(0, -s * .28, s * .2, -s * .34); c.stroke(); }
  towerFlag(c, s, lv, evo, et, acc, .34, -.2);
}
function boulderSprite(s, col, et, evo) {
  return cached(`bld|${col}|${et}|${evo}|${Math.round(s * 10)}`, s * .46, s * .4, c => {
    c.translate(s * .23, s * .2);
    const S = v => v * s, lw = Math.max(1, s * .03), edge = et >= 2 ? '#ffd54f' : TOL;
    c.lineWidth = lw; c.strokeStyle = edge;
    if (evo === 0) {
      rrc(c, S(-.17), S(-.12), S(.34), S(.24), S(.05)); c.fillStyle = '#8d6e63'; c.fill(); c.stroke();
      c.fillStyle = 'rgba(255,236,180,.3)'; c.fillRect(S(-.15), S(-.1), S(.3), S(.05));
      c.fillStyle = '#78909c'; for (const xx of [-.11, .07]) { c.fillRect(S(xx), S(-.12), S(.05), S(.24)); c.strokeRect(S(xx), S(-.12), S(.05), S(.24)); }
      c.fillStyle = col; c.beginPath(); c.arc(0, 0, S(.03), 0, 7); c.fill();
      return;
    }
    if (evo === 1) {
      c.beginPath(); c.ellipse(0, S(.03), S(.2), S(.09), 0, 0, 7); c.fillStyle = '#795548'; c.fill(); c.stroke();
      c.beginPath(); c.ellipse(0, S(-.01), S(.2), S(.08), 0, 0, 7); c.fillStyle = '#a1887f'; c.fill(); c.stroke();
      c.strokeStyle = col; for (const r of [.06, .12]) { c.beginPath(); c.ellipse(0, S(-.01), S(r), S(r * .4), 0, 0, 7); c.stroke(); }
      return;
    }
    if (evo === 2) {
      const gr = c.createRadialGradient(0, 0, 1, 0, 0, S(.17)); gr.addColorStop(0, '#fff3e0'); gr.addColorStop(.5, col); gr.addColorStop(1, '#bf360c');
      c.beginPath(); c.arc(0, 0, S(.16), 0, 7); c.fillStyle = gr; c.fill(); c.stroke();
      c.fillStyle = '#3e2723'; for (const [a, b, r] of [[-.07, -.07, .06], [.08, -.04, .05], [-.04, .08, .055], [.09, .08, .04]]) { c.beginPath(); c.arc(S(a), S(b), S(r), 0, 7); c.fill(); }
      return;
    }
    c.beginPath(); [[-.18, .02], [-.12, -.13], [.04, -.16], [.18, -.06], [.16, .1], [-.02, .15], [-.15, .11]].forEach(([a, b], i) => i ? c.lineTo(s * a, s * b) : c.moveTo(s * a, s * b)); c.closePath();
    c.fillStyle = '#8d6e63'; c.fill(); c.lineWidth = Math.max(1, s * .03); c.strokeStyle = et >= 2 ? '#ffd54f' : TOL; c.stroke();
    c.fillStyle = 'rgba(255,255,255,.2)'; c.beginPath(); c.ellipse(-s * .05, -s * .08, s * .07, s * .03, -.3, 0, 7); c.fill();
    c.strokeStyle = col; c.lineWidth = Math.max(1, s * .03); c.beginPath(); c.moveTo(-s * .06, -s * .04); c.lineTo(0, s * .02); c.lineTo(s * .06, -s * .04); c.moveTo(0, s * .02); c.lineTo(0, s * .09); c.stroke();
  }, { ol: TW.quake.ln, lw: Math.max(.9, s * .03), sh: [0, 0, s * .46, s * .4] });
}
function quakeLive(t, x, y, s, P, now) {
  const col = t.et >= 2 ? '#ffd54f' : t.evo >= 0 ? P.acc : '#ffab40', st = g.stats(t), since = 1 / st.rate - t.cd;
  let h = .82 + Math.sin(now * 2 + t.id) * .03;
  if (t.state === 'ready' && since >= 0 && since < .35) h = .6 + since / .35 * .22;
  const by = y - s * h;
  ctx.globalAlpha = .35 + .15 * Math.sin(now * 3 + t.id);
  glow(x, by, s * .28, col, 'rgba(255,171,64,0)'); ctx.globalAlpha = 1;
  ctx.drawImage(boulderSprite(s, col, t.et, t.evo), x - s * .23, by - s * .2, s * .46, s * .4);
}

// --- 금광: 흙 언덕 + 나무 갱도 입구 + 금이 가득한 수레 ---
function mineBack(c, s, lv, evo, et, acc) {
  stoneBase(c, s, lv, ['#7a6650', '#957d62']);
  const lw = Math.max(1, s * .035); c.lineWidth = lw; c.strokeStyle = TOL;
  c.beginPath(); c.moveTo(-s * .4, s * .06); c.quadraticCurveTo(-s * .34, -s * .56, 0, -s * .58); c.quadraticCurveTo(s * .34, -s * .56, s * .4, s * .06); c.closePath();
  c.fillStyle = '#6d5136'; c.fill(); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.1)'; c.beginPath(); c.ellipse(-s * .14, -s * .38, s * .1, s * .05, -.4, 0, 7); c.fill();
  c.beginPath(); c.moveTo(-s * .17, s * .06); c.lineTo(-s * .17, -s * .2); c.arc(0, -s * .2, s * .17, Math.PI, 0); c.lineTo(s * .17, s * .06); c.closePath(); c.fillStyle = '#1a120b'; c.fill();
  c.fillStyle = '#a1783f';
  rrc(c, -s * .24, -s * .25, s * .07, s * .32, s * .01); c.fill(); c.stroke();
  rrc(c, s * .17, -s * .25, s * .07, s * .32, s * .01); c.fill(); c.stroke();
  rrc(c, -s * .28, -s * .34, s * .56, s * .09, s * .01); c.fill(); c.stroke();
  if (lv >= 2) { c.fillStyle = et >= 2 ? '#ffd54f' : '#90a4ae'; c.fillRect(-s * .27, -s * .3, s * .54, s * .025); }
  c.fillStyle = evo === 1 ? '#69f0ae' : '#ffd54f';
  for (const [a, b] of [[-.28, -.18], [.3, -.24], [-.12, -.46], [.13, -.48], [.02, -.53]]) { c.beginPath(); c.arc(s * a, s * b, s * .028, 0, 7); c.fill(); }
  towerFlag(c, s, lv, evo, et, acc, .34, -.36);
}
function mineFront(c, s, lv, evo, et, acc) {
  const lw = Math.max(1, s * .03); c.lineWidth = lw; c.strokeStyle = TOL;
  const gold = et >= 2 ? '#fff176' : evo === 1 ? '#80deea' : '#ffca28';
  c.fillStyle = gold;
  for (const [a, b, r] of [[-.09, .1, .08], [.06, .09, .08], [-.01, .05, .07]]) { c.beginPath(); c.arc(s * a, s * b, s * r, 0, 7); c.fill(); c.stroke(); }
  c.beginPath(); c.moveTo(-s * .2, s * .11); c.lineTo(s * .2, s * .11); c.lineTo(s * .16, s * .27); c.lineTo(-s * .16, s * .27); c.closePath();
  c.fillStyle = '#5d6d75'; c.fill(); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.2)'; c.fillRect(-s * .17, s * .14, s * .34, s * .03);
  c.fillStyle = '#263238'; for (const sx of [-1, 1]) { c.beginPath(); c.arc(s * sx * .1, s * .29, s * .05, 0, 7); c.fill(); c.stroke(); }
}
function mineLive(t, x, y, s, P, now) {
  const ph = (now * 1.1 + t.id * .37) % 1;
  if (ph > .5) return;
  const k = Math.sin(ph / .5 * Math.PI), sx = x + s * ((t.id % 3) - 1) * .08, sy = y + s * .04, r = s * .11 * k;
  ctx.fillStyle = '#fff'; ctx.beginPath();
  ctx.moveTo(sx, sy - r); ctx.lineTo(sx + r * .25, sy - r * .25); ctx.lineTo(sx + r, sy); ctx.lineTo(sx + r * .25, sy + r * .25);
  ctx.lineTo(sx, sy + r); ctx.lineTo(sx - r * .25, sy + r * .25); ctx.lineTo(sx - r, sy); ctx.lineTo(sx - r * .25, sy - r * .25); ctx.closePath(); ctx.fill();
}

// --- 깃발탑: 방패 받침 + 높은 깃대, 큰 깃발이 펄럭임 ---
function flagBack(c, s, lv, evo, et, acc) {
  stoneBase(c, s, lv);
  const lw = Math.max(1, s * .035); c.lineWidth = lw; c.strokeStyle = TOL;
  rrc(c, -s * .22, -s * .18, s * .44, s * .22, s * .05); c.fillStyle = lv >= 2 ? '#b5ab9b' : '#a39887'; c.fill(); c.stroke();
  c.beginPath(); c.moveTo(-s * .1, -s * .15); c.lineTo(s * .1, -s * .15); c.lineTo(s * .1, -s * .06); c.quadraticCurveTo(s * .08, s * .02, 0, s * .04); c.quadraticCurveTo(-s * .08, s * .02, -s * .1, -s * .06); c.closePath();
  c.fillStyle = et >= 2 ? '#ffd54f' : evo >= 0 ? acc : '#e53935'; c.fill(); c.stroke();
  c.strokeStyle = TOL; c.lineWidth = s * .075; c.beginPath(); c.moveTo(0, -s * .16); c.lineTo(0, -s * .9); c.stroke();
  c.strokeStyle = et >= 2 ? '#ffd54f' : '#a1785a'; c.lineWidth = s * .04; c.stroke();
  if (lv >= 3 || evo >= 0) { c.strokeStyle = '#90a4ae'; c.lineWidth = s * .03; for (const yy of [-.3, -.45]) { c.beginPath(); c.moveTo(-s * .04, s * yy); c.lineTo(s * .04, s * yy); c.stroke(); } }
  c.lineWidth = lw; c.strokeStyle = TOL; c.beginPath(); c.arc(0, -s * .93, s * .055, 0, 7); c.fillStyle = '#ffd54f'; c.fill(); c.stroke();
}
function flagLive(t, x, y, s, P, now) {
  const col = t.et >= 2 ? '#ffd54f' : t.evo >= 0 ? P.acc : '#e53935';
  const ev = t.evo, px = x + s * .02, top = y - s * .87, hgt = s * (.3 + t.lv * .02), w = s * (.42 + t.lv * .03), ph = now * 5 + t.id, A = s * .05;
  const wy = q => Math.sin(ph - q * 3) * A * q;
  let ex, ey;
  ctx.lineWidth = Math.max(1, s * .03); ctx.strokeStyle = TOL; ctx.lineJoin = 'round';
  if (ev === 2) {
    // 지휘 깃발: 가로대에 매달린 세로 깃발
    const bw = w * .62, bh = hgt * 1.5, sw = q => Math.sin(ph * .8 - q * 2.5) * s * .03 * q, x0 = px + s * .02;
    ctx.lineWidth = Math.max(2, s * .045); ctx.beginPath(); ctx.moveTo(px - s * .03, top); ctx.lineTo(x0 + bw + s * .04, top); ctx.stroke();
    ctx.lineWidth = Math.max(1, s * .03); ctx.beginPath(); ctx.moveTo(x0, top);
    for (let i = 1; i <= 6; i++) { const q = i / 6; ctx.lineTo(x0 + sw(q), top + bh * .82 * q); }
    ctx.lineTo(x0 + bw / 2 + sw(1), top + bh);
    for (let i = 6; i >= 0; i--) { const q = i / 6; ctx.lineTo(x0 + bw + sw(q), top + bh * .82 * q); }
    ex = x0 + bw / 2 + sw(.4); ey = top + bh * .38;
  } else if (ev === 1) {
    // 질풍 깃발: 길게 나부끼는 삼각 깃발
    const L = w * 1.3; ctx.beginPath(); ctx.moveTo(px, top);
    for (let i = 1; i <= 8; i++) { const q = i / 8; ctx.lineTo(px + L * q, top + hgt * .5 * q + wy(q) * 1.4); }
    for (let i = 7; i >= 0; i--) { const q = i / 8; ctx.lineTo(px + L * q, top + hgt - hgt * .5 * q + wy(q) * 1.4); }
    ex = px + L * .28; ey = top + hgt / 2 + wy(.28) * 1.4;
  } else {
    // 기본 사각, 전쟁 깃발은 끝이 제비꼬리
    ctx.beginPath(); ctx.moveTo(px, top);
    for (let i = 1; i <= 6; i++) { const q = i / 6; ctx.lineTo(px + w * q, top + wy(q)); }
    if (ev === 0) ctx.lineTo(px + w * .72, top + hgt / 2 + wy(.72));
    for (let i = 6; i >= 0; i--) { const q = i / 6; ctx.lineTo(px + w * q, top + hgt + wy(q) - q * s * .03); }
    ex = px + w * .4; ey = top + hgt / 2 + wy(.4);
  }
  ctx.closePath(); ctx.fillStyle = col; ctx.fill();
  ctx.save(); ctx.clip(); ctx.fillStyle = 'rgba(255,240,200,.35)'; ctx.fillRect(px, top - s * .1, s * .07, s * .8);
  ctx.fillStyle = 'rgba(42,20,112,.22)'; ctx.fillRect(px, top + hgt * .62, s * .8, s * .6); ctx.restore(); ctx.stroke();
  ctx.fillStyle = t.et >= 2 ? '#c62828' : '#fff'; ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = s * (i % 2 ? .03 : .07); ctx.lineTo(ex + Math.cos(a) * r, ey + Math.sin(a) * r); }
  ctx.closePath(); ctx.fill();
}


// 진화 3갈래를 색뿐 아니라 모양으로도 구분 (ly 0: 탑 뒤에, 1: 탑 위에 그림)
const EVD = {
  arrow(c, s, evo, et, acc, ly) {
    if (!ly) return;
    const S = v => v * s, lw = Math.max(1, s * .03); c.lineWidth = lw; c.strokeStyle = TOL;
    if (evo === 0) { // 연사: 양옆 화살통
      for (const sx of [-1, 1]) {
        const x = S(sx * .47);
        for (const dx of [-.03, 0, .03]) {
          c.strokeStyle = TOL; c.beginPath(); c.moveTo(x + S(dx), S(-.6)); c.lineTo(x + S(dx * 1.6), S(-.76)); c.stroke();
          c.fillStyle = et >= 2 ? '#ffd54f' : acc; c.beginPath(); c.moveTo(x + S(dx * 1.6), S(-.8)); c.lineTo(x + S(dx * 1.6 - .028), S(-.72)); c.lineTo(x + S(dx * 1.6 + .028), S(-.72)); c.closePath(); c.fill(); c.stroke();
        }
        rrc(c, x - S(.065), S(-.64), S(.13), S(.3), S(.04)); c.fillStyle = '#8d5a2b'; c.fill(); c.stroke();
        c.fillStyle = et >= 2 ? '#ffd54f' : '#d7b07a'; c.fillRect(x - S(.06), S(-.52), S(.12), S(.035));
      }
    } else if (evo === 1) { // 저격: 망원경 기둥 + 과녁 무늬
      c.lineWidth = S(.05); c.beginPath(); c.moveTo(S(-.36), S(-.58)); c.lineTo(S(-.36), S(-.88)); c.stroke(); c.lineWidth = lw;
      c.save(); c.translate(S(-.36), S(-.9)); c.rotate(-.5);
      rrc(c, S(-.12), S(-.045), S(.24), S(.09), S(.03)); c.fillStyle = et >= 2 ? '#ffd54f' : '#546e7a'; c.fill(); c.stroke();
      c.beginPath(); c.arc(S(.13), 0, S(.055), 0, 7); c.fillStyle = '#4fc3f7'; c.fill(); c.stroke();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(S(.115), S(-.02), S(.018), 0, 7); c.fill(); c.restore();
      for (const [r, col] of [[.11, '#fafafa'], [.075, acc], [.035, '#fafafa']]) { c.beginPath(); c.arc(0, S(-.08), S(r), 0, 7); c.fillStyle = col; c.fill(); c.stroke(); }
    } else { // 파쇄: 양옆 큰 도끼날
      for (const sx of [-1, 1]) {
        c.lineWidth = S(.045); c.strokeStyle = TOL; c.beginPath(); c.moveTo(S(sx * .36), S(-.5)); c.lineTo(S(sx * .5), S(-.5)); c.stroke(); c.lineWidth = lw;
        c.beginPath(); c.moveTo(S(sx * .45), S(-.68)); c.quadraticCurveTo(S(sx * .68), S(-.5), S(sx * .45), S(-.32)); c.quadraticCurveTo(S(sx * .54), S(-.5), S(sx * .45), S(-.68)); c.closePath();
        c.fillStyle = et >= 2 ? '#ffe082' : '#cfd8dc'; c.fill(); c.stroke();
        c.strokeStyle = acc; c.lineWidth = Math.max(1, s * .025); c.beginPath(); c.moveTo(S(sx * .5), S(-.61)); c.quadraticCurveTo(S(sx * .63), S(-.5), S(sx * .5), S(-.39)); c.stroke();
        c.strokeStyle = TOL; c.lineWidth = lw;
      }
    }
  },
  cannon(c, s, evo, et, acc, ly) {
    const S = v => v * s, lw = Math.max(1, s * .03); c.lineWidth = lw; c.strokeStyle = TOL;
    if (evo === 1 && !ly) { // 화염: 뒤쪽 연료통 2개
      for (const sx of [-1, 1]) {
        const x = sx * .41;
        rrc(c, S(x - .075), S(-.5), S(.15), S(.5), S(.07)); c.fillStyle = et >= 2 ? '#ffca28' : '#e53935'; c.fill(); c.stroke();
        c.fillStyle = '#ffeb3b'; c.fillRect(S(x - .07), S(-.3), S(.14), S(.04));
        c.fillStyle = 'rgba(255,255,255,.45)'; c.fillRect(S(x - .05), S(-.46), S(.025), S(.3));
        rrc(c, S(x - .035), S(-.56), S(.07), S(.07), S(.015)); c.fillStyle = '#455a64'; c.fill(); c.stroke();
      }
      return;
    }
    if (!ly) return;
    if (evo === 0) { // 박격포: 포탄 더미
      for (const [a, b] of [[-.35, .28], [-.21, .28], [-.28, .17]]) {
        c.beginPath(); c.arc(S(a), S(b), S(.07), 0, 7); c.fillStyle = '#37474f'; c.fill(); c.stroke();
        c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.arc(S(a - .022), S(b - .022), S(.02), 0, 7); c.fill();
      }
    } else if (evo === 1) { // 화염: 불꽃 문양
      c.fillStyle = '#ff7043'; c.beginPath(); c.moveTo(0, S(.04)); c.quadraticCurveTo(S(-.12), S(-.04), S(-.03), S(-.2)); c.quadraticCurveTo(0, S(-.1), S(.06), S(-.14)); c.quadraticCurveTo(S(.12), S(-.03), 0, S(.04)); c.closePath(); c.fill(); c.stroke();
      c.fillStyle = '#ffeb3b'; c.beginPath(); c.ellipse(0, S(-.02), S(.03), S(.045), 0, 0, 7); c.fill();
    } else { // 충격: 전기 고리 + 안테나 2개
      c.lineWidth = S(.075); c.beginPath(); c.ellipse(0, S(-.06), S(.43), S(.12), 0, 0, Math.PI); c.stroke();
      c.strokeStyle = '#4dd0e1'; c.lineWidth = S(.04); c.stroke(); c.strokeStyle = TOL;
      for (const sx of [-1, 1]) {
        c.lineWidth = S(.045); c.beginPath(); c.moveTo(S(sx * .3), S(-.38)); c.lineTo(S(sx * .34), S(-.6)); c.stroke(); c.lineWidth = lw;
        c.beginPath(); c.arc(S(sx * .34), S(-.63), S(.05), 0, 7); c.fillStyle = et >= 2 ? '#ffd54f' : '#80deea'; c.fill(); c.stroke();
      }
    }
  },
  frost(c, s, evo, et, acc, ly) {
    const S = v => v * s, lw = Math.max(1, s * .03); c.lineWidth = lw; c.strokeStyle = TOL;
    if (evo === 2 && !ly) { // 저주: 양옆 보라 수정 기둥
      for (const sx of [-1, 1]) {
        const x = S(sx * .32);
        c.beginPath(); c.moveTo(x - S(.07), S(.04)); c.lineTo(x - S(.06), S(-.32)); c.lineTo(x, S(-.46)); c.lineTo(x + S(.06), S(-.32)); c.lineTo(x + S(.07), S(.04)); c.closePath();
        c.fillStyle = et >= 2 ? '#ffe082' : '#7e57c2'; c.fill(); c.stroke();
        c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.moveTo(x - S(.05), S(-.3)); c.lineTo(x, S(-.42)); c.lineTo(x - S(.01), S(-.05)); c.closePath(); c.fill();
        c.strokeStyle = '#f3e5f5'; c.beginPath(); c.moveTo(x, S(-.26)); c.lineTo(x, S(-.1)); c.moveTo(x - S(.03), S(-.21)); c.lineTo(x + S(.03), S(-.16)); c.stroke(); c.strokeStyle = TOL;
      }
      return;
    }
    if (!ly) return;
    if (evo === 0) { // 눈보라: 꼭대기 눈구름
      c.fillStyle = '#ffffff';
      for (const [a, b, r] of [[-.25, -.43, .075], [-.13, -.49, .07], [.13, -.49, .07], [.25, -.43, .075]]) { c.beginPath(); c.arc(S(a), S(b), S(r), 0, 7); c.fill(); c.stroke(); }
      c.beginPath(); for (const [a, b] of [[-.42, -.58], [.4, -.64], [-.34, -.76], [.33, -.82]]) { c.moveTo(S(a + .022), S(b)); c.arc(S(a), S(b), S(.022), 0, 7); } c.fill();
    } else if (evo === 1) { // 얼음 송곳: 테두리에서 솟은 얼음 가시
      for (const [a, h, w] of [[-.24, .22, .05], [-.12, .3, .045], [.12, .3, .045], [.24, .22, .05]]) {
        const tip = a + (a < 0 ? -.03 : .03);
        c.beginPath(); c.moveTo(S(a - w), S(-.38)); c.lineTo(S(tip), S(-.38 - h)); c.lineTo(S(a + w), S(-.38)); c.closePath(); c.fillStyle = et >= 2 ? '#fff8e1' : '#b3e5fc'; c.fill(); c.stroke();
        c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.moveTo(S(a - w * .5), S(-.39)); c.lineTo(S(tip), S(-.38 - h * .9)); c.lineTo(S(a), S(-.39)); c.closePath(); c.fill();
      }
    }
  },
  magic(c, s, evo, et, acc, ly) {
    if (!ly || evo !== 0) return;
    const S = v => v * s; c.lineWidth = Math.max(1, s * .03); c.strokeStyle = TOL; c.fillStyle = et >= 2 ? '#ffd54f' : acc;
    for (const sx of [-1, 1]) { // 번개 마법: 지붕 양옆 번개 가시
      c.beginPath(); [[.18, -.55], [.37, -.63], [.3, -.66], [.47, -.79], [.23, -.68], [.29, -.65], [.15, -.6]].forEach(([a, b], i) => i ? c.lineTo(S(a * sx), S(b)) : c.moveTo(S(a * sx), S(b))); c.closePath(); c.fill(); c.stroke();
    }
  },
  poison(c, s, evo, et, acc, ly) {
    const S = v => v * s, lw = Math.max(1, s * .03); c.lineWidth = lw; c.strokeStyle = TOL;
    if (evo === 0 && !ly) { // 역병: 뒤쪽 굴뚝 2개 + 독 연기
      for (const sx of [-1, 1]) {
        rrc(c, S(sx * .27 - .05), S(-.64), S(.1), S(.48), S(.02)); c.fillStyle = '#546e7a'; c.fill(); c.stroke();
        rrc(c, S(sx * .27 - .07), S(-.68), S(.14), S(.06), S(.02)); c.fillStyle = '#37474f'; c.fill(); c.stroke();
        c.fillStyle = et >= 2 ? '#ffe082' : acc; for (const [a, b, r] of [[0, -.77, .055], [sx * .05, -.84, .042]]) { c.beginPath(); c.arc(S(sx * .27 + a), S(b), S(r), 0, 7); c.fill(); c.stroke(); }
      }
      return;
    }
    if (!ly) return;
    if (evo === 1) { // 맹독: 솥을 감고 고개를 든 뱀
      const path = () => { c.beginPath(); c.moveTo(S(-.3), S(-.02)); c.quadraticCurveTo(S(.1), S(.1), S(.36), S(-.08)); c.quadraticCurveTo(S(.48), S(-.28), S(.3), S(-.42)); c.quadraticCurveTo(S(.22), S(-.5), S(.28), S(-.57)); };
      c.lineWidth = S(.11); path(); c.stroke(); c.lineWidth = S(.07); c.strokeStyle = et >= 2 ? '#ffd54f' : acc; path(); c.stroke();
      c.setLineDash([S(.03), S(.05)]); c.strokeStyle = 'rgba(20,60,20,.5)'; c.lineWidth = S(.03); path(); c.stroke(); c.setLineDash([]);
      c.lineWidth = lw; c.strokeStyle = TOL; c.beginPath(); c.ellipse(S(.3), S(-.62), S(.09), S(.065), -.3, 0, 7); c.fillStyle = et >= 2 ? '#ffd54f' : acc; c.fill(); c.stroke();
      c.fillStyle = '#ffeb3b'; c.beginPath(); c.arc(S(.33), S(-.645), S(.02), 0, 7); c.fill();
      c.strokeStyle = '#e53935'; c.beginPath(); c.moveTo(S(.38), S(-.6)); c.lineTo(S(.45), S(-.58)); c.lineTo(S(.48), S(-.61)); c.moveTo(S(.45), S(-.58)); c.lineTo(S(.48), S(-.55)); c.stroke();
    } else if (evo === 2) { // 마비독: 거미줄 + 매달린 거미
      const cx = S(-.18), cy = S(-.2); c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = Math.max(1, s * .016);
      c.beginPath(); for (let i = 0; i < 6; i++) { const a = i * 1.047 + .3; c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * S(.2), cy + Math.sin(a) * S(.17)); } c.stroke();
      for (const r of [.07, .14]) { c.beginPath(); for (let i = 0; i <= 6; i++) { const a = i * 1.047 + .3; c.lineTo(cx + Math.cos(a) * S(r), cy + Math.sin(a) * S(r * .85)); } c.stroke(); }
      c.beginPath(); c.moveTo(S(.3), S(-.4)); c.lineTo(S(.3), S(-.12)); c.stroke();
      c.strokeStyle = TOL; c.lineWidth = Math.max(1, s * .022); c.beginPath(); for (const sx of [-1, 1]) for (const k of [-1, 0, 1]) { c.moveTo(S(.3), S(-.08)); c.lineTo(S(.3 + sx * .08), S(-.08 + k * .045)); } c.stroke();
      c.lineWidth = lw; c.fillStyle = et >= 2 ? '#ffd54f' : '#4a148c'; c.beginPath(); c.arc(S(.3), S(-.08), S(.048), 0, 7); c.fill(); c.stroke();
      c.fillStyle = acc; c.beginPath(); c.arc(S(.3), S(-.08), S(.017), 0, 7); c.fill();
    }
  },
  lightning(c, s, evo, et, acc, ly) {
    if (!ly) return;
    const S = v => v * s, lw = Math.max(1, s * .03); c.lineWidth = lw; c.strokeStyle = TOL;
    if (evo === 0) { // 낙뢰 폭풍: 양옆 작은 피뢰침
      for (const sx of [-1, 1]) {
        c.lineWidth = S(.05); c.strokeStyle = TOL; c.beginPath(); c.moveTo(S(sx * .19), S(-.48)); c.lineTo(S(sx * .24), S(-.68)); c.stroke();
        c.lineWidth = S(.022); c.strokeStyle = et >= 2 ? '#ffd54f' : '#cfd8dc'; c.stroke();
        c.lineWidth = lw; c.strokeStyle = TOL; c.beginPath(); c.arc(S(sx * .24), S(-.7), S(.04), 0, 7); c.fillStyle = acc; c.fill(); c.stroke();
      }
    } else if (evo === 1) { // 심판의 벼락: 삼지창 끝
      const tri = () => { c.beginPath(); c.moveTo(S(-.13), S(-.84)); c.lineTo(S(-.13), S(-.66)); c.quadraticCurveTo(S(-.13), S(-.6), 0, S(-.6)); c.quadraticCurveTo(S(.13), S(-.6), S(.13), S(-.66)); c.lineTo(S(.13), S(-.84)); c.moveTo(0, S(-.6)); c.lineTo(0, S(-.88)); };
      c.lineWidth = S(.07); tri(); c.stroke(); c.lineWidth = S(.035); c.strokeStyle = et >= 2 ? '#ffd54f' : '#eceff1'; tri(); c.stroke();
      c.lineWidth = Math.max(1, s * .025); c.strokeStyle = TOL; c.fillStyle = et >= 2 ? '#ffd54f' : '#eceff1';
      for (const xx of [-.13, 0, .13]) { const ty = xx ? -.84 : -.88; c.beginPath(); c.moveTo(S(xx - .04), S(ty)); c.lineTo(S(xx), S(ty - .08)); c.lineTo(S(xx + .04), S(ty)); c.closePath(); c.fill(); c.stroke(); }
    } else { // 감전: 꼭대기 전기 구슬 + 양옆 전지
      c.beginPath(); c.arc(0, S(-.74), S(.08), 0, 7); c.fillStyle = et >= 2 ? '#ffd54f' : '#80deea'; c.fill(); c.stroke();
      c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.arc(S(-.025), S(-.765), S(.025), 0, 7); c.fill();
      for (const sx of [-1, 1]) {
        rrc(c, S(sx * .3 - .06), S(-.36), S(.12), S(.26), S(.03)); c.fillStyle = '#26a69a'; c.fill(); c.stroke();
        rrc(c, S(sx * .3 - .03), S(-.4), S(.06), S(.05), S(.01)); c.fillStyle = '#eceff1'; c.fill(); c.stroke();
        c.fillStyle = et >= 2 ? '#ffd54f' : acc; c.fillRect(S(sx * .3 - .05), S(-.2), S(.1), S(.035));
      }
    }
  },
  mine(c, s, evo, et, acc, ly) {
    if (!ly) return;
    const S = v => v * s, lw = Math.max(1, s * .03); c.lineWidth = lw; c.strokeStyle = TOL;
    if (evo === 0) { // 금맥: 언덕 위 곡괭이 두 자루
      for (const sx of [-1, 1]) {
        c.save(); c.translate(0, S(-.62)); c.rotate(sx * .6);
        c.lineWidth = S(.05); c.strokeStyle = TOL; c.beginPath(); c.moveTo(0, S(.14)); c.lineTo(0, S(-.13)); c.stroke();
        c.lineWidth = S(.025); c.strokeStyle = '#a1785a'; c.stroke();
        c.lineWidth = Math.max(1, s * .025); c.strokeStyle = TOL; c.beginPath(); c.moveTo(S(-.13), S(-.08)); c.quadraticCurveTo(0, S(-.21), S(.13), S(-.08)); c.quadraticCurveTo(0, S(-.14), S(-.13), S(-.08)); c.closePath();
        c.fillStyle = et >= 2 ? '#ffd54f' : '#b0bec5'; c.fill(); c.stroke(); c.restore();
      }
    } else if (evo === 1) { // 행운: 네잎클로버 표지판
      c.lineWidth = S(.04); c.beginPath(); c.moveTo(S(.37), S(.06)); c.lineTo(S(.37), S(-.32)); c.stroke(); c.lineWidth = lw;
      c.beginPath(); c.arc(S(.37), S(-.43), S(.12), 0, 7); c.fillStyle = '#fff8e1'; c.fill(); c.stroke();
      c.fillStyle = et >= 2 ? '#ffd54f' : '#2e7d32'; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .78; c.beginPath(); c.arc(S(.37) + Math.cos(a) * S(.045), S(-.43) + Math.sin(a) * S(.045), S(.042), 0, 7); c.fill(); }
    } else { // 현상금: 수배 전단 게시판
      c.lineWidth = S(.04); c.beginPath(); c.moveTo(S(.37), S(.06)); c.lineTo(S(.37), S(-.3)); c.stroke(); c.lineWidth = lw;
      c.save(); c.translate(S(.37), S(-.42)); c.rotate(.08);
      rrc(c, S(-.11), S(-.13), S(.22), S(.26), S(.02)); c.fillStyle = '#f3dfb3'; c.fill(); c.stroke();
      c.fillStyle = '#8d2a1a'; c.fillRect(S(-.08), S(-.1), S(.16), S(.04));
      c.fillStyle = '#5d4037'; c.beginPath(); c.arc(0, S(.01), S(.045), 0, 7); c.fill();
      c.fillStyle = et >= 2 ? '#ffd54f' : '#c62828'; c.fillRect(S(-.07), S(.07), S(.14), S(.03)); c.restore();
    }
  },
};
// --- 태초 변기탑: 금 받침 위 황금 테 변기, 뚜껑 위 왕관, 변기 안에서 눈 달린 똥이 들썩들썩, 파리가 빙빙 ---
const POO = { d: '#6b3f1d', m: '#8d5a2b', l: '#b27c46', ln: '#3a200c' };
function toiletBack(c, s, lv, evo, et, acc) {
  stoneBase(c, s, 3, ['#b8862b', '#d9ab3f']);
  const S = v => v * s, lw = Math.max(1, s * .035); c.lineWidth = lw; c.strokeStyle = TOL;
  // 물탱크
  rrc(c, S(-.27), S(-.98), S(.54), S(.46), S(.07)); c.fillStyle = '#fbfbf7'; c.fill(); c.stroke();
  c.fillStyle = 'rgba(120,130,170,.18)'; c.fillRect(S(.13), S(-.94), S(.12), S(.4));
  rrc(c, S(-.3), S(-1.03), S(.6), S(.09), S(.04)); c.fillStyle = '#ffca28'; c.fill(); c.stroke();
  // 물 내리는 손잡이 (금)
  c.lineWidth = S(.05); c.beginPath(); c.moveTo(S(-.22), S(-.84)); c.lineTo(S(-.36), S(-.8)); c.stroke();
  c.lineWidth = S(.025); c.strokeStyle = '#ffe082'; c.stroke(); c.lineWidth = lw; c.strokeStyle = TOL;
  c.fillStyle = '#ffca28'; c.beginPath(); c.arc(S(-.22), S(-.84), S(.035), 0, 7); c.fill(); c.stroke();
  // 탱크 위 작은 왕관 (태초)
  c.beginPath(); c.moveTo(S(-.12), S(-1.03)); c.lineTo(S(-.13), S(-1.13)); c.lineTo(S(-.06), S(-1.07)); c.lineTo(0, S(-1.15)); c.lineTo(S(.06), S(-1.07)); c.lineTo(S(.13), S(-1.13)); c.lineTo(S(.12), S(-1.03)); c.closePath();
  c.fillStyle = '#ffd54f'; c.fill(); c.stroke();
  c.fillStyle = '#e53935'; c.beginPath(); c.arc(0, S(-1.06), S(.02), 0, 7); c.fill();
  // 열린 뚜껑 (금색, 탱크 앞에 세워짐)
  c.beginPath(); c.moveTo(S(-.25), S(-.42)); c.quadraticCurveTo(S(-.29), S(-.86), 0, S(-.88)); c.quadraticCurveTo(S(.29), S(-.86), S(.25), S(-.42)); c.closePath();
  c.fillStyle = '#ffc107'; c.fill(); c.stroke();
  c.beginPath(); c.moveTo(S(-.17), S(-.46)); c.quadraticCurveTo(S(-.2), S(-.78), 0, S(-.79)); c.quadraticCurveTo(S(.2), S(-.78), S(.17), S(-.46)); c.closePath();
  c.fillStyle = '#ffe082'; c.fill();
  c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.ellipse(S(-.09), S(-.7), S(.04), S(.08), .3, 0, 7); c.fill();
  // 변기 테두리 (뒤쪽 반) + 안의 물
  c.beginPath(); c.ellipse(0, S(-.3), S(.37), S(.15), 0, 0, 7); c.fillStyle = '#fbfbf7'; c.fill(); c.stroke();
  c.beginPath(); c.ellipse(0, S(-.29), S(.29), S(.1), 0, 0, 7); c.fillStyle = '#4db6ac'; c.fill();
  c.fillStyle = 'rgba(255,255,255,.45)'; c.beginPath(); c.ellipse(S(-.12), S(-.31), S(.08), S(.025), 0, 0, 7); c.fill();
}
function toiletFront(c, s) {
  const S = v => v * s, lw = Math.max(1, s * .035); c.lineWidth = lw; c.strokeStyle = TOL;
  // 변기 몸통 (앞쪽 반) + 금 띠
  c.beginPath(); c.moveTo(S(-.37), S(-.3)); c.ellipse(0, S(-.3), S(.37), S(.15), 0, Math.PI, 0, true);
  c.quadraticCurveTo(S(.34), S(-.05), S(.18), S(.04)); c.lineTo(S(.22), S(.12)); c.lineTo(S(-.22), S(.12)); c.lineTo(S(-.18), S(.04)); c.quadraticCurveTo(S(-.34), S(-.05), S(-.37), S(-.3)); c.closePath();
  c.fillStyle = '#fbfbf7'; c.fill(); c.stroke();
  c.save(); c.clip(); c.fillStyle = 'rgba(110,120,170,.2)'; c.fillRect(S(.08), S(-.3), S(.35), S(.5)); c.restore();
  c.beginPath(); c.ellipse(0, S(-.3), S(.37), S(.15), 0, 0, Math.PI); c.lineWidth = S(.07); c.strokeStyle = TOL; c.stroke();
  c.lineWidth = S(.04); c.strokeStyle = '#ffca28'; c.stroke(); c.lineWidth = lw; c.strokeStyle = TOL;
  rrc(c, S(-.25), S(.08), S(.5), S(.08), S(.03)); c.fillStyle = '#ffca28'; c.fill(); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.7)'; c.beginPath(); c.ellipse(S(-.2), S(-.12), S(.04), S(.09), .5, 0, 7); c.fill();
}
// 똥 (눈 달린 소프트아이스크림 모양): 그림 하나를 미리 그려 두고 씀. face 0 웃음, 1 놀람(날아갈 때)
function pooSprite(sz, face) {
  const w = Math.ceil(sz * 1.25), h = Math.ceil(sz * 1.25);
  return cached(`poo|${Math.round(sz)}|${face}`, w, h, c => {
    const S = v => v * sz; c.translate(w / 2, h * .58);
    c.lineWidth = Math.max(1, sz * .07); c.strokeStyle = POO.ln;
    const blob = (y, rx, ry, col) => { c.beginPath(); c.ellipse(0, S(y), S(rx), S(ry), 0, 0, 7); c.fillStyle = col; c.fill(); c.stroke(); };
    blob(.22, .48, .2, POO.d); blob(.02, .38, .18, POO.m); blob(-.17, .27, .15, POO.m);
    c.beginPath(); c.moveTo(S(-.13), S(-.27)); c.quadraticCurveTo(S(-.05), S(-.5), S(.1), S(-.44)); c.quadraticCurveTo(S(.02), S(-.38), S(.08), S(-.28)); c.closePath(); c.fillStyle = POO.m; c.fill(); c.stroke();
    c.fillStyle = POO.l; for (const [a, b, r] of [[-.22, .12, .08], [-.18, -.08, .06], [-.1, -.24, .045]]) { c.beginPath(); c.ellipse(S(a), S(b), S(r * 1.4), S(r * .6), -.3, 0, 7); c.fill(); }
    // 눈
    for (const sx of [-1, 1]) { c.fillStyle = '#fff'; c.beginPath(); c.arc(S(sx * .12), S(-.02), S(.1), 0, 7); c.fill(); c.lineWidth = Math.max(1, sz * .04); c.stroke();
      c.fillStyle = '#111'; c.beginPath(); c.arc(S(sx * .12 + .02), S(face ? -.02 : 0), S(face ? .035 : .05), 0, 7); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.arc(S(sx * .12 + .035), S(-.04), S(.018), 0, 7); c.fill(); }
    c.lineWidth = Math.max(1, sz * .05); c.strokeStyle = '#3a200c';
    if (face) { c.fillStyle = '#3a200c'; c.beginPath(); c.ellipse(0, S(.15), S(.05), S(.06), 0, 0, 7); c.fill(); }
    else { c.beginPath(); c.arc(0, S(.1), S(.09), .25, Math.PI - .25); c.stroke(); c.fillStyle = '#ff8a80'; for (const sx of [-1, 1]) { c.globalAlpha = .6; c.beginPath(); c.ellipse(S(sx * .25), S(.08), S(.05), S(.03), 0, 0, 7); c.fill(); } c.globalAlpha = 1; }
  });
}
// 파리 한 마리 (날개 파닥)
function drawFly(x, y, sz, now, seed) {
  const fl = Math.sin(now * 60 + seed * 7) > 0;
  ctx.fillStyle = 'rgba(225,245,255,.85)'; ctx.strokeStyle = 'rgba(40,40,40,.6)'; ctx.lineWidth = 1;
  for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(x + sx * sz * .45, y - sz * (fl ? .55 : .35), sz * .45, sz * (fl ? .28 : .2), sx * (fl ? .8 : .3), 0, 7); ctx.fill(); ctx.stroke(); }
  ctx.fillStyle = '#212121'; ctx.beginPath(); ctx.ellipse(x, y, sz * .45, sz * .32, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#e53935'; ctx.beginPath(); ctx.arc(x - sz * .35, y - sz * .08, sz * .17, 0, 7); ctx.fill();
}
// 냄새 (초록 꼬불 선)
function stink(x, y, h, now, seed, a) {
  ctx.strokeStyle = `rgba(139,195,74,${a})`; ctx.lineWidth = Math.max(1.5, ts * .045); ctx.lineCap = 'round';
  for (let i = 0; i < 2; i++) {
    const q = (now * .7 + i * .5 + seed * .13) % 1, bx = x + (i ? .5 : -.5) * ts * .35, by = y - q * h;
    ctx.globalAlpha = Math.sin(q * Math.PI); ctx.beginPath();
    for (let j = 0; j <= 6; j++) { const yy = by - j * ts * .05; ctx.lineTo(bx + Math.sin(j * 1.2 + now * 4 + i) * ts * .05, yy); }
    ctx.stroke();
  }
  ctx.globalAlpha = 1; ctx.lineCap = 'butt';
}
function toiletLive(t, x, y, s, P, now) {
  // 쏜 직후엔 똥이 쏙 들어갔다가 다시 차오름
  const fill = 1 - Math.min(1, Math.max(0, t.cd) * TOWER.toilet.rate), bob = Math.sin(now * 5 + t.id) * s * .02;
  const sz = s * .52, sp = pooSprite(sz, 0), w = sp.width / dpr, h = sp.height / dpr;
  ctx.drawImage(sp, x - w / 2, y - s * .3 - h * .58 - s * (.0 + .15 * fill) + bob, w, h);
  stink(x, y - s * .5, s * .7, now, t.id, .8);
  for (let i = 0; i < 3; i++) { const a = now * (2.2 + i * .4) + i * 2.1 + t.id; drawFly(x + Math.cos(a) * s * (.42 + i * .05), y - s * (.62 + i * .1) + Math.sin(a * 1.7) * s * .12, s * .07, now, i + t.id); }
}
// ln: 그 탑의 선·외곽선 색 (검정 대신 탑 색에 맞춘 진한 색), top: 탑 키(칸) — 모두 1.3칸 이하
const TW = {
  arrow:  { ln: '#3a1f0b', base: '#c62828', acc: ['#29b6f6', '#ba68c8', '#ff7043'], back: arrowBack,  front: arrowFront,  live: arrowLive,  top: 1.0,  badge: -.66 },
  cannon: { ln: '#1b2733', base: '#c62828', acc: ['#ffb74d', '#ef5350', '#4fc3f7'], back: cannonBack, front: cannonFront, live: cannonLive, top: .8,   badge: -.5 },
  frost:  { ln: '#0b3552', base: '#4fc3f7', acc: ['#e1f5fe', '#29b6f6', '#b388ff'], back: frostBack,  front: frostFront,  live: frostLive,  top: 1.1,  badge: -.45 },
  magic:  { ln: '#2b0f4d', base: '#e040fb', acc: ['#ffee58', '#80deea', '#ff7043'], back: magicBack,  front: null,        live: magicLive,  top: 1.08, badge: -.55 },
  poison: { ln: '#163010', base: '#8bc34a', acc: ['#d4e157', '#00e676', '#ba68c8'], back: poisonBack, front: poisonFront, live: poisonLive, top: .9,   badge: -.5 },
  lightning: { ln: '#1a2238', base: '#ffd54f', acc: ['#b388ff', '#ffffff', '#4dd0e1'], back: lightningBack, front: null, live: lightningLive, top: 1.2, badge: -.6 },
  wind:   { ln: '#0d3834', base: '#26a69a', acc: ['#7e57c2', '#9ccc65', '#78909c'], back: windBack,  front: null,        live: windLive,   top: 1.06, badge: -.5 },
  quake:  { ln: '#3b1a0a', base: '#ffab40', acc: ['#bcaaa4', '#80deea', '#ff3d00'], back: quakeBack, front: null,        live: quakeLive,  top: 1.05, badge: -.45 },
  mine:   { ln: '#3a2608', base: '#ffca28', acc: ['#ffb300', '#00e676', '#8d6e63'], back: mineBack,  front: mineFront,   live: mineLive,   top: .85,  badge: -.45 },
  flag:   { ln: '#3d0b14', base: '#e53935', acc: ['#d32f2f', '#1e88e5', '#8e24aa'], back: flagBack,  front: null,        live: flagLive,   top: .97,  badge: -.5 },
  toilet: { ln: '#3a2a12', base: '#ffca28', acc: ['#ffca28', '#ffca28', '#ffca28'], back: toiletBack, front: toiletFront, live: toiletLive, top: 1.15, badge: -.55 },
};
function towerParts(type, lv, evo, et) {
  const T = TW[type], s = ts, w = s * 1.3, h = s * 1.75, oc = s * 1.2;
  const acc = evo >= 0 ? T.acc[evo] : T.base, E = evo >= 0 ? EVD[type] : null;
  const key = `tw|${type}|${lv}|${evo}|${et}|${Math.round(s * 10)}`;
  const fin = { ol: T.ln, lw: Math.max(.9, s * .032), sh: [w / 2 - s * .45, oc - s * 1.0, w / 2 + s * .45, oc + s * .4] };
  const pre = c => { c.translate(w / 2, oc); TOL = T.ln; DT = { type, lv, evo, et, acc }; };
  const back = cached(key + 'b', w, h, c => { pre(c); if (E) E(c, s, evo, et, acc, 0); T.back(c, s, lv, evo, et, acc); if (E) E(c, s, evo, et, acc, 1); }, fin);
  const front = T.front ? cached(key + 'f', w, h, c => { pre(c); T.front(c, s, lv, evo, et, acc); }, fin) : null;
  TOL = T.ln; DT = null;
  return { back, front, w, h, oc, acc };
}
// 건설·강화 시간 막대 색 (건설: 주황, 강화: 파랑)
const BAR_BUILD = ['#ff8f00', '#ffe082'], BAR_UP = ['#1e88e5', '#80d8ff'];
function drawFancyTower(t, now) {
  const T = TW[t.type], x = X(t.x), y = Y(t.y), s = ts, myth = t.et >= 3, P = towerParts(t.type, t.lv, t.evo, myth ? 2 : t.et);
  const dx = x - P.w / 2, dy = y - P.oc;
  if (t.state === 'build') {
    const p = t.bt / t.btMax;
    ctx.globalAlpha = .3 + p * .5; ctx.drawImage(P.back, dx, dy, P.w, P.h); if (P.front) ctx.drawImage(P.front, dx, dy, P.w, P.h); ctx.globalAlpha = 1;
    ctx.strokeStyle = '#8d6e3f'; ctx.lineWidth = Math.max(2, s * .07);
    ctx.beginPath(); ctx.moveTo(x - s * .34, y + s * .25); ctx.lineTo(x - s * .34, y - s * .62); ctx.moveTo(x + s * .34, y + s * .25); ctx.lineTo(x + s * .34, y - s * .62);
    ctx.moveTo(x - s * .34, y - s * .2); ctx.lineTo(x + s * .34, y - s * .2); ctx.moveTo(x - s * .34, y + s * .15); ctx.lineTo(x + s * .34, y - s * .5); ctx.stroke();
    return;
  }
  if (myth) mythAura(t, x, y, now);
  if (t.awk) awGlow(t, x, y, now);
  ctx.drawImage(P.back, dx, dy, P.w, P.h);
  T.live(t, x, y, s, P, now);
  if (P.front) ctx.drawImage(P.front, dx, dy, P.w, P.h);
  if (myth) mythAura(t, x, y, now, true);
  const evo = t.evo >= 0, n = evo || t.et >= 4 ? 0 : t.lv;
  for (let i = 0; i < n; i++) { ctx.fillStyle = '#ffeb3b'; ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x + (i - (n - 1) / 2) * s * .2, y + s * .27, s * .07, 0, 7); ctx.fill(); ctx.stroke(); }
  if (evo) drawSprite(myth ? '🌟' : t.et >= 2 ? '👑' : '⭐', x - s * .36, y + s * T.badge, s * (myth ? .32 : .26));
  if (t.chip) chipBadge(t, x + s * .34, y + s * .2);
  if (t.state === 'upgrade') {
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.arc(x, y - s * .3, s * .45, 0, 7); ctx.fill();
    drawSprite('🔨', x + Math.sin(now * 12) * s * .05, y - s * .3, s * .38);
  }
}
// 신화 탑: 발밑에서 무지개 빛이 돌고 위로 빛 알갱이가 올라감
const RAINBOW0 = ['#ff5252', '#ffab40', '#ffee58', '#69f0ae', '#40c4ff', '#b388ff'];
const RAINBOW = ['#ff5252', '#ffab40', '#ffee58', '#69f0ae', '#40c4ff', '#b388ff'];
const GOLDPOO = ['#ffd54f', '#8d5a2b', '#fff3c4', '#b27c46', '#ffca28', '#6b3f1d'];   // 태초 변기탑: 금색 + 똥색
function mythAura(t, x, y, now, front) {
  const s = ts, a = now * 1.6 + t.id, RAINBOW = t.et >= 4 ? GOLDPOO : RAINBOW0;
  if (!front) {
    glow(x, y - s * .1, Math.round(s * 1.05), 'rgba(255,255,255,.5)', 'rgba(255,255,255,0)');
    ctx.lineWidth = Math.max(3, s * .1);
    for (let i = 0; i < 6; i++) { ctx.strokeStyle = RAINBOW[i]; ctx.beginPath(); ctx.arc(x, y - s * .02, s * .6, a + i * 1.047, a + i * 1.047 + 1.05); ctx.stroke(); }
    return;
  }
  for (let i = 0; i < 4; i++) {
    const q = (now * .6 + i / 4 + t.id * .17) % 1;
    ctx.globalAlpha = 1 - q; ctx.fillStyle = RAINBOW[(i + t.id) % 6];
    ctx.beginPath(); ctx.arc(x + Math.sin(i * 2.1 + now * 2) * s * .45, y + s * .2 - q * s * 1.2, Math.max(1.8, s * .06), 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
// 각성한 탑: 금빛 테두리가 빛나고 발밑에 빛
function awGlow(t, x, y, now) {
  const a = .55 + Math.sin(now * 4 + t.id) * .3, s = ts;
  glow(x, y - s * .15, Math.round(s * .9), 'rgba(255,214,64,.6)', 'rgba(255,214,64,0)');
  ctx.globalAlpha = a; ctx.strokeStyle = '#ffd740'; ctx.lineWidth = Math.max(2.5, s * .09);
  rr(X(t.c) + 1.5, Y(t.r) + 1.5, s - 3, s - 3, s * .16); ctx.stroke();
  ctx.globalAlpha = a * .45; ctx.lineWidth = Math.max(5, s * .2); ctx.stroke(); ctx.globalAlpha = 1;
  // 반짝이 두 개
  for (let i = 0; i < 2; i++) { const q = (now * .7 + i * .5 + t.id * .13) % 1; ctx.globalAlpha = 1 - q; ctx.fillStyle = '#fffde7'; ctx.beginPath(); ctx.arc(x + (i ? .3 : -.3) * s, y - s * (.2 + q * .9), Math.max(1.5, s * .05), 0, 7); ctx.fill(); }
  ctx.globalAlpha = 1;
}
// 칩 끼운 탑: 오른쪽 아래 작은 보석 (안쪽 색 = 칩 종류, 테두리 색 = 등급, 신화는 무지개)
function chipBadge(t, x, y) {
  const H = L.CHIP[L.CHIPS[t.chip.c]], gr = t.chip.gr, r = ts * .16, w0 = r * 2 + 8;
  const sp = cached('chipb|' + t.chip.c + '|' + gr + '|' + ts, w0, w0, (c, w) => {
    const cx = w / 2, cy = w / 2;
    if (gr === 5) RAINBOW.forEach((col, i) => { c.fillStyle = col; c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, r + 3.5, i * 1.047, (i + 1) * 1.047 + .02); c.fill(); });
    else { c.fillStyle = L.CHIP_GR[gr].col; c.beginPath(); c.arc(cx, cy, r + 3, 0, 7); c.fill(); }
    c.fillStyle = 'rgba(0,0,0,.6)'; c.beginPath(); c.arc(cx, cy, r + .5, 0, 7); c.fill();
    c.fillStyle = H.col; c.beginPath(); c.arc(cx, cy, r - 1, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.arc(cx - r * .35, cy - r * .35, r * .33, 0, 7); c.fill();
  });
  const sz = sp.width / dpr; ctx.drawImage(sp, x - sz / 2, y - sz / 2, sz, sz);
}
// 공사 중인 탑 위에 에너지바처럼 시간 막대 + 남은 초 (탑을 모두 그린 뒤 맨 위에 그림)
function workBar(t) {
  const s = ts, x = X(t.x), top = t.state === 'build' ? .95 : (TW[t.type] ? TW[t.type].top : .6) + .08;
  const w = Math.max(28, s * .92), h = Math.max(8, Math.round(s * .24));
  let y = Y(t.y) - s * top - h;
  y = Math.max(y, hudH + 14);
  // 오른쪽 위 스킬 버튼에 가리면 탑 아래쪽에 그림
  const fs0 = Math.max(10, s * .3);
  if (skRect && x + w / 2 > skRect.x && x - w / 2 < skRect.x + skRect.w && y - fs0 - 3 < skRect.y + skRect.h) y = Y(t.y) + s * .5 + fs0;
  const p = Math.min(1, t.bt / t.btMax), col = t.state === 'build' ? BAR_BUILD : BAR_UP, x0 = x - w / 2;
  ctx.fillStyle = 'rgba(0,0,0,.78)'; rr(x0 - 2, y - 2, w + 4, h + 4, (h + 4) / 2); ctx.fill();
  ctx.fillStyle = '#3a2a18'; rr(x0, y, w, h, h / 2); ctx.fill();
  if (p > 0) {
    const gr = ctx.createLinearGradient(x0, 0, x0 + w, 0); gr.addColorStop(0, col[0]); gr.addColorStop(1, col[1]);
    ctx.fillStyle = gr; rr(x0, y, Math.max(h, w * p), h, h / 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x0 + h / 2, y + 1, Math.max(0, w * p - h), Math.max(1, h * .28));
  }
  ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1; rr(x0 - .5, y - .5, w + 1, h + 1, (h + 1) / 2); ctx.stroke();
  const fs = Math.round(Math.max(10, s * .3));
  ctx.font = `900 ${fs}px system-ui,"Apple SD Gothic Neo",sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  const txt = `${t.state === 'build' ? '🔨' : '⬆'} ${Math.ceil(t.btMax - t.bt)}초`;
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(txt, x, y - 3);
  ctx.fillStyle = t.state === 'build' ? '#ffe082' : '#b3e5fc'; ctx.fillText(txt, x, y - 3);
}

// ---------- 그리기 ----------
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function rangeCircle(x, y, R, ok) {
  if (!(R > 0)) return;
  ctx.beginPath(); ctx.arc(X(x), Y(y), R * ts, 0, 7);
  ctx.fillStyle = ok ? 'rgba(120,200,255,.13)' : 'rgba(255,80,80,.13)'; ctx.fill();
  ctx.setLineDash([6, 5]); ctx.lineWidth = 2; ctx.strokeStyle = ok ? 'rgba(170,225,255,.85)' : 'rgba(255,120,120,.85)'; ctx.stroke(); ctx.setLineDash([]);
}
// 협동: 탑 아래 칸에 주인 색 테두리
// (주인 색 테두리는 한 번 그려 둔 그림을 찍어서 씀)
function ownerMark(t) {
  const col = OWN_COL[t.owner] || '#fff', lw = Math.max(2, ts * .07), w = ts - 4, m = lw / 2 + 1, sz = w + m * 2;
  const s = cached('own|' + col + '|' + ts, sz, sz, c => {
    const r = ts * .16, path = () => { c.beginPath(); c.moveTo(m + r, m); c.arcTo(m + w, m, m + w, m + w, r); c.arcTo(m + w, m + w, m, m + w, r); c.arcTo(m, m + w, m, m, r); c.arcTo(m, m, m + w, m, r); c.closePath(); };
    c.globalAlpha = .3; c.fillStyle = col; path(); c.fill();
    c.globalAlpha = 1; c.strokeStyle = col; c.lineWidth = lw; path(); c.stroke();
  });
  ctx.drawImage(s, X(t.c) + 2 - m, Y(t.r) + 2 - m, sz, sz);
}
// 탑 위 빛 번짐: 매 화면마다 그라데이션을 새로 만들지 않고 한 번 그려 둔 그림을 씀
function glow(x, y, R, col, end) {
  const s = cached('glow|' + col + '|' + end + '|' + R, R * 2, R * 2, c => {
    const gr = c.createRadialGradient(R, R, 1, R, R, R); gr.addColorStop(0, col); gr.addColorStop(1, end);
    c.fillStyle = gr; c.beginPath(); c.arc(R, R, R, 0, 7); c.fill();
  });
  ctx.drawImage(s, x - R, y - R, R * 2, R * 2);
}
function towerIcon(t) { return t.et >= 4 || t.type === 'toilet' ? '🚽' : t.et >= 3 ? L.MYTH[t.type].icon : t.et >= 2 ? EVO[t.type][t.evo].t2.icon : t.evo >= 0 ? EVO[t.type][t.evo].icon : TOWER[t.type].icon; }

function drawTower(t, now) {
  if (TW[t.type]) return drawFancyTower(t, now);
  const x = X(t.x), y = Y(t.y), s = ts, B = TOWER[t.type];
  // 받침
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y + s * .32, s * .4, s * .14, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#7d7468'; rr(x - s * .42, y - s * .36, s * .84, s * .74, s * .14); ctx.fill();
  ctx.fillStyle = '#a39887'; rr(x - s * .42, y - s * .4, s * .84, s * .66, s * .14); ctx.fill();
  if (t.state === 'build') {
    // 공사 중: 나무 비계
    const p = t.bt / t.btMax;
    ctx.strokeStyle = '#8d6e3f'; ctx.lineWidth = Math.max(2, s * .07);
    ctx.beginPath(); ctx.moveTo(x - s * .3, y + s * .2); ctx.lineTo(x - s * .3, y - s * .35); ctx.moveTo(x + s * .3, y + s * .2); ctx.lineTo(x + s * .3, y - s * .35);
    ctx.moveTo(x - s * .3, y - s * .1); ctx.lineTo(x + s * .3, y - s * .1); ctx.moveTo(x - s * .3, y + s * .15); ctx.lineTo(x + s * .3, y - s * .3); ctx.stroke();
    drawSprite(B.icon, x, y - s * .06, s * .5, .25 + p * .5);
    return;
  }
  const evo = t.evo >= 0;
  ctx.fillStyle = evo ? '#ffd54f' : '#e8dcc6'; ctx.beginPath(); ctx.arc(x, y - s * .08, s * .33, 0, 7); ctx.fill();
  ctx.fillStyle = B.color; ctx.beginPath(); ctx.arc(x, y - s * .08, s * .28, 0, 7); ctx.fill();
  // 조준 방향 표시
  if (!B.pulse) {
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = Math.max(2, s * .08); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x + Math.cos(t.ang) * s * .2, y - s * .08 + Math.sin(t.ang) * s * .2); ctx.lineTo(x + Math.cos(t.ang) * s * .38, y - s * .08 + Math.sin(t.ang) * s * .38); ctx.stroke(); ctx.lineCap = 'butt';
  }
  drawSprite(towerIcon(t), x, y - s * .09, s * .42);
  // 레벨 점
  const n = evo ? 0 : t.lv;
  for (let i = 0; i < n; i++) { ctx.fillStyle = '#ffeb3b'; ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x + (i - (n - 1) / 2) * s * .2, y + s * .27, s * .07, 0, 7); ctx.fill(); ctx.stroke(); }
  if (evo) drawSprite(t.et >= 2 ? '👑' : '⭐', x + s * .3, y - s * .36, s * .26);
  if (t.state === 'upgrade') {
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.arc(x, y - s * .08, s * .33, 0, 7); ctx.fill();
    drawSprite('🔨', x + Math.sin(now * 12) * s * .05, y - s * .12, s * .34);
  }
}

function drawEnemy(e, now) {
  const D = ENEMY[e.type], x = X(e.x), y = Y(e.y), r = D.size * ts;
  const bob = Math.sin(now * 10 + e.wob) * ts * .03;
  if (CRE[e.type]) drawCreature(e, x, y, r, bob, now);
  else {
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y + r * .8, r * .9, r * .3, 0, 0, 7); ctx.fill();
  const body = e.hitT > 0 ? '#ffffff' : D.color;
  ctx.fillStyle = body; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = Math.max(1.5, ts * .05);
  if (e.type === 'tank') { rr(x - r, y - r + bob, r * 2, r * 1.9, r * .45); ctx.fill(); ctx.stroke(); }
  else if (e.type === 'fast') { ctx.beginPath(); ctx.ellipse(x, y + bob, r * (e.dx ? 1.25 : .85), r * (e.dx ? .85 : 1.25), 0, 0, 7); ctx.fill(); ctx.stroke(); }
  else { ctx.beginPath(); ctx.arc(x, y + bob, r, 0, 7); ctx.fill(); ctx.stroke(); }
  if (e.boss) {
    ctx.fillStyle = '#ffd54f';
    ctx.beginPath(); ctx.moveTo(x - r * .6, y - r * .7 + bob); ctx.lineTo(x - r * .45, y - r * 1.25 + bob); ctx.lineTo(x - r * .2, y - r * .8 + bob);
    ctx.lineTo(x, y - r * 1.3 + bob); ctx.lineTo(x + r * .2, y - r * .8 + bob); ctx.lineTo(x + r * .45, y - r * 1.25 + bob); ctx.lineTo(x + r * .6, y - r * .7 + bob); ctx.fill();
  }
  // 눈
  const ex = e.dx * r * .35, ey = e.dy * r * .35;
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(x + ex - r * .28, y + ey - r * .15 + bob, r * .22, 0, 7); ctx.arc(x + ex + r * .28, y + ey - r * .15 + bob, r * .22, 0, 7); ctx.fill();
  ctx.fillStyle = e.boss ? '#d50000' : '#111';
  ctx.beginPath(); ctx.arc(x + ex * 1.3 - r * .28, y + ey * 1.3 - r * .15 + bob, r * .11, 0, 7); ctx.arc(x + ex * 1.3 + r * .28, y + ey * 1.3 - r * .15 + bob, r * .11, 0, 7); ctx.fill();
  }
  // 상태
  if (e.slow > 0) { ctx.strokeStyle = 'rgba(130,210,255,.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y + bob, r + 3, 0, 7); ctx.stroke(); }
  if (e.pn > 0) { ctx.fillStyle = '#76ff03'; for (let i = 0; i < Math.min(e.pn, 5); i++) { const a = now * 3 + i * 1.26; ctx.beginPath(); ctx.arc(x + Math.cos(a) * r, y - r * .2 + Math.sin(a) * r * .5, Math.max(1.5, ts * .045), 0, 7); ctx.fill(); } }
  if (e.bt > 0) { ctx.fillStyle = 'rgba(255,120,0,.75)'; ctx.beginPath(); ctx.arc(x + Math.sin(now * 20) * 2, y - r * .9, r * .35, 0, 7); ctx.fill(); }
  if (e.iceT > 0) { ctx.fillStyle = 'rgba(170,225,255,.5)'; ctx.beginPath(); ctx.arc(x, y + bob, r + 2, 0, 7); ctx.fill(); }
  else if (e.stun > 0) drawSprite('💫', x, y - r - ts * .15, ts * .3);
  // 체력바
  const bw = e.boss ? ts * 1.2 : Math.max(ts * .6, r * 2), bh = Math.max(3, ts * (e.boss ? .14 : .1));
  const f = Math.max(0, e.hp / e.max), top = r * (CRE[e.type] ? CRE[e.type].top : 1);
  ctx.fillStyle = 'rgba(0,0,0,.75)'; ctx.fillRect(x - bw / 2 - 1, y - top - bh - 6, bw + 2, bh + 2);
  ctx.fillStyle = f > .6 ? '#66bb6a' : f > .3 ? '#ffca28' : '#ef5350';
  ctx.fillRect(x - bw / 2, y - top - bh - 5, bw * f, bh);
}

// 칩 끼운 탑의 투사체: 칩마다 다른 모양 (관통 꼬리, 도탄 고리, 분열 작은 구슬, 처형 붉은 빛)
function chipProj(p, x, y, now) {
  const k = L.CHIPS[p.chip], col = L.CHIP[k].col, r = ts * .13;
  if (k === 'pierce') {
    const a = Math.atan2(p.ty - p.y, p.tx - p.x), l = ts * .7;
    ctx.strokeStyle = 'rgba(77,208,225,.55)'; ctx.lineWidth = Math.max(3, ts * .13); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * l, y - Math.sin(a) * l); ctx.lineTo(x, y); ctx.stroke();
    ctx.strokeStyle = '#e0f7fa'; ctx.lineWidth = Math.max(1.5, ts * .05); ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * l * .6, y - Math.sin(a) * l * .6); ctx.lineTo(x + Math.cos(a) * ts * .12, y + Math.sin(a) * ts * .12); ctx.stroke(); ctx.lineCap = 'butt';
  } else if (k === 'rico') {
    ctx.strokeStyle = col; ctx.lineWidth = Math.max(2, ts * .06); const a = now * 12;
    ctx.beginPath(); ctx.arc(x, y, r * 1.5, a, a + 4.2); ctx.stroke();
  } else if (k === 'split') {
    ctx.fillStyle = col;
    for (let i = 0; i < 3; i++) { const a = now * 9 + i * 2.09; ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 1.5, y + Math.sin(a) * r * 1.5, Math.max(1.5, ts * .045), 0, 7); ctx.fill(); }
  } else {
    glow(x, y, Math.round(ts * .32), 'rgba(255,40,40,.85)', 'rgba(120,0,0,0)');
  }
}
function drawProj(p, now) {
  const x = X(p.x), y = Y(p.y);
  if (p.chip >= 0) chipProj(p, x, y, now);
  if (p.kind === 'arrow') {
    const a = Math.atan2(p.ty - p.y, p.tx - p.x), l = ts * .32;
    ctx.strokeStyle = p.crit ? '#ff5252' : '#5d4037'; ctx.lineWidth = Math.max(2, ts * .06);
    ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * l, y - Math.sin(a) * l); ctx.lineTo(x, y); ctx.stroke();
    ctx.fillStyle = '#eceff1'; ctx.beginPath(); ctx.arc(x, y, Math.max(1.5, ts * .05), 0, 7); ctx.fill();
  } else if (p.kind === 'ball') {
    const tot = Math.hypot(p.tx - p.sx, p.ty - p.sy) + .001, done = Math.hypot(p.x - p.sx, p.y - p.sy);
    const arc = Math.sin(Math.min(1, done / tot) * Math.PI) * ts * Math.min(1.2, tot * .35);
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y, ts * .12, ts * .06, 0, 0, 7); ctx.fill();
    ctx.fillStyle = p.evo === 0 ? '#bf360c' : '#212121'; ctx.beginPath(); ctx.arc(x, y - arc, ts * .13, 0, 7); ctx.fill();
  } else if (p.kind === 'poop') {
    // 똥 폭탄: 높이 포물선, 빙글빙글, 파리 둘이 따라감
    const tot = Math.hypot(p.tx - p.sx, p.ty - p.sy) + .001, q = Math.min(1, Math.hypot(p.x - p.sx, p.y - p.sy) / tot);
    const arc = Math.sin(q * Math.PI) * ts * Math.min(1.8, tot * .45), sz = ts * .34;
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y, ts * .16, ts * .07, 0, 0, 7); ctx.fill();
    const sp = pooSprite(sz, 1), w = sp.width / dpr;
    ctx.save(); ctx.translate(x, y - arc); ctx.rotate(Math.sin(now * 9 + p.sx) * .5); ctx.drawImage(sp, -w / 2, -w * .58, w, w); ctx.restore();
    for (let i = 0; i < 2; i++) { const a = now * 11 + i * 3.1; drawFly(x + Math.cos(a) * ts * .26, y - arc - ts * .1 + Math.sin(a) * ts * .14, ts * .065, now, i); }
  } else if (p.kind === 'bolt') {
    const r = ts * (p.evo === 1 ? .2 : .14);
    const gr = ctx.createRadialGradient(x, y, 1, x, y, r * 2);
    gr.addColorStop(0, '#fff'); gr.addColorStop(.35, p.evo === 1 ? '#ffd54f' : '#e040fb'); gr.addColorStop(1, 'rgba(120,0,180,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r * 2, 0, 7); ctx.fill();
  } else if (p.kind === 'gust') {
    // 바람탑 돌풍: 빙글빙글 도는 바람 덩어리
    const a = now * 14, R = ts * (p.evo === 0 ? .2 : .15);
    ctx.strokeStyle = 'rgba(224,247,250,.95)'; ctx.lineWidth = Math.max(2, ts * .06); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y, R, a, a + 4); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, R * .5, a + 2, a + 6); ctx.stroke(); ctx.lineCap = 'butt';
  } else {
    ctx.fillStyle = '#7cb342'; ctx.beginPath(); ctx.arc(x, y, ts * .12, 0, 7); ctx.fill();
    ctx.fillStyle = '#ccff90'; ctx.beginPath(); ctx.arc(x - ts * .04, y - ts * .04, ts * .04, 0, 7); ctx.fill();
  }
}

// 똥 웅덩이: 울퉁불퉁 갈색 웅덩이 + 보글보글 + 냄새 + 파리 셋 (몹 아래에 그림)
function pooBlob(r, seed) {
  const R = Math.round(r * ts), w = R * 2 + 4;
  return cached(`pooz|${R}|${seed % 6}`, w, w, c => {
    c.translate(w / 2, w / 2);
    const path = (k) => { c.beginPath(); for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI * 2, rr2 = R * k * (.82 + hash(seed % 6, i % 14) * .22); c.lineTo(Math.cos(a) * rr2, Math.sin(a) * rr2 * .62); } c.closePath(); };
    path(1); c.fillStyle = 'rgba(80,46,18,.78)'; c.fill(); c.strokeStyle = 'rgba(40,22,8,.8)'; c.lineWidth = Math.max(1.5, ts * .04); c.stroke();
    path(.68); c.fillStyle = 'rgba(141,90,43,.85)'; c.fill();
    c.fillStyle = 'rgba(205,160,100,.6)'; c.beginPath(); c.ellipse(-R * .25, -R * .12, R * .18, R * .06, -.2, 0, 7); c.fill();
  });
}
function drawPoos(dt, now) {
  for (const z of poos) {
    z.t += dt; if (!onView(z.x, z.y, 2)) continue;
    const left = z.d - z.t, a = Math.min(1, z.t / .15, Math.max(0, left) / .6), sc = Math.min(1, .4 + z.t / .15 * .6);
    const sp = pooBlob(z.r, z.seed), w = sp.width / dpr * sc, x = X(z.x), y = Y(z.y);
    ctx.globalAlpha = a; ctx.drawImage(sp, x - w / 2, y - w / 2, w, w);
    for (let i = 0; i < 3; i++) { const q = (now * 1.3 + i * .37 + z.seed * .1) % 1; ctx.globalAlpha = a * (1 - q); ctx.strokeStyle = '#c8a070'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x + (hash(z.seed, i) - .5) * z.r * ts, y + (hash(i, z.seed) - .5) * z.r * ts * .5, ts * .05 * (.4 + q), 0, 7); ctx.stroke(); }
    ctx.globalAlpha = 1;
    if (a > .3) { stink(x, y - ts * .1, ts * .6, now, z.seed, .7 * a);
      for (let i = 0; i < 3; i++) { const an = now * (3 + i * .5) + i * 2.1 + z.seed; drawFly(x + Math.cos(an) * z.r * ts * .7, y - ts * .25 + Math.sin(an * 1.3) * z.r * ts * .35, ts * .065, now, i + z.seed); } }
  }
  poos = poos.filter(z => z.t < z.d);
}
function addFx(o) { if (fx.length >= MAX_FX) fx.shift(); o.t = 0; fx.push(o); }
function addText(x, y, s, col, size) { if (texts.length >= MAX_TXT) texts.shift(); texts.push({ x, y, s, col, size: size || 1, t: 0 }); }

function drawFx(dt) {
  for (const f of fx) {
    f.t += dt; const p = Math.min(1, f.t / f.max);
    if (f.k === 'boom') {
      ctx.globalAlpha = 1 - p; ctx.fillStyle = f.col || '#ff9800';
      ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), f.r * ts * (.4 + p * .7), 0, 7); ctx.fill();
      ctx.fillStyle = '#fff59d'; ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), f.r * ts * .3 * (1 - p), 0, 7); ctx.fill();
    } else if (f.k === 'pulse') {
      ctx.globalAlpha = (1 - p) * .8; ctx.strokeStyle = f.ice ? '#e1f5fe' : '#81d4fa'; ctx.lineWidth = Math.max(2, ts * .1 * (1 - p));
      ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), f.r * ts * p, 0, 7); ctx.stroke();
      ctx.fillStyle = 'rgba(129,212,250,.12)'; ctx.fill();
    } else if (f.k === 'chain') {
      ctx.globalAlpha = 1 - p; ctx.strokeStyle = '#fffde7'; ctx.lineWidth = Math.max(2, ts * .07); ctx.shadowColor = '#ffeb3b'; ctx.shadowBlur = 10;
      ctx.beginPath();
      for (let i = 0; i < f.pts.length - 1; i++) {
        const a = f.pts[i], b = f.pts[i + 1];
        ctx.moveTo(X(a.x), Y(a.y));
        for (let j = 1; j <= 4; j++) { const q = j / 4; ctx.lineTo(X(a.x + (b.x - a.x) * q) + (j < 4 ? (hash(i + f.seed, j) - .5) * ts * .4 : 0), Y(a.y + (b.y - a.y) * q) + (j < 4 ? (hash(j, i + f.seed) - .5) * ts * .4 : 0)); }
      }
      ctx.stroke(); ctx.shadowBlur = 0;
    } else if (f.k === 'strike') {
      // 번개탑: 하늘에서 지그재그 번개 + 바닥 번쩍
      const bx = X(f.x), by = Y(f.y), top = Math.max(Y(0) - ts, by - ts * 5);
      ctx.globalAlpha = 1 - p; ctx.lineCap = 'round';
      const zig = (lw, col) => {
        ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(bx + (hash(f.seed, 0) - .5) * ts * .8, top);
        for (let j = 1; j <= 6; j++) ctx.lineTo(bx + (j < 6 ? (hash(f.seed, j) - .5) * ts * .7 : 0), top + (by - top) * j / 6);
        ctx.stroke();
      };
      zig(Math.max(4, ts * .2), f.stun ? 'rgba(77,208,225,.45)' : 'rgba(255,235,59,.45)'); zig(Math.max(2, ts * .07), '#fffde7');
      ctx.lineCap = 'butt';
      ctx.fillStyle = 'rgba(255,253,200,.75)'; ctx.beginPath(); ctx.arc(bx, by, f.r * ts * (.5 + p * .6), 0, 7); ctx.fill();
    } else if (f.k === 'wind') {
      // 바람탑 돌풍이 터지는 곳: 소용돌이 선
      ctx.globalAlpha = (1 - p) * .85; ctx.strokeStyle = '#e0f7fa'; ctx.lineWidth = Math.max(2, ts * .06); ctx.lineCap = 'round';
      const R = f.r * ts * (.4 + p * .7);
      for (let i = 0; i < 3; i++) { const a = f.seed + i * 2.1 + p * 5; ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), R * (.5 + i * .25), a, a + 2.2); ctx.stroke(); }
      ctx.lineCap = 'butt';
    } else if (f.k === 'quake') {
      // 지진탑: 땅이 울리는 고리 + 튀는 돌 조각
      const cx = X(f.x), cy = Y(f.y) + ts * .2;
      ctx.globalAlpha = (1 - p) * .75; ctx.strokeStyle = f.lava ? '#ff7043' : '#bcaaa4'; ctx.lineWidth = Math.max(3, ts * .14 * (1 - p));
      ctx.beginPath(); ctx.ellipse(cx, cy, f.r * ts * p, f.r * ts * p * .8, 0, 0, 7); ctx.stroke();
      ctx.fillStyle = f.lava ? 'rgba(255,87,34,.12)' : 'rgba(141,110,99,.15)'; ctx.fill();
      ctx.fillStyle = '#6d4c41';
      for (let i = 0; i < 6; i++) { const a = i * 1.05 + f.seed, d = f.r * ts * p * .7; ctx.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d * .7 - Math.sin(p * Math.PI) * ts * .3, ts * .08, ts * .08); }
    } else if (f.k === 'flame') {
      ctx.globalAlpha = (1 - p) * .85;
      const a = Math.atan2(f.ty - f.y, f.tx - f.x), d = Math.hypot(f.tx - f.x, f.ty - f.y) * ts;
      ctx.save(); ctx.translate(X(f.x), Y(f.y) - ts * .1); ctx.rotate(a);
      const gr = ctx.createLinearGradient(0, 0, d, 0); gr.addColorStop(0, '#fff176'); gr.addColorStop(.5, '#ff9800'); gr.addColorStop(1, 'rgba(213,0,0,.2)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(ts * .2, 0); ctx.lineTo(d + ts * .2, -ts * .4); ctx.lineTo(d + ts * .2, ts * .4); ctx.fill(); ctx.restore();
    } else if (f.k === 'ring') {
      ctx.globalAlpha = 1 - p; ctx.strokeStyle = f.col; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), ts * (.3 + p * .6), 0, 7); ctx.stroke();
    } else if (f.k === 'meteor') {
      const fall = .28;
      if (f.t < fall) {
        const q = f.t / fall, sx2 = X(f.x) + ts * 3 * (1 - q), sy2 = Y(f.y) - ts * 5 * (1 - q);
        ctx.fillStyle = '#ffab40'; ctx.beginPath(); ctx.arc(sx2, sy2, ts * .35, 0, 7); ctx.fill();
        ctx.strokeStyle = 'rgba(255,87,34,.7)'; ctx.lineWidth = ts * .3; ctx.beginPath(); ctx.moveTo(sx2, sy2); ctx.lineTo(sx2 + ts * 1.2, sy2 - ts * 2); ctx.stroke();
      } else {
        const q = Math.min(1, (f.t - fall) / (f.max - fall));
        ctx.globalAlpha = 1 - q; ctx.fillStyle = '#ff5722';
        ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), f.r * ts * (.5 + q * .6), 0, 7); ctx.fill();
        ctx.fillStyle = '#fff59d'; ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), f.r * ts * .45 * (1 - q), 0, 7); ctx.fill();
      }
    } else if (f.k === 'frost') {
      ctx.globalAlpha = (1 - p) * .45; ctx.fillStyle = '#b3e5fc'; ctx.fillRect(X(0), Y(0), COLS * ts, ROWS * ts);
    } else if (f.k === 'cline') {
      // 칩 효과 선 (관통: 곧은 빛줄기, 도탄: 꺾이는 선, 분열: 퍼지는 조각)
      ctx.globalAlpha = 1 - p; ctx.strokeStyle = f.col; ctx.lineWidth = Math.max(2, ts * .08 * (1 - p * .5)); ctx.lineCap = 'round';
      ctx.beginPath();
      if (f.fan) for (const q of f.pts) { ctx.moveTo(X(f.x), Y(f.y)); ctx.lineTo(X(f.x + (q.x - f.x) * Math.min(1, p * 2.5)), Y(f.y + (q.y - f.y) * Math.min(1, p * 2.5))); }
      else f.pts.forEach((q, i) => i ? ctx.lineTo(X(q.x), Y(q.y)) : ctx.moveTo(X(q.x), Y(q.y)));
      ctx.stroke(); ctx.lineCap = 'butt';
    } else if (f.k === 'slash') {
      ctx.globalAlpha = 1 - p; ctx.strokeStyle = '#ff1744'; ctx.lineWidth = Math.max(3, ts * .12); ctx.lineCap = 'round';
      const R = ts * .45 * (.6 + p * .6), x = X(f.x), y = Y(f.y);
      ctx.beginPath(); ctx.moveTo(x - R, y - R); ctx.lineTo(x + R, y + R); ctx.moveTo(x + R, y - R); ctx.lineTo(x - R, y + R); ctx.stroke(); ctx.lineCap = 'butt';
    } else if (f.k === 'pillar') {
      // 신화: 하늘로 솟는 무지개 빛기둥
      const x = X(f.x), y = Y(f.y), w = ts * (.5 + .3 * Math.sin(p * Math.PI)), h = ts * 4 * Math.min(1, p * 3);
      ctx.globalAlpha = (1 - p) * .8;
      for (let i = 0; i < 6; i++) { ctx.fillStyle = RAINBOW[i]; ctx.fillRect(x - w / 2 + w * i / 6, y - h, w / 6 + .5, h); }
      ctx.globalAlpha = (1 - p) * .9; ctx.fillStyle = '#fff'; ctx.fillRect(x - w * .12, y - h, w * .24, h);
    } else if (f.k === 'merge') {
      // 신화 합체: 옆 탑 자리에서 빛 구슬이 날아와 합쳐짐
      const q = Math.min(1, p * 1.4), x = X(f.qx + (f.x - f.qx) * q), y = Y(f.qy + (f.y - f.qy) * q) - Math.sin(q * Math.PI) * ts * .8;
      ctx.globalAlpha = 1 - p * .5; glow(x, y, Math.round(ts * .6), 'rgba(255,255,255,.95)', 'rgba(255,214,64,0)');
      ctx.fillStyle = RAINBOW[((f.t * 20) | 0) % 6]; ctx.beginPath(); ctx.arc(x, y, ts * .16, 0, 7); ctx.fill();
    } else if (f.k === 'splat') {
      // 똥 폭탄 터짐: 갈색 덩어리가 사방으로 튐
      const cx = X(f.x), cy = Y(f.y), R = f.r * ts;
      ctx.globalAlpha = 1 - p; ctx.fillStyle = POO.m;
      ctx.beginPath(); ctx.ellipse(cx, cy, R * (.35 + p * .5), R * (.22 + p * .3), 0, 0, 7); ctx.fill();
      for (let i = 0; i < 8; i++) { const a = i * .785 + hash(f.seed, i) * .5, d = R * (.2 + p * .85), hh = Math.sin(p * Math.PI) * ts * .5 * hash(i, f.seed);
        ctx.fillStyle = i % 2 ? POO.d : POO.l; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d * .6 - hh, ts * .07 * (1 - p * .4), 0, 7); ctx.fill(); }
    } else if (f.k === 'swirl') {
      // 물 내리기: 파란 소용돌이
      const cx = X(f.x), cy = Y(f.y) - ts * .2;
      ctx.globalAlpha = (1 - p) * .9; ctx.lineWidth = Math.max(2, ts * .08); ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) { ctx.strokeStyle = i === 1 ? '#e0f7fa' : '#4fc3f7'; const a = f.t * 12 + i * 2.1, R = ts * (1.1 - p * .8) * (.5 + i * .25);
        ctx.beginPath(); ctx.ellipse(cx, cy, R, R * .55, 0, a, a + 2.4); ctx.stroke(); }
      ctx.lineCap = 'butt';
    } else if (f.k === 'flies') {
      // 파리 대폭주: 파리 떼가 탑에서 적들에게 날아감
      const q = Math.min(1, p * 1.6);
      ctx.globalAlpha = p > .8 ? (1 - p) * 5 : 1;
      f.pts.forEach((pt, i) => { for (let j = 0; j < 2; j++) {
        const k = i * 2 + j, w = Math.sin(f.t * 20 + k) * .25, mx = f.x + (pt.x - f.x) * q + w * hash(k, f.seed), my = f.y + (pt.y - f.y) * q - Math.sin(q * Math.PI) * .8 + w * hash(f.seed, k);
        drawFly(X(mx), Y(my), ts * .08, f.t + k, k); } });
    } else if (f.k === 'puff') {
      ctx.globalAlpha = (1 - p) * .7; ctx.fillStyle = f.col || '#d7ccc8';
      for (let i = 0; i < 5; i++) { const a = i * 1.26 + f.seed; ctx.beginPath(); ctx.arc(X(f.x) + Math.cos(a) * ts * .45 * p, Y(f.y) + Math.sin(a) * ts * .3 * p, ts * .14 * (1 - p * .5), 0, 7); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }
  fx = fx.filter(f => f.t < f.max);
}
function drawTexts(dt) {
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const t of texts) {
    t.t += dt; const p = t.t / .9;
    ctx.globalAlpha = p < .15 ? p / .15 : 1 - Math.max(0, (p - .55) / .45);
    const fs = Math.round(Math.max(11, ts * .36) * t.size);
    ctx.font = `900 ${fs}px system-ui,"Apple SD Gothic Neo",sans-serif`;
    const x = X(t.x), y = Y(t.y) - ts * .35 - p * ts * .9;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(t.s, x, y);
    ctx.fillStyle = t.col; ctx.fillText(t.s, x, y);
  }
  ctx.globalAlpha = 1;
  texts = texts.filter(t => t.t < .9);
}

function render(dt, now) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  let sx = 0, sy = 0;
  if (shakeT > 0) { shakeT -= dt; sx = (Math.random() - .5) * 6; sy = (Math.random() - .5) * 6; }
  ctx.translate(sx, sy);
  ctx.drawImage(bg, 0, 0, W, H);
  if (!mapBg) drawMapBg();
  { const mx = Math.round(X(-MX) * dpr) / dpr, my = Math.round(Y(-MY) * dpr) / dpr; ctx.drawImage(mapBg, mx, my, mapBg.width / dpr, mapBg.height / dpr); }
  // 건설 모드: 지을 수 있는 칸 반짝
  if (buildType) {
    ctx.fillStyle = `rgba(255,255,160,${.1 + Math.sin(now * 5) * .05})`;
    for (const k of BUILDABLE) { if (g.occ.has(k)) continue; const c = k % COLS, r = (k / COLS) | 0; if (onView(c, r, 1)) ctx.fillRect(X(c) + 2, Y(r) + 2, ts - 4, ts - 4); }
  }
  if (aimSkill) {
    ctx.fillStyle = `rgba(255,90,20,${.08 + Math.sin(now * 6) * .04})`; ctx.fillRect(X(0), Y(0), COLS * ts, ROWS * ts);
    if (hover) rangeCircle(hover.c + .5, hover.r + .5, SKILL.meteor.r, false);
  }
  if (sel && !sel.dead) {
    rangeCircle(sel.x, sel.y, g.stats(sel).range, true);
    // 깃발탑을 고르면 강화받는 탑에 노란 테두리
    if (TOWER[sel.type].aura && sel.state === 'ready') {
      ctx.strokeStyle = `rgba(255,235,59,${.6 + Math.sin(now * 6) * .3})`; ctx.lineWidth = 2;
      for (const t of g.towers) { const s2 = g.stats(t); if (s2.buff && Math.hypot(t.x - sel.x, t.y - sel.y) <= g.stats(sel).range + .01) { rr(X(t.c) + 3, Y(t.r) + 3, ts - 6, ts - 6, ts * .12); ctx.stroke(); } }
    }
  }
  // 키 큰 탑이 겹칠 때 아래 줄 탑이 앞에 보이게 위 줄부터 그림
  const tw = (big ? g.towers.filter(t => onView(t.x, t.y, 2)) : g.towers.slice()).sort((a, b) => a.r - b.r);
  if (g.mp) for (const t of tw) ownerMark(t);
  for (const t of tw) drawTower(t, now);
  if (sel && !sel.dead) { ctx.strokeStyle = '#ffeb3b'; ctx.lineWidth = 3; rr(X(sel.c) + 1, Y(sel.r) + 1, ts - 2, ts - 2, ts * .15); ctx.stroke(); }
  // 건설 미리보기
  const gt = buildType && (ghost || hover);
  if (gt) {
    const ok = g.tileFree(gt.c, gt.r) && my().gold >= TOWER[buildType].cost;
    rangeCircle(gt.c + .5, gt.r + .5, L.statsOf(buildType, 1, -1, my().glob).range, ok);
    ctx.fillStyle = ok ? 'rgba(76,175,80,.55)' : 'rgba(244,67,54,.55)'; ctx.fillRect(X(gt.c), Y(gt.r), ts, ts);
    { const P = towerParts(buildType, 1, -1, 0), gx = X(gt.c + .5) - P.w / 2, gy = Y(gt.r + .5) - P.oc;
      ctx.globalAlpha = .85; ctx.drawImage(P.back, gx, gy, P.w, P.h); if (P.front) ctx.drawImage(P.front, gx, gy, P.w, P.h); ctx.globalAlpha = 1; }
    if (ghost && ok) {
      ctx.font = `900 ${Math.max(11, ts * .32)}px system-ui,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3; ctx.strokeStyle = '#000'; ctx.strokeText('한 번 더 누르면 건설', X(gt.c + .5), Y(gt.r) - 3);
      ctx.fillStyle = '#fff'; ctx.fillText('한 번 더 누르면 건설', X(gt.c + .5), Y(gt.r) - 3);
    }
  }
  if (poos.length) drawPoos(dt, now);
  const es = (big ? g.enemies.filter(e => onView(e.x, e.y, 1.5)) : g.enemies.slice()).sort((a, b) => a.y - b.y);
  for (const e of es) drawEnemy(e, now);
  for (const p of g.projs) if (onView(p.x, p.y, 1)) drawProj(p, now);
  drawFx(dt);
  // 건설·강화 시간 막대는 적·효과에 가려지지 않게 맨 위에
  for (const t of tw) if (t.state !== 'ready') workBar(t);
  drawTexts(dt);
  drawMinimap();
  if (waitMsg) {
    ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(0, 0, W, H);
    ctx.font = `900 ${Math.round(ts * .6)}px system-ui,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = '#000'; ctx.strokeText(waitMsg, W / 2, H / 2); ctx.fillStyle = '#fff'; ctx.fillText(waitMsg, W / 2, H / 2);
  } else if (paused) {
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, W, H);
    ctx.font = `900 ${Math.round(ts * .9)}px system-ui,sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff'; ctx.fillText('⏸ 일시정지', W / 2, H / 2);
  }
}

// ---------- 게임 이벤트 → 효과·소리 ----------
function handleEvents() {
  if (net && net.role === 'host') for (const e of g.events) { const q = TDNet.packEvent(e); if (q && outEv.length < 200) outEv.push(q); }
  for (const e of g.events) {
    switch (e.type) {
      case 'hit': if (e.v >= 1 && texts.length < MAX_TXT - 8) addText(e.x + (Math.random() - .5) * .4, e.y, fmt(e.v), e.crit ? '#ff5252' : '#ffffff', e.crit ? 1.3 : .75); break;
      case 'kill': addText(e.x, e.y - .3, '+' + e.gold + 'G', gCol(e), (e.boss ? 1.6 : 1) * gSz(e)); addFx({ k: 'puff', x: e.x, y: e.y, max: .4, seed: Math.random() * 6, col: ENEMY[e.etype].color });
        if (e.boss) { shakeT = .4; banner('보스 처치!', `+${e.gold}G`, false, 2); sfx('bossdie'); } else sfx('kill'); break;
      case 'shot': sfx(e.kind); break;
      case 'boom':
        if (e.kind === 'gust') addFx({ k: 'wind', x: e.x, y: e.y, r: e.r, max: .4, seed: Math.random() * 6 });
        else if (e.kind === 'poop') { addFx({ k: 'splat', x: e.x, y: e.y, r: e.r, max: .45, seed: (Math.random() * 50) | 0 }); sfx('squish'); }
        else { addFx({ k: 'boom', x: e.x, y: e.y, r: e.r, max: .35, col: e.kind === 'blob' ? '#9ccc65' : '#ff9800' }); sfx(e.kind === 'blob' ? 'splat' : 'boom'); }
        break;
      case 'pulse': addFx({ k: 'pulse', x: e.x, y: e.y, r: e.r, max: .45, ice: e.ice }); sfx('pulse'); break;
      case 'chain': addFx({ k: 'chain', pts: e.pts, max: .18, seed: (Math.random() * 50) | 0 }); sfx('zap'); break;
      case 'strike': if (fx.length < MAX_FX - 10) addFx({ k: 'strike', x: e.x, y: e.y, r: e.r, stun: e.stun, max: .22, seed: (Math.random() * 50) | 0 }); sfx('zap'); break;
      case 'quake': addFx({ k: 'quake', x: e.x, y: e.y, r: e.r, lava: e.lava, max: .5, seed: Math.random() * 6 }); sfx('quake'); break;
      case 'mine': addText(e.x, e.y - .2, (e.jp ? '잭팟! ' : '') + '+' + e.gold + 'G', e.jp && mineEv(e) ? '#fff176' : gCol(e), (e.jp ? 1.5 : 1.1) * gSz(e)); addFx({ k: 'ring', x: e.x, y: e.y, max: .5, col: '#ffd54f' }); sfx(e.jp ? 'jackpot' : 'coin'); break;
      case 'flame': if (fx.length < MAX_FX - 10) addFx({ k: 'flame', x: e.x, y: e.y, tx: e.tx, ty: e.ty, max: .14 }); sfx('flame'); break;
      case 'place': addFx({ k: 'puff', x: e.t.x, y: e.t.y, max: .45, seed: 1 }); sfx('build'); break;
      case 'work': sfx('build'); break;
      case 'done':
        if (e.pr) {   // 태초 변기탑 완성
          for (let i = 0; i < 3; i++) addFx({ k: 'ring', x: e.t.x, y: e.t.y, max: .6 + i * .3, col: GOLDPOO[i * 2] });
          addFx({ k: 'swirl', x: e.t.x, y: e.t.y, max: 1.2 }); addFx({ k: 'splat', x: e.t.x, y: e.t.y, r: 1.4, max: .6, seed: 3 });
          addText(e.t.x, e.t.y - .4, `🚽 ${L.PRIME.name}!`, mineEv({ o: e.t.owner }) ? '#ffe082' : OWN_COL[e.t.owner], 1.5);
          if (e.t.owner === me || !g.mp) banner(`🚽 ${L.PRIME.name} 탄생!`, `똥 폭탄 + 똥 웅덩이 + 파리 떼 · ${L.PRIME.sk}`, false, 2.8);
          shakeT = Math.max(shakeT, .4); sfx('flush'); sfx('myth');
        } else if (e.my) {   // 신화 탑 완성 (친구 화면은 탑 정보가 조금 늦게 와도 맞게)
          for (let i = 0; i < 3; i++) addFx({ k: 'ring', x: e.t.x, y: e.t.y, max: .6 + i * .3, col: RAINBOW[i * 2] });
          addFx({ k: 'pillar', x: e.t.x, y: e.t.y, max: 1 });
          addText(e.t.x, e.t.y - .4, `🌟 ${L.MYTH[e.t.type].name}!`, mineEv({ o: e.t.owner }) ? '#fff59d' : OWN_COL[e.t.owner], 1.4);
          if (e.t.owner === me || !g.mp) banner(`🌟 ${L.MYTH[e.t.type].name} 탄생!`, `${L.MYTH[e.t.type].sk}: ${L.MYTH[e.t.type].desc}`, false, 2.6);
          shakeT = Math.max(shakeT, .3); sfx('myth');
        } else { addFx({ k: 'ring', x: e.t.x, y: e.t.y, max: .5, col: '#ffeb3b' }); addText(e.t.x, e.t.y, e.was === 'build' ? '완성!' : '강화 완료!', '#a5ff8a', .9); sfx('done'); }
        cmdSig = ''; popSig = ''; break;
      case 'myth': {   // 신화 합체 시작: 옆 탑이 빛이 되어 날아와 합쳐짐
        addFx({ k: 'merge', x: e.x, y: e.y, qx: e.qx, qy: e.qy, max: .7 });
        addFx({ k: 'pillar', x: e.x, y: e.y, max: .9 });
        addText(e.x, e.y - .4, '🌟 신화 합체!', mineEv(e) ? '#fff59d' : OWN_COL[e.o], 1.3);
        sfx('myth'); cmdSig = ''; popSig = ''; break; }
      case 'mys': mythFx(e); break;
      case 'poo': if (poos.length >= 16) poos.shift(); poos.push({ x: e.x, y: e.y, r: e.r, d: e.d, t: 0, seed: (Math.random() * 50) | 0 }); break;
      case 'prime': {   // 태초 합체 시작: 신화 탑 둘이 빛이 되어 합쳐지고 물 내리는 소리
        addFx({ k: 'merge', x: e.x, y: e.y, qx: e.qx, qy: e.qy, max: .8 });
        addFx({ k: 'swirl', x: e.x, y: e.y, max: 1.2 });
        addText(e.x, e.y - .4, '🚽 태초 합체!', mineEv(e) ? '#ffe082' : OWN_COL[e.o], 1.4);
        shakeT = Math.max(shakeT, .3); sfx('flush'); cmdSig = ''; popSig = ''; break; }
      case 'sold': addText(e.x, e.y, '+' + e.gold + 'G', gCol(e), gSz(e)); addFx({ k: 'puff', x: e.x, y: e.y, max: .45, seed: 2 }); sfx('coin'); break;
      case 'global': if (mineEv(e)) sfx('done'); break;
      case 'leak': flashT = .35; shakeT = Math.max(shakeT, e.boss ? .45 : .15); $('sLives').classList.remove('bump'); void $('sLives').offsetWidth; $('sLives').classList.add('bump'); sfx('leak'); break;
      case 'boss': sfx('boss'); break;
      case 'wave': { const wi = g.waveInfo ? g.waveInfo(e.w) : L.waveInfo(e.w); const g0 = wi.groups[wi.groups.length - 1];
        if (e.boss) banner(`⚠ ${e.w}웨이브 보스 등장!`, `${ENEMY[g0.t].icon} ${ENEMY[g0.t].name} (목숨 -${ENEMY[g0.t].lives})`, true, 2.5);
        else banner(`${e.w}웨이브 시작`, wi.groups.map(q => `${ENEMY[q.t].icon} ${ENEMY[q.t].name}×${q.n}`).join('  '), false, 2);
        cmdSig = ''; sfx('wave'); break; }
      case 'clear': if (e.w < g.maxWave) { banner(`${e.w}웨이브 막았다!`, `보너스 +${e.bonus}G`, false, 1.8); sfx('clear'); } break;
      case 'bonus': addText(midX(), midY(), `조기 시작 +${e.gold}G`, '#ffd54f', 1.4); sfx('coin'); break;
      case 'firstReady': banner('첫 타워 완성!', '3초 뒤 1웨이브가 몰려와요', false, 2.5); break;
      case 'skill':
        if (e.k === 'meteor') { addFx({ k: 'meteor', x: e.x, y: e.y, r: e.r, max: .75 }); shakeT = Math.max(shakeT, .35); sfx('meteor'); }
        else if (e.k === 'freeze') { addFx({ k: 'frost', max: .9 }); addText(midX(), midY(), '⛄ 전체 빙결!', '#b3e5fc', 1.6); sfx('freeze'); }
        else { addText(midX(), midY(), mineEv(e) ? '🪙 골드 2배!' : `🪙 ${OWN_NAME[e.o]} 골드 2배!`, mineEv(e) ? '#ffd54f' : OWN_COL[e.o], 1.6); sfx('jackpot'); }
        break;
      case 'chip': {
        const col = L.CHIP[e.k].col;
        if (fx.length > MAX_FX - 15) break;
        if (e.k === 'pierce') { if (e.pts && e.pts.length > 1) addFx({ k: 'cline', col, pts: e.pts, max: .22 }); sfx('pierce'); }
        else if (e.k === 'rico') { addFx({ k: 'cline', col, pts: e.pts, max: .28 }); sfx('rico'); }
        else if (e.k === 'split') { if (e.pts && e.pts.length) addFx({ k: 'cline', col, fan: true, x: e.x, y: e.y, pts: e.pts, max: .3 }); sfx('split'); }
        else { addFx({ k: 'slash', x: e.x, y: e.y, max: .4 }); addText(e.x, e.y - .2, '처형!', '#ff5252', 1.1); sfx('exec'); }
        break; }
      case 'awaken': {
        const t = e.t || g.towers.find(q => q.id === e.tid);
        const x = t ? t.x : e.x, y = t ? t.y : e.y, nm = t ? (t.evo >= 0 ? (t.et >= 2 ? EVO[t.type][t.evo].t2.name : EVO[t.type][t.evo].name) : TOWER[t.type].name) : '';
        addFx({ k: 'ring', x, y, max: .8, col: '#ffd740' }); addFx({ k: 'ring', x, y, max: 1.2, col: '#fff59d' });
        addText(x, y - .4, '✨ 각성!', mineEv(e) ? '#ffd740' : OWN_COL[e.o], 1.4);
        if (mineEv(e)) banner(`✨ ${nm} 각성!`, L.AWAKEN[e.k].desc, false, 2.4);
        sfx('awaken'); popSig = ''; break; }
      case 'cards': banner('🃏 카드 고르기!', '마음에 드는 카드 1장을 고르세요', false, 1.6); cardSig = ''; sfx('card'); break;
      case 'card': {
        const f = cardInfo(e), extra = e.gold ? ` +${e.gold}G` : e.chip != null ? ` → ${chipName(L.chipUnpack(e.chip))} 칩` : e.k === 'chip' ? ` (${L.CHIP_GR[L.chipUnpack(e.v).gr].name})` : '';
        if (e.o === me) {
          banner(`${f.ic} ${f.nm}${extra}`, e.k === 'free' || e.k === 'accel' || e.k === 'chip' || e.chip != null ? '오른쪽 위 아이템을 눌러 내 탑에 쓰세요' : '', false, 2);
          sfx(e.r === 2 || (e.chip != null && L.chipUnpack(e.chip).gr >= 4) ? 'jackpot' : 'coin'); cardSig = ''; invSig = '';
          const it = e.k === 'free' ? { k: 'free' } : e.k === 'accel' ? { k: 'accel' } : e.k === 'chip' ? { k: 'chip', v: e.v } : e.chip != null ? { k: 'chip', v: e.chip } : null;
          if (it && it.k !== 'free' && g.towers.some(t => t.owner === me && g.canItem && (it.k === 'chip' ? g.canItem(me, 'chip', t, it.v) : g.accelOk(t)))) setTimeout(() => { if (!itemMode && g.mp) startItem(it); }, 900);
        } else addText(midX(), midY() + 1, `${OWN_NAME[e.o]}: ${f.ic} ${f.nm}${extra}`, OWN_COL[e.o], .9);
        break; }
      case 'item': {
        const t = e.t || g.towers.find(q => q.id === e.tid);
        const x = t ? t.x : e.x, y = t ? t.y : e.y;
        const ch = e.k === 'chip' ? L.chipUnpack(e.c) : null;
        addFx({ k: 'ring', x, y, max: .7, col: ch ? chipCol(ch.gr) : e.k === 'accel' ? '#ff7043' : '#7dff8a' });
        addText(x, y - .3, e.k === 'free' ? '⬆️ 무료!' : e.k === 'accel' ? '🔥 각성 가속!' : `${chipName(ch, false)}${e.up ? ' 등급 UP!' : ' 칩!'}`, mineEv(e) ? (ch ? chipCol(ch.gr) : '#a5ff8a') : OWN_COL[e.o], 1.1);
        sfx(ch && (e.up || ch.gr >= 4) ? 'jackpot' : 'done'); cmdSig = ''; popSig = ''; invSig = ''; break; }
      case 'box': {
        const ch = L.chipUnpack(e.chip);
        addFx({ k: 'ring', x: e.x, y: e.y, max: 1.2, col: chipCol(ch.gr) });
        if (e.o === me) { banner(`👑 전설 상자! → ${chipName(ch)} 칩`, '오른쪽 위 아이템을 눌러 내 탑에 쓰세요', false, 2.4); sfx('jackpot'); invSig = ''; }
        else addText(midX(), midY() + 1, `${OWN_NAME[e.o]}: 👑 전설 상자 → ${chipName(ch)} 칩`, OWN_COL[e.o], .9);
        break; }
      case 'rs': if (mineEv(e)) { banner(`${SKILL[e.k].icon} ${SKILL[e.k].name} 대기시간 끝!`, '바로 쓸 수 있어요', false, 1.5); sfx('jackpot'); } break;
      case 'won': gameOver(true); sfx('win'); break;
      case 'lost': gameOver(false); sfx('lose'); break;
    }
  }
  g.events.length = 0;
}
// 신화 탑 고유 능력 효과 (있는 효과 그림을 크게·여러 개 써서 그림)
const MYS_SFX = { arrow: 'arrow', cannon: 'boom', frost: 'freeze', magic: 'meteor', poison: 'splat', lightning: 'zap', wind: 'gust', quake: 'quake' };
function mythFx(e) {
  const pts = e.pts || [], room = fx.length < MAX_FX - 12;
  addFx({ k: 'ring', x: e.x, y: e.y, max: .5, col: RAINBOW[(Math.random() * 6) | 0] });
  if (e.k === 'arrow') addFx({ k: 'cline', col: '#fff59d', fan: true, x: e.x, y: e.y - .3, pts, max: .35 });
  else if (e.k === 'cannon') { if (room) for (const p of pts) addFx({ k: 'boom', x: p.x, y: p.y, r: e.r, max: .45 }); shakeT = Math.max(shakeT, .2); }
  else if (e.k === 'frost') addFx({ k: 'pulse', x: e.x, y: e.y, r: e.r, max: .6, ice: true });
  else if (e.k === 'magic') { if (pts[0]) addFx({ k: 'meteor', x: pts[0].x, y: pts[0].y, r: .9, max: .6 }); }
  else if (e.k === 'poison') addFx({ k: 'boom', x: e.x, y: e.y, r: e.r, max: .5, col: 'rgba(156,204,101,.55)' });
  else if (e.k === 'lightning') { if (room) for (const p of pts.slice(0, 6)) addFx({ k: 'strike', x: p.x, y: p.y, r: .5, max: .25, seed: (Math.random() * 50) | 0 }); }
  else if (e.k === 'wind') addFx({ k: 'wind', x: e.x, y: e.y, r: e.r, max: .6, seed: Math.random() * 6 });
  else if (e.k === 'quake') { addFx({ k: 'quake', x: e.x, y: e.y, r: e.r, max: .6, seed: Math.random() * 6 }); shakeT = Math.max(shakeT, .2); }
  else if (e.k === 'toilet') { addFx({ k: 'flies', x: e.x, y: e.y - .5, pts: pts.slice(0, room ? 10 : 4), max: .7, seed: (Math.random() * 50) | 0 }); sfx('buzz'); return; }
  sfx('mys'); sfx(MYS_SFX[e.k]);
}
// 협동에서 내 골드는 노랑, 친구 골드는 친구 색으로 작게
const mineEv = e => !g.mp || e.o == null || e.o === me;
const gCol = e => mineEv(e) ? '#ffd54f' : OWN_COL[e.o];
const gSz = e => mineEv(e) ? 1 : .75;
function fmt(v) { return v >= 10000 ? (v / 1000).toFixed(0) + 'k' : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.round(v) + ''; }

let bannerT = 0;
function banner(title, sub, boss, dur) {
  const b = $('banner'); b.querySelector('b').textContent = title; b.querySelector('span').textContent = sub || '';
  b.classList.toggle('boss', !!boss); b.classList.add('show'); bannerT = dur || 2;
}
function gameOver(win) {
  const D = DIFF[diff]; let extra = '';
  if (g.mp) {
    if (overGid === mpGid) return;
    overGid = mpGid;
    if (g.wave > rec.mp) { rec.mp = g.wave; extra = '<br><b class="nb">🎉 둘이서 새 기록!</b>'; }
    $('oTitle').textContent = '👥 둘이서 무한 모드 끝';
    $('oText').innerHTML = `${g.wave}웨이브까지 함께 버텼어요!<br>나 처치 ${my().kills} · ${OWN_NAME[1 - me]} 처치 ${g.pl[1 - me].kills}<br>둘이서 최고 ${rec.mp}웨이브${extra}`;
    $('oBtn').textContent = isGuest() ? '방장이 다시 시작하면 같이 시작' : '같이 다시 하기';
    $('oBtn').disabled = isGuest();
    $('oMenu').textContent = '방 나가기';
  } else if (g.endless) {
    if (g.wave > rec.endless) { rec.endless = g.wave; extra = '<br><b class="nb">🎉 새 기록!</b>'; }
    $('oTitle').textContent = '♾️ 무한 모드 끝';
    $('oText').innerHTML = `${g.wave}웨이브까지 버텼어요!<br>최고 기록 ${rec.endless}웨이브 · 처치 ${g.kills}${extra}`;
  } else if (win) {
    const first = !rec.clear[diff]; rec.clear[diff] = true;
    if (!(rec.best[diff] >= g.lives)) { rec.best[diff] = g.lives; if (!first) extra = '<br><b class="nb">🎉 새 기록!</b>'; }
    if (first && diff === 'hard') extra += '<br><b class="nb">🔓 지옥·무한 모드가 열렸어요!</b>';
    $('oTitle').textContent = `🏆 ${D.name} 승리!`;
    $('oText').innerHTML = `30웨이브를 모두 막았어요!<br>남은 목숨 ${g.lives} · 처치 ${g.kills}${extra}`;
  } else {
    $('oTitle').textContent = '💀 성문이 뚫렸어요';
    $('oText').innerHTML = `${D.icon} ${D.name} ${g.wave}웨이브에서 패배<br>처치 ${g.kills}`;
  }
  if (!g.mp) { $('oBtn').textContent = '다시 하기'; $('oMenu').textContent = '난이도 선택'; }
  saveRec(rec);
  select(null);
  $('over').classList.add('show');
}

// ===== 시작 화면 (난이도 선택 + 기록) =====
function showStart() {
  $('dlist').innerHTML = DIFFS.map(d => {
    const o = DIFF[d], lock = !unlocked(d);
    const r = d === 'endless' ? (rec.endless ? `최고 ${rec.endless}웨이브` : '기록 없음') : rec.clear[d] ? `✅ 클리어<br>최고 목숨 ${rec.best[d]}` : '아직 못 깼어요';
    return `<button class="db${lock ? ' lock' : ''}${d === diff ? ' on' : ''}" data-d="${d}"><span class="dn">${lock ? '🔒' : o.icon} ${o.name}</span><span class="dd">${lock ? '어려움을 깨면 열려요' : o.desc}</span><span class="dr">${lock ? '' : r}</span></button>`;
  }).join('') + `<button class="db mpb" data-d="mp"><span class="dn">👥 둘이 하기</span><span class="dd">두 폰으로 같이 성문 지키기 · 무한 모드</span><span class="dr">${rec.mp ? `둘이서 최고<br>${rec.mp}웨이브` : '기록 없음'}</span></button>`;
  $('over').classList.remove('show'); $('start').classList.add('show');
}
qLabel();
$('bQ').addEventListener('click', () => setQ(!hiQ));
$('dlist').addEventListener('click', e => {
  const b = e.target.closest('.db'); if (!b) return;
  const d = b.dataset.d;
  if (d === 'mp') { openMp('menu'); return; }
  if (!unlocked(d)) { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); return; }
  newGame(d);
});

// ---------- 하단 명령판: 탑 10개만 ----------
// 탑마다 가장 중요한 숫자 하나 (업그레이드 비교·정보줄에 씀)
function keyStat(type, s) {
  const T = TOWER[type];
  if (T.mine) return ['웨이브 골드', '+' + Math.round(s.mine) + 'G'];
  if (T.aura) return ['옆 탑 강화', '+' + Math.round(s.bd * 100) + '%'];
  if (type === 'poison') return ['독', fmt(s.dot) + '/초'];
  return ['공격력', fmt(s.dmg)];
}
function statLine(s, type) {
  const T = TOWER[type];
  if (T.mine) {
    const p = [`웨이브마다 +${Math.round(s.mine)}G`];
    if (s.jp) p.push(`잭팟 ${Math.round(s.jp * 100)}%`);
    if (s.bounty) p.push(`범위 ${s.range.toFixed(1)} 안 처치 골드 +${Math.round(s.bounty * 100)}%`);
    return p.join(' · ');
  }
  if (T.aura) {
    const p = [`공격력 +${Math.round(s.bd * 100)}%`];
    if (s.bs) p.push(`공속 +${Math.round(s.bs * 100)}%`);
    if (s.br) p.push(`사거리 +${s.br.toFixed(1)}`);
    return `범위 ${s.range.toFixed(1)}칸 안 탑: ` + p.join(' · ');
  }
  const parts = [];
  if (type === 'poison') parts.push(`독 ${fmt(s.dot)}/초×${s.maxStack}중첩`);
  else parts.push(`공격력 ${fmt(s.dmg)}${s.multi > 1 ? '×' + s.multi + '발' : ''}`);
  parts.push(`공속 ${s.rate.toFixed(2)}/초`, `사거리 ${s.range.toFixed(1)}`);
  return parts.join(' · ');
}
function buildButtons() {
  return TYPES.map((k, i) => {
    const T = TOWER[k], s = L.statsOf(k, 1, -1, my().glob);
    return { ic: T.icon, nm: T.name, co: T.cost, hk: i < 9 ? i + 1 : 0, on: buildType === k, dis: my().gold < T.cost, why: my().gold < T.cost ? '골드가 부족해요' : null, act: () => setBuild(buildType === k ? null : k), allowDis: true, keep: true,
      tip: [`${T.name} (${i < 9 ? i + 1 : 0})`, `${T.desc}<br>${statLine(s, k)}<br>⏱ 건설 ${T.build}초`] };
  });
}
function renderCmd() {
  btns = buildButtons();
  const sig = btns.map(b => [b.ic, b.nm, b.co, b.dis, b.on].join('|')).join('/');
  if (sig === cmdSig) return;
  cmdSig = sig;
  cmdEl.innerHTML = btns.map((b, i) => `<button class="cb${b.dis ? ' dis' : ''}${b.on ? ' on' : ''}" data-i="${i}"><span class="hk">${b.hk}</span><span class="ic">${b.ic}</span><span class="tx"><span class="nm">${b.nm}</span><span class="co">${b.co}G</span></span></button>`).join('');
}
cmdEl.addEventListener('click', e => {
  const el = e.target.closest('.cb'); if (!el || !el.dataset.i) return;
  const b = btns[+el.dataset.i]; if (!b) return;
  if (b.dis && b.why) showInfoTip(b, b.why);
  b.act();
  cmdSig = '';
  renderCmd();
});
// PC 마우스 툴팁
cmdEl.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse') return;
  const el = e.target.closest('.cb'); if (!el || !el.dataset.i) { tipEl.style.display = 'none'; return; }
  const b = btns[+el.dataset.i]; if (!b || !b.tip) return;
  tipEl.innerHTML = `<b>${b.tip[0]}</b> <span style="color:#ffd54f">${b.co}G</span><br>${b.tip[1]}${b.dis && b.why ? `<br><span style="color:#ff8a80">${b.why}</span>` : ''}`;
  tipEl.style.display = 'block';
  const r = el.getBoundingClientRect(), tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
  let x = r.left + r.width / 2 - tw / 2; x = Math.max(6, Math.min(innerWidth - tw - 6, x));
  let y = r.top - th - 8; if (y < 6) y = r.bottom + 8;
  tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
});
cmdEl.addEventListener('pointerout', e => { if (!cmdEl.contains(e.relatedTarget)) tipEl.style.display = 'none'; });

function showInfoTip(b, warn) { infoTip = { b, warn }; infoTipT = 3.5; }

// ---------- 탑 작은 창 (테크트리 + 강화 버튼) ----------
// 설치된 탑을 누르면 그 탑 옆에 작은 창이 뜬다. 화면 전체를 덮지 않는다.
let popSig = '', evoPick = -1, popMsg = '', popMsgT = 0, popPos = '';
function stageOf(t) { return t.lv + (t.et || 0); }
function busyTxt(t) { return TOWER[t.type].noAtk ? '효과가 멈춰요' : '공격 못 해요'; }
function renderPop() {
  if (!sel || sel.dead || g.isOver()) {
    if (popEl.classList.contains('show')) { popEl.classList.remove('show'); popSig = ''; popPos = ''; }
    return;
  }
  const t = sel, T = TOWER[t.type], s = g.stats(t), busy = t.state !== 'ready', prime = t.type === 'toilet', EV = EVO[t.type] || [];
  const E0 = t.evo >= 0 && EV[t.evo] ? EV[t.evo] : null, E1 = E0 && t.et >= 2 ? E0.t2 : E0, MY = prime ? L.PRIME : L.MYTH[t.type];
  // 큰 버튼 (강화 / 진화 / 5단계)
  let main, mainDis = false, mainCls = '';
  const other = t.owner !== me;
  const mate = g.mp && t.et === 2 && !other ? g.mythMate(t) : null;
  const pmate = g.mp && t.et === 3 && !prime && !other ? g.primeMate(t) : null;
  if (other) { main = `🤝 ${OWN_NAME[t.owner]} 탑`; mainDis = true; }
  else if (prime) { main = '🚽 태초 탑'; mainDis = true; mainCls = 'myth'; }
  else if (pmate) { main = `🚽 태초 합체 <b>${g.primeCost()}G</b>`; mainDis = !g.canPrime(t); mainCls = 'myth'; }
  else if (t.et >= 3) { main = '🌟 신화 탑'; mainDis = true; mainCls = 'myth'; }
  else if (mate) { main = `🌟 신화 합체 <b>${g.mythCost(t)}G</b>`; mainDis = !g.canMyth(t); mainCls = 'myth'; }
  else if (t.et >= 2) { main = '👑 최종 단계'; mainDis = true; }
  else if (t.et === 1) { const c = g.evo2Cost(t); main = `${E0.t2.icon} 5단계로 <b>${c}G</b>`; mainDis = !g.canEvo2(t); mainCls = 'gold'; }
  else if (t.lv < 3) { const c = g.upCost(t); main = `⬆️ Lv${t.lv + 1} 강화 <b>${c}G</b>`; mainDis = !g.canUp(t); }
  else if (evoPick >= 0) { const c = g.evoCost(t); main = `${EV[evoPick].icon} 진화 <b>${c}G</b>`; mainDis = !g.canEvo(t); mainCls = 'gold'; }
  else { main = `☝️ 갈래 고르기`; mainDis = true; }
  // 테크트리
  const lvChip = n => {
    const done = t.lv >= n || t.evo >= 0, wip = busy && t.pend && t.pend.lv === n, cur = t.evo < 0 && t.lv === n;
    return `<span class="lv${done ? ' done' : ''}${wip ? ' wip' : ''}${cur && !wip ? ' cur' : ''}">Lv${n}</span>`;
  };
  const brs = EV.map((E, i) => {
    const mine = t.evo === i, wip = busy && t.pend && (t.pend.evo === i || (t.pend.et && mine));
    let cls = mine ? ' on' : t.evo >= 0 ? ' lock' : evoPick === i ? ' pick' : t.lv < 3 ? ' wait' : '';
    if (wip) cls += ' wip';
    const t2on = mine && t.et >= 2;
    return `<button class="br${cls}" data-a="b${i}"><span class="b1">${E.icon}<i>${E.short}</i></span><span class="b2${t2on ? ' got' : ''}">› ${E.t2.icon}<i>${E.t2.short}</i></span></button>`;
  }).join('');
  // 설명 한 줄
  let desc;
  if (popMsgT > 0 && popMsg) desc = `<span class="warn">${popMsg}</span>`;
  else if (evoPick >= 0 && t.evo < 0) desc = `<b>${EV[evoPick].name}</b>: ${EV[evoPick].desc} → 5단계 ${EV[evoPick].t2.name}: ${EV[evoPick].t2.desc}`;
  else if (busy) desc = t.pend && t.pend.et === 4 ? `🚽 태초 합체 중! 물 내리는 중이라 공격 못 해요` : t.pend && t.pend.et === 3 ? `🌟 신화 합체 중! 공사 중엔 ${busyTxt(t)}` : `공사 중엔 ${busyTxt(t)}`;
  else if (prime) desc = `💩 똥 폭탄이 터지면 <b>똥 웅덩이</b>(느리게 + 계속 피해)가 남고 파리 떼가 물어요 · <b>${MY.sk}</b>: ${MY.desc}`;
  else if (pmate) desc = `옆 신화 탑과 합쳐 <b>🚽 ${L.PRIME.name}</b>으로! (1개까지)`;
  else if (t.et >= 3) desc = `<b>${MY.sk}</b>: ${MY.desc} · 힘 2.5배`;
  else if (mate) desc = `옆의 ${E1.short} 탑과 합쳐 <b>${MY.name}</b>으로! ${MY.sk}: ${MY.desc}`;
  else desc = E1 ? E1.desc : T.desc;
  // 타겟·판매
  let tgt;
  if (T.pulse || T.quake) tgt = `<button class="pb dis" data-a="tgn">🎯<i>범위</i></button>`;
  else if (T.noAtk) tgt = `<button class="pb dis" data-a="tgn">🎯<i>없음</i></button>`;
  else tgt = `<button class="pb${other ? ' dis' : ''}" data-a="tg">🎯<i>${TARGETS[t.tgt]}</i></button>`;
  const armed = sellArm > 0;
  // 협동: 무료 강화 아이템이 있으면 ⬆️무료 버튼
  const hasFree = g.mp && !other && t.et < 2 && (my().inv || []).some(it => it.k === 'free');
  const freeB = hasFree ? `<button class="pb free${t.state !== 'ready' ? ' dis' : ''}" data-a="free">⬆️<i>무료</i></button>` : '';
  const sell = `<button class="pb sell${armed ? ' arm' : ''}${other ? ' dis' : ''}" data-a="sell">${armed ? '정말?' : t.state === 'build' ? '취소' : '💲판매'}<i>+${g.sellValue(t)}G</i></button>`;
  // 모든 탑 강화 (공용)
  const glob = ['atk', 'spd', 'gold'].map(k => {
    const G = GLOBAL[k], max = my().glob[k] >= g.gMax(k);
    return `<button class="gb${g.canG(k, me) ? '' : ' dis'}" data-a="g_${k}">${G.icon}<i>Lv${my().glob[k]}</i><b>${max ? '최대' : g.gCost(k, me) + 'G'}</b></button>`;
  }).join('');
  const ks = keyStat(t.type, s);
  const chipTxt = t.chip ? ` <span style="color:${chipCol(t.chip.gr)}">${chipName(t.chip)}</span>` : '';
  const buff = s.buff ? ` <span class="up">🚩+${Math.round(s.buff.bd * 100)}%</span>` : '';
  const html = `<div class="ph"><span class="pic">${towerIcon(t)}</span><span class="pn"><b>${t.et >= 3 || prime ? MY.name : E1 ? E1.name : T.name}</b> <em>${prime ? '태초' : t.et >= 3 ? '신화' : stageOf(t) + '단계'}</em>${g.mp ? ` <em style="color:${OWN_COL[t.owner]}">${other ? OWN_NAME[t.owner] + ' 탑' : '내 탑'}</em>` : ''}<br><span class="ps">${ks[0]} <b>${ks[1]}</b>${buff}${chipTxt} · ${T.noAtk ? (T.mine ? `번 골드 ${Math.round(t.earned)}G` : `범위 ${s.range.toFixed(1)}`) : `사거리 ${s.range.toFixed(1)} · 처치 ${t.kills}`}</span></span><button class="px" data-a="x">✕</button></div>
<div class="pbar${busy ? '' : ' hide'}"><div class="pf ${t.state === 'build' ? 'bd' : 'ug'}"></div><span class="pt"></span></div>
${prime ? `<div class="tree"><div class="mr">🌟 신화 탑 2개 › 🚽 태초 변기탑 · 1인당 1개</div></div>` : `<div class="tree"><div class="lvrow">${lvChip(1)}<span class="sep">›</span>${lvChip(2)}<span class="sep">›</span>${lvChip(3)}<span class="sep">› 진화 ▼</span>${g.mp && t.et >= 2 ? `<span class="lv my${t.et >= 3 ? ' done' : ''}">🌟신화</span>` : ''}</div><div class="brs">${brs}</div></div>`}
<div class="pd">${desc}</div>${awRow(t)}${mythRow(t, mate, other)}${primeRow(t, pmate, other)}
<div class="prow"><button class="pm${mainDis ? ' dis' : ''} ${mainCls}" data-a="up">${main}</button>${freeB}${tgt}${sell}</div>
<div class="pg"><span class="pgl">모든 탑 강화</span>${glob}</div>`;
  if (html !== popSig) { popSig = html; popEl.innerHTML = html; popPos = ''; }
  if (!popEl.classList.contains('show')) popEl.classList.add('show');
  placePop();
  updatePopBar();
}
// 신화 합체 안내 줄 (협동, 내 5단계 탑): 옆 칸 짝이 없거나 개수가 꽉 찼을 때
function mythRow(t, mate, other) {
  if (!g.mp || other || t.et !== 2 || t.state !== 'ready') return '';
  const n = g.mythN(me), cap = g.mythCap();
  if (!mate) return `<div class="mr">🌟 같은 종류 5단계 탑을 옆 칸(상하좌우)에 지으면 신화 합체 · ${n}/${cap}</div>`;
  if (n >= cap) return `<div class="mr warn">🌟 신화 ${n}/${cap} · ${cap < L.MYTH_CFG.max ? `${(Math.floor(g.wave / L.MYTH_CFG.every) + 1) * L.MYTH_CFG.every}웨이브에 1개 더` : '최대예요'}</div>`;
  return '';
}
// 태초 합체 안내 줄 (협동, 내 신화 탑): 옆 칸에 신화 탑이 없거나 이미 변기탑이 있을 때
function primeRow(t, pmate, other) {
  if (!g.mp || other || t.et !== 3 || t.type === 'toilet' || t.state !== 'ready') return '';
  const n = g.primeN(me);
  if (n >= L.PRIME_CFG.max) return `<div class="mr warn">🚽 태초 변기탑은 1개까지 (이미 있어요)</div>`;
  if (!pmate) return `<div class="mr">🚽 내 신화 탑 2개를 옆 칸(상하좌우)에 붙이면 태초 합체 · 0/1</div>`;
  return '';
}
// 각성 퀘스트 줄 (협동). 숫자·막대는 updatePopBar에서 바꿈 (창을 다시 만들지 않게)
const fmtN = v => Math.floor(v).toLocaleString('ko-KR');
function awRow(t) {
  if (!g.mp || !L.FEAT.awaken || t.state === 'build' || !L.AWAKEN[t.type]) return '';
  const A = L.AWAKEN[t.type];
  if (t.awk) return `<div class="aw on">✨ 각성 완료! ${A.desc}</div>`;
  return `<div class="aw"><span class="awt">✨ 각성 · ${A.qn} <b></b></span><span class="awb"><i></i></span></div>`;
}
function updateAw() {
  const el = popEl.querySelector('.aw:not(.on)'); if (!el || !sel) return;
  if (!L.AWAKEN[sel.type]) return;
  const A = L.AWAKEN[sel.type], v = Math.min(sel.ap || 0, A.goal), txt = `${fmtN(v)} / ${fmtN(A.goal)}`;
  const b = el.querySelector('b'); if (b.textContent !== txt) b.textContent = txt;
  el.querySelector('i').style.width = (v / A.goal * 100).toFixed(1) + '%';
}
// 창 위치: 탑이 위쪽이면 탑 아래에, 아래쪽이면 탑 위에. 맵 안에서 넘치지 않게.
function placePop() {
  if (!sel) return;
  const key = [sel.id, W, H, ts, camX, camY].join('|');
  if (popPos === key) return;
  popPos = key;
  const pw = popEl.offsetWidth, ph = popEl.offsetHeight, x = X(sel.x), y = Y(sel.y);
  let left = Math.max(4, Math.min(W - pw - 4, x - pw / 2));
  let top = y < (H + hudH) / 2 ? y + ts * .65 : y - ts * 1.45 - ph;
  top = Math.max(hudH + 2, Math.min(H - ph - 4, top));
  popEl.style.left = Math.round(left) + 'px'; popEl.style.top = Math.round(top) + 'px';
}
function updatePopBar() {
  if (!sel || sel.dead || !popEl.classList.contains('show')) return;
  if (g.mp) updateAw();
  const bar = popEl.querySelector('.pbar'); if (!bar) return;
  const t = sel;
  if (t.state === 'ready') { if (!bar.classList.contains('hide')) popSig = ''; return; }
  bar.querySelector('.pf').style.width = Math.round(Math.min(1, t.bt / t.btMax) * 100) + '%';
  const txt = `${t.state === 'build' ? '🔨 건설 중' : '⬆ 강화 공사 중'} ${Math.ceil(t.btMax - t.bt)}초`;
  const pt = bar.querySelector('.pt'); if (pt.textContent !== txt) pt.textContent = txt;
}
function popWarn(m) { popMsg = m; popMsgT = 2.5; popSig = ''; }
popEl.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || !sel) return;
  const a = b.dataset.a, t = sel, busy = t.state !== 'ready';
  if (a === 'x') { select(null); return; }
  if (t.owner !== me && (a === 'up' || a === 'tg' || a === 'sell' || /^b\d$/.test(a))) { popWarn(`${OWN_NAME[t.owner]} 탑은 ${OWN_NAME[t.owner]}만 바꿀 수 있어요`); renderPop(); return; }
  if (t.type === 'toilet' && (a === 'up' || /^b\d$/.test(a))) { popWarn('🚽 태초 변기탑이에요! 가장 높은 단계예요'); renderPop(); return; }
  if (a === 'up') {
    if (g.mp && t.et === 3 && g.primeMate(t)) {
      if (busy) popWarn('공사가 끝나야 해요');
      else if (g.primeN(me) >= L.PRIME_CFG.max) popWarn('태초 변기탑은 1개까지예요');
      else if (!doCmd({ a: 'prime', id: t.id })) popWarn('골드가 부족해요');
    }
    else if (t.et >= 3) popWarn(g.mp ? '내 신화 탑 2개를 옆 칸에 붙이면 🚽 태초 합체!' : '신화 탑이에요! 더 올릴 수 없어요');
    else if (g.mp && t.et === 2 && g.mythMate(t)) {
      if (busy) popWarn('공사가 끝나야 해요');
      else if (g.mythN(me) >= g.mythCap()) popWarn(`신화 탑은 지금 ${g.mythCap()}개까지 · 10웨이브마다 1개 더`);
      else if (!doCmd({ a: 'myth', id: t.id })) popWarn('골드가 부족해요');
    }
    else if (t.et >= 2) popWarn(g.mp ? '같은 종류 5단계 탑을 옆 칸에 지으면 신화 합체!' : '이미 최종 단계예요!');
    else if (busy) popWarn('공사가 끝나야 해요');
    else if (t.et === 1) { if (!doCmd({ a: 'evo2', id: t.id })) popWarn('골드가 부족해요'); }
    else if (t.lv < 3) { if (!doCmd({ a: 'up', id: t.id })) popWarn('골드가 부족해요'); }
    else if (evoPick < 0) popWarn('위의 3갈래 중 하나를 먼저 누르세요');
    else if (doCmd({ a: 'evo', id: t.id, i: evoPick })) evoPick = -1; else popWarn('골드가 부족해요');
  } else if (a[0] === 'b') {
    const i = +a[1];
    if (t.evo >= 0) popWarn(t.evo === i ? '이 갈래로 진화했어요' : '다른 갈래로 진화해서 고를 수 없어요');
    else if (t.lv < 3) { evoPick = -1; popWarn(`Lv3이 되면 고를 수 있어요 · ${EVO[t.type][i].icon}${EVO[t.type][i].short}: ${EVO[t.type][i].desc}`); }
    else evoPick = evoPick === i ? -1 : i;
  } else if (a === 'free') {
    if (busy) popWarn('공사가 끝나야 해요');
    else if (t.lv === 3 && t.evo < 0 && evoPick < 0) popWarn('위의 3갈래 중 하나를 먼저 누르세요');
    else if (doCmd({ a: 'item', k: 'free', id: t.id, i: evoPick })) evoPick = -1;
    else popWarn('지금은 쓸 수 없어요');
  } else if (a === 'tg') doCmd({ a: 'tg', id: t.id });
  else if (a === 'tgn') popWarn(TOWER[t.type].noAtk ? '이 탑은 공격하지 않아요' : '사거리 안 적 모두에게 효과를 줘요');
  else if (a === 'sell') {
    if (sellArm > 0 || t.state === 'build') { doCmd({ a: 'sell', id: t.id }); select(null); sellArm = 0; return; }
    sellArm = 2;
  } else if (a.startsWith('g_')) {
    const k = a.slice(2);
    if (!doCmd({ a: 'g', k })) popWarn(my().glob[k] >= g.gMax(k) ? '최대 단계예요' : '골드가 부족해요');
  }
  popSig = ''; handleEvents(); renderPop();
});

// ---------- 정보창 (2줄) ----------
let infoSig = '';
const plain = h => h.replace(/<br>/g, ' · ');
function previewLines() {
  if (g.isOver()) return ['', ''];
  if (g.phase === 'cards') return [`<b>🃏 카드 고르기</b> · ${Math.max(0, Math.ceil(g.timer))}초`, '둘 다 고르면 다음 웨이브 준비 · 안 고르면 20초 뒤 무작위'];
  if (itemMode) return [`<b>${itemName(itemMode)}</b>`, `<span class="up">${ITEM_HINT[itemMode.k]}</span> <span class="k">· 빈 곳을 누르면 취소</span>`];
  const nw = g.phase === 'prep' || g.phase === 'countdown' ? 1 : g.wave + 1;
  if (nw > g.maxWave) return [`<b>마지막 웨이브!</b> 남은 적 ${g.remaining()}`, '버텨라! 최종 보스를 막으면 승리'];
  const wi = g.waveInfo ? g.waveInfo(nw) : L.waveInfo(nw);
  const when = g.phase === 'break' || g.phase === 'countdown' ? ` · ${Math.ceil(g.timer)}초 뒤` : g.phase === 'prep' ? ' · 첫 타워 완성 후' : '';
  const tags = [...new Set(wi.groups.map(q => ENEMY[q.t].tag))].join('/');
  return [`<b>다음 ${nw}웨이브</b>${when} <span class="${wi.boss ? 'boss' : 'k'}">(${tags})</span>`,
    `<span class="${wi.boss ? 'boss' : ''}">${wi.groups.map(q => `${ENEMY[q.t].icon}${ENEMY[q.t].name}×${q.n}`).join(' ')}</span>`];
}
function renderInfo() {
  let l1 = '', l2 = '';
  if (infoTip && infoTipT > 0) {
    const b = infoTip.b;
    l1 = `<b>${b.ic} ${b.tip ? b.tip[0] : b.nm}</b>${b.co !== undefined && b.co !== '' ? ` <span class="k">${typeof b.co === 'number' ? b.co + 'G' : b.co}</span>` : ''}`;
    l2 = (infoTip.warn ? `<span class="warn">${infoTip.warn}</span> · ` : '') + `<span class="d">${b.tip ? plain(b.tip[1]) : ''}</span>`;
  } else if (buildType) {
    const T = TOWER[buildType], s = L.statsOf(buildType, 1, -1, my().glob);
    l1 = `<b>${T.icon} ${T.name}</b> <span class="k">${T.cost}G · ⏱건설 ${T.build}초 · ${statLine(s, buildType)}</span>`;
    l2 = my().gold < T.cost ? `<span class="warn">골드가 부족해요</span>` : ghost ? `<span class="up">같은 칸을 한 번 더 누르면 건설!</span> <span class="d">${T.desc}</span>` : `<span class="d">${T.desc} · 밝은 길 옆 칸을 누르세요</span>`;
  } else {
    const pv = previewLines();
    const pc = matchMedia('(pointer:fine)').matches;
    l1 = pv[0];
    l2 = pv[1] + (g.phase === 'prep' ? ` <span class="k">· 아래 버튼으로 타워를 고르고 밝은 길 옆 칸에 지으세요</span>` : sel ? ` <span class="k">· 지은 탑을 누르면 강화·진화 창</span>` : pc ? ` <span class="k">· 1~0 타워 · Q/W/E 스킬 · Space 다음 · Esc 취소</span>` : '');
  }
  const h = `<div class="l1">${l1}</div><div class="l2">${l2}</div>`;
  if (h !== infoSig) { infoSig = h; infoEl.innerHTML = h; }
}

// ---------- HUD ----------
const hud = {};
function setTxt(id, v) { if (hud[id] !== v) { hud[id] = v; $(id).textContent = v; } }
function setHtml(id, v) { if (hud[id] !== v) { hud[id] = v; $(id).innerHTML = v; } }
function renderHud() {
  setTxt('hWave', `${DIFF[diff].icon}${g.wave}/${g.endless ? '∞' : g.maxWave}`);
  const gb = my().goldT > 0; if (hud.gb !== gb) { hud.gb = gb; $('sGold').classList.toggle('buff', gb); }
  setTxt('hEnemy', g.phase === 'wave' ? g.remaining() + '' : '0');
  setTxt('hLives', g.lives + '');
  setTxt('hGold', Math.floor(my().gold) + '');
  const nb = $('bNext');
  let txt, dis = false;
  if (g.phase === 'prep') { txt = '타워<br>먼저'; dis = true; }
  else if (g.phase === 'countdown') txt = '바로<br>시작 ▶';
  else if (g.phase === 'break') { const b = g.nextBonus(); txt = `다음 ▶<br>+${b}G`; }
  else if (g.phase === 'wave') { txt = '진행 중'; dis = true; }
  else if (g.phase === 'cards') { txt = '카드<br>고르기'; dis = true; }
  else { txt = '끝'; dis = true; }
  setHtml('bNext', txt); nb.classList.toggle('dis', dis);
}

// ===== 스킬 버튼: 맵 오른쪽 위 구석 (누르면 사용, 꾹 누르면 자동/수동 전환) =====
const skEl = $('skills'), invEl = $('inv'), cardsEl = $('cards');
skEl.innerHTML = SKILLS.map(k => `<button class="sk" data-k="${k}"><span class="ic">${SKILL[k].icon}</span><span class="cdo"></span><span class="cdt"></span><span class="au">자동</span><span class="ex"></span></button>`).join('') + '<button id="rsb"></button>';
const skBtns = [...skEl.querySelectorAll('.sk')], rsbEl = $('rsb');
const skSig = {};
function renderSkills() {
  const p = my(), ex = k => p.sx && p.sx[k] > 0 && g.wave <= p.sxw[k] ? p.sx[k] : 0;
  for (const el of skBtns) {
    const k = el.dataset.k, s = p.sk[k], S = SKILL[k];
    const sig = [Math.ceil(Math.max(0, s.cd) * 10), s.auto, g.canSkill(k, me), aimSkill === k, ex(k), rsMode && s.cd > 0].join('|');
    if (skSig[k] === sig) continue; skSig[k] = sig;
    el.querySelector('.cdo').style.height = (Math.max(0, s.cd) / S.cd * 100) + '%';
    el.querySelector('.cdt').textContent = s.cd > 0 ? Math.ceil(s.cd) : '';
    el.classList.toggle('auto', s.auto);
    el.classList.toggle('ready', g.canSkill(k, me));
    el.classList.toggle('aim', aimSkill === k);
    el.classList.toggle('hasex', ex(k) > 0); el.querySelector('.ex').textContent = '+' + ex(k);
    el.classList.toggle('rsable', rsMode && s.cd > 0);
  }
  // 스킬 초기화 보관 버튼 (협동)
  const rs = p.rs || 0, rt = rsMode ? '스킬을 고르세요 ✕' : `☄️ 스킬 초기화 ×${rs}`;
  rsbEl.classList.toggle('show', rs > 0 && !g.isOver()); rsbEl.classList.toggle('on', rsMode);
  if (rsbEl.textContent !== rt) rsbEl.textContent = rt;
  if (rs <= 0 && rsMode) rsMode = false;
}
let rsMode = false;
rsbEl.addEventListener('click', () => { rsMode = !rsMode; aimSkill = null; if (rsMode) banner('☄️ 스킬 초기화', '대기 중인 스킬을 누르면 바로 쓸 수 있게 돼요', false, 2); renderSkills(); });
function skillTip(k, warn) {
  const S = SKILL[k];
  infoTip = { b: { ic: S.icon, nm: S.name, tip: [S.name + (my().sk[k].auto ? ' (자동)' : ''), `${S.desc}<br>누르면 사용 · 꾹 누르면 자동/수동`] }, warn }; infoTipT = 3;
}
function toggleAutoSkill(k) {
  const S = SKILL[k], on = !my().sk[k].auto;
  doCmd({ a: 'auto', k, v: on });
  rec.auto[k] = on; saveRec(rec);
  if (aimSkill === k) aimSkill = null;
  banner(`${S.icon} ${S.name} ${on ? '자동 켬' : '수동으로'}`, on ? '쿨타임마다 알아서 써요 (꾹 누르면 꺼져요)' : '버튼을 눌러 직접 써요', false, 1.8);
  try { if (navigator.vibrate) navigator.vibrate(30); } catch (e) {}
  renderSkills();
}
function useSkill(k) {
  if (g.isOver()) return;
  const s = my().sk[k];
  if (rsMode) {
    if (s.cd <= 0) { skillTip(k, '이미 쓸 수 있는 스킬이에요'); return; }
    rsMode = false; doCmd({ a: 'rs', k }); handleEvents(); renderSkills(); return;
  }
  if (aimSkill === k) { aimSkill = null; banner('메테오 취소', '', false, .8); renderSkills(); return; }
  if (s.cd > 0) { skillTip(k, `쿨타임 ${Math.ceil(s.cd)}초 남았어요`); return; }
  if (!g.canSkill(k, me)) { skillTip(k, '적이 나왔을 때만 쓸 수 있어요'); return; }
  if (k === 'meteor') { setBuild(null); select(null); aimSkill = k; banner('☄️ 메테오', '떨어뜨릴 곳을 맵에서 누르세요', false, 2); renderSkills(); return; }
  doCmd({ a: 'sk', k }); handleEvents(); renderSkills();
}
let pressK = null, pressTimer = 0, pressLong = false;
skEl.addEventListener('pointerdown', e => {
  const el = e.target.closest('.sk'); if (!el) return;
  e.preventDefault(); pressK = el.dataset.k; pressLong = false;
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => { if (pressK) { pressLong = true; toggleAutoSkill(pressK); } }, 450);
});
function endPress(cancel) { if (!pressK) return; clearTimeout(pressTimer); const k = pressK; pressK = null; if (!pressLong && !cancel) useSkill(k); }
skEl.addEventListener('pointerup', () => endPress(false));
skEl.addEventListener('pointercancel', () => endPress(true));
skEl.addEventListener('pointerleave', () => endPress(true));
skEl.addEventListener('contextmenu', e => e.preventDefault());

// ===== 협동: 카드 고르기 (5웨이브마다, 사람마다 3장 중 1장) =====
const GK = ['atk', 'spd', 'gold'], RAR = ['일반', '희귀', '전설'];
// 칩 이름·색: 등급 6단계 (신화는 무지개, 추가 옵션 표시)
const chipCol = gr => gr === 5 ? '#ff80ab' : L.CHIP_GR[gr].col;
function chipName(ch, opt) {
  const H = L.CHIP[L.CHIPS[ch.c]], G = L.CHIP_GR[ch.gr];
  return `${H.icon} ${G.name} ${H.name}${opt !== false && ch.x >= 0 ? ` (+${L.CHIP_X[ch.x]})` : ''}`;
}
function cardInfo(c) {
  const C = L.CARD[c.k];
  let d = '', ic = C.icon;
  if (c.k === 'gold') d = `골드 <b>+${c.v}G</b>`;
  else if (c.k === 'heal') d = `같이 쓰는 목숨<br><b>+${c.v}</b>`;
  else if (c.k === 'reset') d = `스킬 하나 대기시간<br><b>바로 끝</b><br>(버튼으로 보관)`;
  else if (c.k === 'extra') { const S = SKILL[SKILLS[c.v]]; ic = S.icon; d = `<b>${S.name}</b><br>5웨이브 안에<br>한 번 더 쓰기`; }
  else if (c.k === 'glob') { const G = GLOBAL[GK[c.v]], st = g.mp && G.mpStep && my().glob[GK[c.v]] >= G.max ? G.mpStep : G.step; ic = G.icon; d = `<b>${G.short}</b><br>무료 1단계<br>(${G.desc.replace('모든 타워 ', '').replace(/\+\d+%/, '+' + Math.round(st * 100) + '%')})`; }
  else if (c.k === 'free') d = `내 탑 하나<br><b>공짜로 한 단계</b><br>강화`;
  else if (c.k === 'accel') d = `내 탑 하나<br>각성 진행<br><b>+${Math.round(L.CARD_CFG.accel * 100)}%</b>`;
  else if (c.k === 'chip') { const ch = L.chipUnpack(c.v), H = L.CHIP[L.CHIPS[ch.c]]; ic = H.icon; d = `${H.desc}${ch.x >= 0 ? `<br><b>+${L.CHIP_X[ch.x]}</b>` : `<br>세기 <b>×${L.CHIP_GR[ch.gr].mul}</b>`}`; }
  else if (c.k === 'chest') d = `등급별 칩 1개!<br><b>꽝 없음</b>`;
  return { ic, nm: c.k === 'chip' ? L.CHIP[L.CHIPS[L.chipUnpack(c.v).c]].name + ' 칩' : c.k === 'extra' ? '스킬 추가' : C.name, d };
}
let cardSig = '';
function renderCards() {
  const C = g.cards, on = g.mp && g.phase === 'cards' && C && C.hand && C.hand[me] && !g.isOver();
  if (!on) { if (cardsEl.classList.contains('show')) { cardsEl.classList.remove('show'); cardSig = ''; } return; }
  const mine = C.pick[me], fr = C.pick[1 - me], sec = Math.max(0, Math.ceil(g.timer));
  const sig = [g.wave, JSON.stringify(C.hand[me]), mine, fr, sec].join('|');
  if (sig !== cardSig) {
    cardSig = sig;
    const cards = C.hand[me].map((c, i) => { const f = cardInfo(c), gr = c.k === 'chip' ? L.chipUnpack(c.v).gr : -1;
      return `<button class="card ${gr >= 0 ? 'cg' + gr : 'r' + c.r}${mine === i ? ' pick' : mine >= 0 ? ' dim' : ''}" data-i="${i}"><span class="ci">${f.ic}</span><span class="cn">${f.nm}</span><span class="cr">${gr >= 0 ? L.CHIP_GR[gr].name : RAR[c.r]}</span><span class="cd">${f.d}</span></button>`; }).join('');
    const who = mine < 0 ? `${sec}초 안에 안 고르면 무작위로 골라져요` : fr >= 0 || fr == null ? '다음 웨이브 준비!' : `${OWN_NAME[1 - me]}가 고르는 중...`;
    cardsEl.innerHTML = `<div class="cbx"><h3>🃏 ${g.wave}웨이브 돌파! 카드 1장</h3><p class="ct">${mine < 0 ? '하나를 눌러 고르세요' : '골랐어요!'}</p><div class="tbar"><i></i></div><div class="row">${cards}</div><p class="who">${who}</p></div>`;
  }
  const bar = cardsEl.querySelector('.tbar i'); if (bar) bar.style.width = Math.max(0, g.timer / L.CARD_CFG.time * 100) + '%';
  if (!cardsEl.classList.contains('show')) cardsEl.classList.add('show');
}
cardsEl.addEventListener('click', e => {
  const b = e.target.closest('.card'); if (!b || !g.cards || g.cards.pick[me] >= 0) return;
  const i = +b.dataset.i;
  if (doCmd({ a: 'card', i })) { if (isGuest()) g.cards.pick[me] = i; cardSig = ''; handleEvents(); renderCards(); }
});

// ===== 협동: 탑에 쓸 아이템 (무료 강화·각성 가속·칩). 누르면 '탑 고르기' 모드 =====
let itemMode = null, invSig = '';
function itemName(it) {
  if (it.k === 'free') return '⬆️ 무료 강화';
  if (it.k === 'accel') return '🔥 각성 가속';
  return chipName(L.chipUnpack(it.v), false) + ' 칩';
}
const itemKey = it => it.k + (it.k === 'chip' ? it.v : '');
function renderInv() {
  const inv = (g.mp && my().inv) || [], groups = new Map();
  for (const it of inv) { const k = itemKey(it); const q = groups.get(k); if (q) q.n2++; else groups.set(k, { it, n2: 1 }); }
  const mk = itemMode ? itemKey(itemMode) : '', mn = g.mythN(me), mc = g.mythCap(), pn = g.primeN(me);
  const sig = [...groups.keys()].map(k => k + groups.get(k).n2).join(',') + '|' + mk + g.isOver() + mn + '/' + mc + 'p' + pn;
  if (sig === invSig) return;
  invSig = sig;
  if (itemMode && !groups.has(mk)) itemMode = null;
  invEl.innerHTML = g.isOver() ? '' : `<span class="mc${mn ? ' on' : ''}">🌟 신화 ${mn}/${mc}</span>` + (pn || mn >= 2 ? `<span class="mc${pn ? ' on' : ''}">🚽 ${pn}/1</span>` : '') + [...groups.entries()].map(([k, q]) => `<button class="${k === mk ? 'on' : ''}" data-k="${k}">${itemName(q.it)}${q.n2 > 1 ? ' ×' + q.n2 : ''}</button>`).join('');
}
const ITEM_HINT = { free: '무료로 강화할 내 탑을 누르세요', accel: '각성을 앞당길 내 탑을 누르세요', chip: '칩을 끼울 내 탑(공격 탑 3단계 이상)을 누르세요' };
function startItem(it) {
  itemMode = it; setBuild(null); select(null); aimSkill = null; rsMode = false; invSig = '';
  banner(itemName(it), ITEM_HINT[it.k] + ' · 빈 곳을 누르면 취소', false, 2.6);
}
invEl.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const it = (my().inv || []).find(x => itemKey(x) === b.dataset.k); if (!it) return;
  if (itemMode && itemKey(itemMode) === b.dataset.k) { itemMode = null; invSig = ''; return; }
  startItem(it);
});
// 칩을 못 끼우는 이유 (같은 종류 칩이 이미 있을 때)
function chipNo(t, v) {
  const it = L.chipUnpack(v), C = t.chip;
  if (C && C.gr >= 4 && it.gr === C.gr) return `${L.CHIP_GR[C.gr].name} 칩은 더 못 올려요`;
  return `이미 더 좋은 ${L.CHIP[L.CHIPS[C.c]].name} 칩이 있어요`;
}
// 고른 탑에 아이템 쓰기. 무료 강화로 진화(3갈래)하려면 창에서 갈래를 고른 뒤 ⬆️무료 버튼
function tapItem(t) {
  const it = itemMode;
  if (!t) { itemMode = null; invSig = ''; toast('취소 · 아이템은 오른쪽 위에 보관돼요'); return; }
  if (t.owner !== me) { toast('내 탑만 고를 수 있어요'); return; }
  if (it.k === 'free' && t.state === 'ready' && t.lv === 3 && t.evo < 0) { itemMode = null; invSig = ''; select(t); popWarn('위의 갈래를 고른 뒤 ⬆️무료 버튼을 누르세요'); renderPop(); return; }
  if (!g.canItem(me, it.k, t, it.v)) {
    toast(it.k === 'free' ? (t.et >= 2 ? '이미 최종 단계예요' : '공사가 끝난 탑만 돼요')
      : it.k === 'chip' ? (TOWER[t.type].noAtk ? '금광·깃발탑에는 못 끼워요' : t.lv < 3 ? '3단계 이상 탑만 끼울 수 있어요' : t.state === 'build' ? '공사가 끝나야 해요' : chipNo(t, it.v))
      : t.state === 'build' ? '공사가 끝나야 해요' : '이미 각성한 탑이에요');
    return;
  }
  if (doCmd({ a: 'item', k: it.k, c: it.v, id: t.id })) { itemMode = null; invSig = ''; handleEvents(); }
}

// ---------- 전체 화면 ----------
function isFull() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
function fullFail() { banner('전체 화면을 쓸 수 없어요', '이 화면(앱)에서는 막혀 있어요', false, 2.5); }
function toggleFull() {
  const d = document, el = d.documentElement;
  try {
    if (isFull()) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); return; }
    const f = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!f || d.fullscreenEnabled === false) { fullFail(); return; }
    const p = f.call(el, { navigationUI: 'hide' });
    if (p && p.catch) p.catch(fullFail);
  } catch (err) { fullFail(); }
}
function onFullChange() { const on = isFull(); $('bFull').textContent = on ? '해제' : '전체'; $('bFull').classList.toggle('on', on); }
document.addEventListener('fullscreenchange', onFullChange);
document.addEventListener('webkitfullscreenchange', onFullChange);

// ---------- 조작 ----------
function setBuild(k) { buildType = k; ghost = null; if (k) sel = null; infoTip = null; sellArm = 0; cmdSig = ''; popSig = ''; }
function select(t) { if (t !== sel) evoPick = -1; sel = t; sellArm = 0; infoTip = null; popMsgT = 0; if (t) { buildType = null; ghost = null; } cmdSig = ''; popSig = ''; popPos = ''; renderPop(); }
function tileAt(e) {
  const r = cv.getBoundingClientRect(); const x = (e.clientX - r.left - ox) / ts + camX, y = (e.clientY - r.top - oy) / ts + camY;
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
  return { c: Math.floor(x), r: Math.floor(y) };
}
// 지으면 건설 모드만 끝내고 창은 띄우지 않는다 (시간 막대는 맵 위에 보임)
function tryBuild(tl, keep) {
  const T = TOWER[buildType];
  if (my().gold < T.cost) { infoTip = null; toast('골드가 부족해요'); return; }
  const t = doCmd({ a: 'build', k: buildType, c: tl.c, r: tl.r });
  if (t) { ghost = null; if (!keep || my().gold < T.cost) buildType = null; cmdSig = ''; }
}
function toast(m) { toastMsg = m; toastT = 1.6; banner(m, '', false, 1.2); }

// 큰 맵: 손가락으로 끌면 화면 이동, 거의 안 움직이고 떼면 탭(탑 짓기·고르기). 미니맵을 누르거나 끌면 그곳으로.
let drag = null;
const DRAG_PX = 12;
cv.addEventListener('pointermove', e => {
  if (drag && e.pointerId === drag.id) {
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (drag.mm) { mmGo(x, y); return; }
    if (!drag.moved && Math.hypot(x - drag.x0, y - drag.y0) > DRAG_PX) { drag.moved = true; ghost = null; hover = null; }
    if (drag.moved) { camX = drag.cx - (x - drag.x0) / ts; camY = drag.cy - (y - drag.y0) / ts; clampCam(); }
    return;
  }
  if (e.pointerType === 'mouse') hover = tileAt(e);
});
cv.addEventListener('pointerleave', () => { hover = null; });
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (!big) { tapAt(e); return; }
  if (drag) return;   // 두 번째 손가락은 무시
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  drag = { id: e.pointerId, x0: x, y0: y, cx: camX, cy: camY, moved: false, mm: inMm(x, y), shift: e.shiftKey, type: e.pointerType };
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  if (drag.mm) mmGo(x, y);
});
function endDrag(e, cancel) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null;
  if (!cancel && !d.moved && !d.mm) tapAt(e);
}
cv.addEventListener('pointerup', e => endDrag(e, false));
cv.addEventListener('pointercancel', e => endDrag(e, true));
// PC 마우스 휠로도 위아래 이동
cv.addEventListener('wheel', e => { if (!big) return; e.preventDefault(); camX += e.deltaX / ts; camY += e.deltaY / ts; clampCam(); }, { passive: false });
function tapAt(e) {
  if (g.isOver()) return;
  if (aimSkill) {
    const r = cv.getBoundingClientRect(), x = (e.clientX - r.left - ox) / ts + camX, y = (e.clientY - r.top - oy) / ts + camY;
    if (x >= 0 && y >= 0 && x < COLS && y < ROWS && !doCmd({ a: 'sk', k: aimSkill, x, y })) toast('지금은 쓸 수 없어요');
    aimSkill = null; handleEvents(); renderSkills(); return;
  }
  const tl = tileAt(e);
  if (itemMode) { tapItem(tl && g.towerAt(tl.c, tl.r)); return; }
  if (buildType) {
    if (!tl) { setBuild(null); return; }
    const t0 = g.towerAt(tl.c, tl.r);
    if (t0) { select(t0); return; }
    if (!g.tileFree(tl.c, tl.r)) { ghost = tl; return; }
    if (e.pointerType === 'mouse' || (ghost && ghost.c === tl.c && ghost.r === tl.r)) tryBuild(tl, e.shiftKey);
    else ghost = tl;
    return;
  }
  if (!tl) { select(null); return; }
  const t = g.towerAt(tl.c, tl.r);
  select(t && t === sel ? null : t || null);
}
cv.addEventListener('contextmenu', e => { e.preventDefault(); setBuild(null); select(null); });

addEventListener('keydown', e => {
  if (e.repeat && e.code === 'Space') return;
  if (e.key >= '0' && e.key <= '9') { const k = TYPES[e.key === '0' ? 9 : +e.key - 1]; if (k) setBuild(buildType === k ? null : k); }
  else if (e.code === 'Space') { e.preventDefault(); callNext(); }
  else if (e.code === 'KeyQ' || e.code === 'KeyW' || e.code === 'KeyE') { const k = SKILLS['QWE'.indexOf(e.code[3])]; if (e.shiftKey) toggleAutoSkill(k); else useSkill(k); }
  else if (e.key === 'Escape') { setBuild(null); select(null); aimSkill = null; }
});
function callNext() { if (g.canCall()) { doCmd({ a: 'next' }); handleEvents(); } }
$('bNext').addEventListener('click', callNext);
function setPaused(v) { paused = v; $('bPause').classList.toggle('on', paused); $('bPause').textContent = paused ? '▶' : '⏸'; }
function setSpeed(v) { speed = v; $('bSpeed').textContent = speed + 'x'; $('bSpeed').classList.toggle('on', speed === 2); }
$('bPause').addEventListener('click', () => { autoPaused = false; doCmd({ a: 'pause', v: !paused }); });
$('bSpeed').addEventListener('click', () => doCmd({ a: 'speed', v: speed === 1 ? 2 : 1 }));
$('bFull').addEventListener('click', toggleFull);
$('oBtn').addEventListener('click', () => { if (!net) newGame(); else if (net.role === 'host') newMpGame(); });
$('oMenu').addEventListener('click', () => { if (net) leaveMp(); showStart(); });
addEventListener('resize', () => { document.body.classList.toggle('land', innerWidth > innerHeight && innerWidth >= 700); cmdSig = ''; });
if (window.ResizeObserver) { const ro = new ResizeObserver(() => layout()); ro.observe(stage); ro.observe($('hud')); }
document.addEventListener('visibilitychange', () => { last = performance.now(); });

// ===== 명령: 혼자 하기·방장은 바로 실행, 친구는 방장에게 보냄 =====
const findT = id => g.towers.find(t => t.id === id) || null;
function applyCmd(c, o) {
  if (!c || typeof c.a !== 'string') return false;
  const t = c.id != null ? findT(c.id) : null;
  if (c.id != null && (!t || t.owner !== o)) return false;
  switch (c.a) {
    case 'build': return !!(TOWER[c.k] && g.build(c.k, c.c | 0, c.r | 0, o));
    case 'up': return g.upgrade(t);
    case 'evo': return c.i >= 0 && c.i <= 2 && g.evolve(t, c.i | 0);
    case 'evo2': return g.evolve2(t);
    case 'myth': return !!g.mythMerge && g.mythMerge(t);
    case 'prime': return !!g.primeMerge && g.primeMerge(t);
    case 'sell': g.sell(t); return true;
    case 'tg': g.cycleTarget(t); return true;
    case 'g': return !!GLOBAL[c.k] && g.buyG(c.k, o);
    case 'sk': return !!SKILL[c.k] && g.cast(c.k, typeof c.x === 'number' ? c.x : null, typeof c.y === 'number' ? c.y : null, o);
    case 'auto': if (!SKILL[c.k]) return false; g.pl[o].sk[c.k].auto = !!c.v; return true;
    case 'next': if (!g.canCall()) return false; g.callNext(); return true;
    case 'pause': setPaused(!!c.v); autoPaused = false; return true;
    case 'speed': setSpeed(c.v === 2 ? 2 : 1); return true;
    case 'card': return c.i >= 0 && c.i <= 2 && g.pickCard(o, c.i | 0);
    case 'item': return !!g.useItem && g.useItem(o, c.k, t, typeof c.c === 'number' ? c.c : undefined, typeof c.i === 'number' ? c.i : -1);
    case 'rs': return !!g.resetSkill && g.resetSkill(o, c.k);
    case 'bye': if (o === 1) { guestGone = true; autoPaused = false; setPaused(false); banner('친구가 방에서 나갔어요', '혼자 계속할 수 있어요', false, 3); } return true;
  }
  return false;
}
// 친구 화면에서 미리 확인 (실제 실행은 방장 화면에서)
function checkCmd(c) {
  const t = c.id != null ? findT(c.id) : null;
  if (c.id != null && (!t || t.owner !== me)) return false;
  switch (c.a) {
    case 'build': return g.tileFree(c.c, c.r) && my().gold >= TOWER[c.k].cost;
    case 'up': return g.canUp(t);
    case 'evo': return g.canEvo(t);
    case 'evo2': return g.canEvo2(t);
    case 'myth': return g.canMyth(t);
    case 'prime': return g.canPrime(t);
    case 'g': return g.canG(c.k, me);
    case 'sk': return g.canSkill(c.k, me);
    case 'next': return g.canCall();
    case 'card': return g.phase === 'cards' && !!g.cards && g.cards.pick[me] < 0;
    case 'item': return g.canItem(me, c.k, t, c.c);
    case 'rs': return (my().rs || 0) > 0 && my().sk[c.k].cd > 0;
  }
  return true;
}
function doCmd(c) {
  if (!isGuest()) return applyCmd(c, me);
  if (!checkCmd(c)) return false;
  net.send(c);
  if (c.a === 'auto') my().sk[c.k].auto = !!c.v;
  if (c.a === 'pause') setPaused(!!c.v);
  if (c.a === 'speed') setSpeed(c.v);
  return true;
}

// ===== 두 폰 협동: 방 만들기 / 들어가기 화면 =====
const mpEl = $('mp'), mpBody = $('mpBody');
let mpView = '', mpCode = '', mpErr = '', mpBusy = false;
function openMp(v) {
  mpView = v; mpErr = '';
  if (v === 'join') mpCode = '';
  $('start').classList.remove('show'); mpEl.classList.add('show');
  renderMp();
  if (v === 'host') startHost();
}
function closeMp() { mpEl.classList.remove('show'); }
function renderMp() {
  let h = '';
  if (mpView === 'menu') h = `<p class="sub">두 폰에서 이 링크를 열고 같은 방에 들어가요<br>무한 모드 · 목숨은 같이 · 돈은 따로</p>
    <button class="big" data-m="host">🏠 방 만들기</button><button class="big" data-m="join">🔢 방 들어가기</button>
    <button class="back" data-m="back">← 돌아가기</button>`;
  else if (mpView === 'host') h = mpCode ? `<p class="sub">방 번호</p><div class="code">${mpCode}</div>
    <p class="sub">친구 폰에서 <b>둘이 하기 → 방 들어가기</b><br>이 번호 4자리를 누르면 바로 시작해요</p><p class="wait">친구를 기다리는 중<span>...</span></p>
    <button class="back" data-m="cancel">취소</button>` : `<p class="wait">${mpErr ? `<span class="err">${mpErr}</span>` : '방 만드는 중<span>...</span>'}</p>
    ${mpErr ? '<button class="big" data-m="host">다시 시도</button>' : ''}<button class="back" data-m="cancel">취소</button>`;
  else if (mpView === 'join') {
    const slots = [0, 1, 2, 3].map(i => `<span class="slot">${mpCode[i] || ''}</span>`).join('');
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'go'].map(k => `<button class="key${k === 'go' ? ' go' : ''}${k === 'go' && mpCode.length < 4 ? ' dis' : ''}" data-k="${k}">${k === 'del' ? '⌫' : k === 'go' ? '입장' : k}</button>`).join('');
    h = `<p class="sub">친구가 알려준 방 번호 4자리</p><div class="slots">${slots}</div>
      <p class="msg">${mpBusy ? '들어가는 중...' : mpErr ? `<span class="err">${mpErr}</span>` : '&nbsp;'}</p>
      <div class="pad">${keys}</div><button class="back" data-m="menu">← 뒤로</button>`;
  }
  mpBody.innerHTML = h;
}
mpBody.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const m = b.dataset.m, k = b.dataset.k;
  if (m === 'back') { closeMp(); showStart(); }
  else if (m === 'menu') { mpView = 'menu'; renderMp(); }
  else if (m === 'host') openMp('host');
  else if (m === 'join') openMp('join');
  else if (m === 'cancel') { leaveMp(); mpView = 'menu'; renderMp(); }
  else if (k && !mpBusy) {
    if (k === 'del') mpCode = mpCode.slice(0, -1);
    else if (k === 'go') { if (mpCode.length === 4) startJoin(mpCode); }
    else if (mpCode.length < 4) { mpCode += k; mpErr = ''; if (mpCode.length === 4) { renderMp(); startJoin(mpCode); return; } }
    renderMp();
  }
});

async function startHost() {
  if (net) leaveMp();
  mpCode = ''; mpErr = ''; renderMp();
  try {
    const n = await TDNet.host({
      join() { if (net !== n) return; guestGone = false; if (!hostStarted) { hostStarted = true; closeMp(); newMpGame(); } else banner('친구가 들어왔어요!', '같이 지켜요', false, 2); },
      cmd(c) { if (net === n && g.mp) { applyCmd(c, 1); cmdSig = ''; popSig = ''; } },
      link(ok) { linkOk = ok; },
    });
    net = n; hostStarted = false; mpCode = n.code; renderMp(); roomChip();
  } catch (err) { mpErr = '연결 실패 · 인터넷을 확인해 주세요'; renderMp(); }
}
let hostStarted = false, linkOk = true, enc = null, lastT = null;
async function startJoin(code) {
  if (net) leaveMp();
  mpBusy = true; mpErr = ''; renderMp();
  try {
    let n = null;
    n = await TDNet.join(code, {
      snap(s) { if (net === n) onSnap(s); },
      towers(t) { if (net !== n) return; lastT = t; if (t.gid === mpGid && g.mp) { TDNet.applyT(g, t); popSig = ''; } },
      gone() { if (net !== n) return; leaveMp(); showStart(); banner('방장이 방을 닫았어요', '', false, 3); },
      link(ok) { linkOk = ok; },
    });
    net = n; me = 1; mpGid = -1; overGid = -1; lastT = null;
    mpBusy = false; closeMp(); roomChip();
    g = L.createGame(1, 'endless', { mp: true }); mirror(); resetView();
    waitMsg = '📡 방장 화면 연결 중...';
  } catch (err) {
    mpBusy = false; mpErr = err.nope ? '그런 방이 없어요. 번호를 확인해 주세요' : '연결 실패 · 인터넷을 확인해 주세요';
    mpCode = ''; renderMp();
  }
}
// 친구 화면의 게임: 규칙은 돌리지 않고 방장이 보낸 상태만 보여 줌
function mirror() {
  g.step = () => {};
  g.remaining = () => g._q || 0;
  g.nextBonus = () => g._nx || 0;
}
function newMpGame() {
  diff = 'endless'; me = 0; mpGid++; mpN = 0; outEv = []; overGid = -1; guestGone = false; enc = TDNet.makeEnc();
  g = L.createGame(null, 'endless', { mp: true });
  for (const k of SKILLS) g.pl[0].sk[k].auto = !!rec.auto[k];
  resetView(); keepAwake();
  banner('👥 둘이서 무한 모드!', '각자 번 돈으로 탑을 지어요 · 목숨은 같이', false, 3.5);
}
function onSnap(s) {
  if (s.gid !== mpGid) {
    mpGid = s.gid;
    g = L.createGame(1, 'endless', { mp: true }); mirror(); resetView(); keepAwake();
    banner('👥 둘이서 무한 모드!', '각자 번 돈으로 탑을 지어요 · 목숨은 같이', false, 3.5);
    // 내 스킬 자동 설정을 방장에게 알림
    for (const k of SKILLS) if (rec.auto[k]) net.send({ a: 'auto', k, v: true });
  }
  if (lastT && lastT.gid === s.gid && g._tv !== lastT.v) TDNet.applyT(g, lastT);
  TDNet.apply(g, s, performance.now());
  if (paused !== !!s.pz) setPaused(!!s.pz);
  if (speed !== s.sp) setSpeed(s.sp === 2 ? 2 : 1);
  if (g.isOver() && overGid !== mpGid) gameOver(g.phase === 'won');
}
// 매 화면: 방장은 0.2초마다 상태를 보내고, 친구 연결을 살핌. 친구는 방장 화면이 멈췄는지 살핌
function mpFrame(dt) {
  if (net.role === 'host') {
    if (!hostStarted) return;
    const alive = net.guestAlive();
    if (!alive && !guestGone && !paused && !g.isOver()) { setPaused(true); autoPaused = true; }
    else if (alive && autoPaused) { setPaused(false); autoPaused = false; banner('친구가 돌아왔어요!', '', false, 1.5); }
    waitMsg = autoPaused ? '📡 친구를 기다리는 중...' : '';
    if (guestGone && g.phase === 'cards' && g.cards && g.cards.pick[1] < 0) g.pickCard(1, -1);
    snapT -= dt;
    if (snapT > 0) return;
    snapT = .2;
    let ev = outEv, hits = 0; outEv = [];
    ev = ev.filter(e => e.type !== 'hit' || hits++ < 12);
    const r = enc(g, { gid: mpGid, n: ++mpN, paused, speed, guestAlive: alive, events: ev });
    net.send(r.h); if (r.t) net.sendT(r.t);
  } else {
    const ok = net.hostAlive();
    waitMsg = !net.gotSnap() ? '📡 방장 화면 연결 중...' : ok ? '' : '📡 방장 화면을 기다리는 중...';
  }
  roomChip();
}
function leaveMp() {
  if (!net) return;
  const n = net; net = null;
  try { if (n.role === 'guest') n.send({ a: 'bye' }); } catch (e) {}
  setTimeout(() => n.close(), n.role === 'guest' ? 400 : 0);
  me = 0; hostStarted = false; waitMsg = ''; autoPaused = false;
  newGame(); roomChip();
}
// 상단 바 방 번호 칩 (누르면 나가기 창)
function roomChip() {
  const b = $('bRoom');
  if (!net) { if (b.style.display !== 'none') b.style.display = 'none'; return; }
  const on = net.role === 'host' ? net.guestAlive() : net.hostAlive();
  const txt = `${on ? '🟢' : '🟡'}${net.code}`;
  if (b.style.display !== '') b.style.display = '';
  if (b.textContent !== txt) b.textContent = txt;
  b.style.borderColor = OWN_COL[me];
}
$('bRoom').addEventListener('click', () => $('leave').classList.add('show'));
$('lStay').addEventListener('click', () => $('leave').classList.remove('show'));
$('lGo').addEventListener('click', () => { $('leave').classList.remove('show'); leaveMp(); showStart(); });
// 협동 중엔 화면이 꺼지지 않게 (방장 화면이 꺼지면 게임이 멈춤)
let wake = null;
async function keepAwake() { try { if (net && navigator.wakeLock && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && net) keepAwake(); });

// 점검용: 탑·몬스터 모음 그림 (비교 사진 찍을 때만 씀, 게임에는 영향 없음)
let gal = null;
function drawGallery(now) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#4f7d33'; ctx.fillRect(0, 0, W, H);
  const sc = camX, sr = camY; camX = 0; camY = 0; const sox = ox, soy = oy; ox = 0; oy = 0;
  for (const it of gal) {
    ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.fillRect(X(it.x - .5) + 1, Y(it.y - .5) + 1, ts - 2, ts - 2);
    if (it.e) drawEnemy(it.e, now); else drawTower(it.t, now);
  }
  camX = sc; camY = sr; ox = sox; oy = soy;
}
function galTower(type, lv, evo, et, x, y, id) {
  return { id, type, c: Math.floor(x), r: Math.floor(y), x, y, lv, evo, et, spent: 0, state: 'ready', bt: 0, btMax: 1, cd: 0, tgt: 0, kills: 0, dmg: 0, earned: 0, ang: -Math.PI / 2 - .5, _s: null, owner: 0, ap: 0, awk: false };
}
function galEnemy(type, x, y, side) {
  const D = ENEMY[type];
  return { type, x, y, dx: side ? 1 : 0, dy: side ? 0 : 1, wob: 0, hitT: 0, stun: 0, slow: 0, pn: 0, bt: 0, iceT: 0, hp: 1, max: 1, boss: !!D.boss };
}

// ---------- 메인 루프 (Fixed Timestep) ----------
let uiT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const tNow = now / 1000;
  let dt = last ? tNow - last : 0; last = tNow;
  if (dt > .25) dt = .25;
  if (isGuest()) TDNet.tick(g, paused ? 0 : dt, speed);
  else if (!paused && !g.isOver()) {
    acc += dt * speed;
    let n = 0;
    while (acc >= STEP && n < 20) { g.step(); acc -= STEP; n++; }
    if (n >= 20) acc = 0;
  }
  if (net) mpFrame(dt);
  handleEvents();
  const vdt = paused ? 0 : dt * speed;
  if (sellArm > 0) { sellArm -= dt; if (sellArm <= 0) popSig = ''; }
  if (infoTipT > 0) infoTipT -= dt;
  if (popMsgT > 0) { popMsgT -= dt; if (popMsgT <= 0) popSig = ''; }
  if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) $('banner').classList.remove('show'); }
  if (flashT > 0) { flashT -= dt; $('flash').classList.add('on'); } else $('flash').classList.remove('on');
  if (sel && sel.dead) select(null);
  if (aimSkill && !g.canSkill(aimSkill, me)) { aimSkill = null; }
  if (gal) { drawGallery(tNow); return; }
  render(vdt, tNow);
  uiT -= dt;
  if (uiT <= 0) { uiT = .1; renderCmd(); renderInfo(); renderSkills(); renderPop(); if (g.mp) { renderCards(); renderInv(); } else if (invSig) { invEl.innerHTML = ''; invSig = ''; cardsEl.classList.remove('show'); } }
  else updatePopBar();
  renderHud();
}

// 점검용 (빨리 감기)
window.__td = {
  // 점검용: 탑 모음 그림 (list: [종류, 레벨, 진화, 단계, x, y] 또는 ['@몬스터', x, y, 옆모습])
  gallery: list => { gal = list ? list.map((a, i) => a[0][0] === '@' ? { x: a[1], y: a[2], e: galEnemy(a[0].slice(1), a[1], a[2], a[3]) } : { x: a[4], y: a[5], t: galTower(a[0], a[1], a[2], a[3], a[4], a[5], 900 + i) }) : null; },
  g: () => g,
  ff(sec) { const n = Math.round(sec / STEP); for (let i = 0; i < n && !g.isOver(); i++) { g.step(); if (g.events.length > 300) handleEvents(); } handleEvents(); },
  select: t => select(t), setBuild: k => setBuild(k),
  start: d => newGame(d), menu: () => showStart(), useSkill: k => useSkill(k), rec: () => rec,
  geo: () => [ts, ox, oy, hudH, camX, camY],
  cam: (x, y) => { camX = x; camY = y; clampCam(); return [camX, camY]; }, big: () => big, view: () => [viewW(), viewH()],
  snd: () => ({ on: sndOn, state: AC ? AC.state : 'none', voices }),
  pop: () => popEl.classList.contains('show') ? popEl.getBoundingClientRect().toJSON() : null,
  sel: () => sel,
  net: () => net, me: () => me, mp: v => openMp(v), cmd: c => doCmd(c),
  // 점검용: 네트워크 없이 협동 판(큰 맵)을 혼자 열어 봄
  item: () => itemMode,
  testMp: () => { diff = 'endless'; me = 0; g = L.createGame(null, 'endless', { mp: true }); resetView(); },
};

newGame();
showStart();
document.body.classList.toggle('land', innerWidth > innerHeight && innerWidth >= 700);
renderCmd(); renderInfo(); renderHud();
layout();
requestAnimationFrame(frame);
})();
