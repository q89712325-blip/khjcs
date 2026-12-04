// logic.js — 화면과 상관없는 게임 규칙 (Node 시뮬레이션에서도 그대로 사용)
(function (root) {
'use strict';
const STEP = 1 / 60;
const COLS = 12, ROWS = 16;

// ===== 모든 숫자 =====
const CFG = {
  startGold: 150, startLives: 20, maxWave: 30,
  breakTime: 15,          // 웨이브 사이 쉬는 시간(초)
  firstDelay: 3,          // 첫 타워 완성 후 1웨이브까지(초)
  hpBase: 29, hpGrowth: 1.22,
  goldBase: 3, goldGrowth: 1.075,
  clearBase: 20, clearPerWave: 6,
  sellRate: 0.7,
  evoCost: 2.2, evoTime: 7,
  evo2Cost: 3.6, evo2Time: 9,   // 5단계(최종 진화) 비용 배수·공사 시간
  maxKnock: 2, stunImmune: .8,  // 적 하나당 넉백 최대 횟수, 기절·얼림이 끝난 뒤 다시 안 걸리는 시간(초)
  maxWind: 4,                   // 적 하나당 바람탑에 날려가는 최대 횟수
  windBossSlow: .3,             // 보스는 못 날리는 대신 1초 동안 느리게
  endlessGrowth: 1.14,          // 무한 모드 31웨이브부터 웨이브마다 추가 체력 배수
  mpSpd: 1.2,                   // 협동 큰 맵: 길이 길어서 적이 조금 더 빠름
  mpHp: 1.15,                   // 협동: 카드·칩·각성이 있어서 적 체력 조금 더
  bossPct: .0005,               // 협동 31웨이브부터: 탑이 보스를 때릴 때마다 보스 최대 체력의 0.05% 추가 피해
};

// ===== 난이도 (적 체력·속도 배율, 맵·타워는 그대로) =====
const DIFF = {
  normal:  { name:'보통',   icon:'🛡️', hp:1,   spd:1,    desc:'기본 30웨이브' },
  hard:    { name:'어려움', icon:'⚔️', hp:1.16, spd:1.03, desc:'적이 더 단단하고 빨라요' },
  hell:    { name:'지옥',   icon:'🔥', hp:1.45, spd:1.1, desc:'진짜 고수만 버텨요' },
  endless: { name:'무한',   icon:'♾️', hp:1,   spd:1,    endless:true, desc:'끝없이! 몇 웨이브까지 버틸까?' },
};
const DIFFS = ['normal','hard','hell','endless'];

// ===== 전역 스킬 (쿨타임, 자동/수동) =====
const SKILL = {
  meteor: { name:'메테오',    icon:'☄️', cd:45, r:1.5, power:1.5, bossMul:.4, desc:'고른 곳에 큰 폭발 (보스는 덜 아파요)' },
  freeze: { name:'전체 빙결', icon:'⛄', cd:45, t:2, bossT:1, desc:'맵 위 모든 적을 2초 얼려요 (보스 1초)' },
  gold:   { name:'골드 2배',  icon:'🪙', cd:80, t:6, mul:2, desc:'6초 동안 처치 골드 2배' },
};
const SKILLS = ['meteor','freeze','gold'];

// 길: 입구(위) → 출구(아래), 8번 꺾임
const PATH_PTS = [[1,-1],[1,3],[10,3],[10,6],[2,6],[2,10],[9,10],[9,13],[4,13],[4,16]];
const DECOR = [[0,0,'tree'],[11,0,'rock'],[6,8,'rock'],[0,15,'tree'],[11,15,'tree'],[6,1,'tree'],[11,9,'rock'],[0,8,'tree']];

const ENEMY = {
  normal: { name:'고블린',     icon:'👺', hp:1,   spd:1.5,  armor:0,   gold:1,    size:.28, lives:1, tag:'기본',          color:'#7cb342' },
  fast:   { name:'늑대',       icon:'🐺', hp:.75, spd:2.6,  armor:0,   gold:1,    size:.26, lives:1, tag:'빠름',          color:'#a1887f' },
  swarm:  { name:'쥐 떼',      icon:'🐀', hp:.36, spd:1.8,  armor:0,   gold:.45,  size:.19, lives:1, tag:'물량',          color:'#9e9e9e' },
  tank:   { name:'바위 골렘',  icon:'🗿', hp:2.4, spd:1.0,  armor:.5,  gold:2.2,  size:.36, lives:1, tag:'단단함·방어력', color:'#78909c' },
  boss:   { name:'오우거 대장',icon:'👹', hp:20,  spd:.85,  armor:.35, gold:25,   size:.5,  lives:3, tag:'중간 보스',     color:'#c62828', boss:true },
  fboss:  { name:'어둠의 군주',icon:'💀', hp:60,  spd:.7,   armor:.4,  gold:30,    size:.6,  lives:5, tag:'최종 보스',     color:'#4a148c', boss:true },
};
const CNT = {
  normal: w => 10 + Math.round(w * .5),
  fast:   w => 9 + Math.round(w * .45),
  swarm:  w => 18 + Math.round(w * .9),
  tank:   w => 5 + Math.round(w * .25),
};
const GAP = { normal:.9, fast:.6, swarm:.32, tank:1.4, boss:0, fboss:0 };
const CYC = ['normal','fast','swarm','tank'];

const TOWER = {
  arrow:  { name:'궁수탑', icon:'🏹', cost:50,  build:2,   dmg:10, rate:1.6, range:3.6, proj:'arrow', pspd:14, color:'#2e7d32', desc:'싸고 빠른 단일 공격 · 사거리가 길어요' },
  cannon: { name:'대포탑', icon:'💣', cost:85,  build:3,   dmg:24, rate:.6,  range:2.9, splash:1.1, proj:'ball', pspd:7, color:'#5d4037', desc:'느리지만 터지면서 주변까지 피해' },
  frost:  { name:'냉기탑', icon:'❄️', cost:70,  build:2.5, dmg:5,  rate:.9,  range:2.5, slow:.35, slowT:1.6, pulse:true, color:'#0288d1', desc:'주변 적을 모두 느리게 (피해는 약함)' },
  magic:  { name:'마법탑', icon:'🔮', cost:130, build:4,   dmg:75, rate:.45, range:4.3, pierce:true, bossMul:1.5, proj:'bolt', pspd:12, color:'#6a1b9a', desc:'강한 한 방 · 방어 무시 · 보스에 강함' },
  poison: { name:'독탑',   icon:'☠️', cost:90,  build:2.5, dmg:4,  rate:1.1, range:3.1, dot:7, dotT:4, maxStack:5, pierce:true, proj:'blob', pspd:9, color:'#558b2f', desc:'맞을수록 독이 쌓여 계속 피해 (방어 무시)' },
  // ----- 새 탑 5종 -----
  lightning: { name:'번개탑', icon:'⚡', cost:110, build:3, dmg:34, rate:.7, range:3.9, strike:true, splash:.55, color:'#fbc02d', desc:'하늘에서 번개가 떨어져 주변까지 피해' },
  wind:   { name:'바람탑', icon:'🌪️', cost:80, build:3, dmg:20, rate:.7, range:3.0, splash:.8, wind:1.2, proj:'gust', pspd:8, color:'#26a69a', desc:'돌풍으로 적을 뒤로 날려요 (보스는 대신 느려져요)' },
  quake:  { name:'지진탑', icon:'🪨', cost:115, build:3.5, dmg:32, rate:.45, range:2.0, quake:true, stunAll:.35, color:'#8d6e63', desc:'주변 땅을 울려 모두에게 피해 + 잠깐 멈춤' },
  mine:   { name:'금광',   icon:'⛏️', cost:100, build:3, dmg:0, rate:0, range:0, noAtk:true, mine:[15, 28, 45], color:'#ffb300', desc:'공격은 못 하지만 웨이브를 막을 때마다 골드' },
  flag:   { name:'깃발탑', icon:'🚩', cost:90, build:2.5, dmg:0, rate:0, range:1.5, noAtk:true, aura:[.2, .3, .4], color:'#e53935', desc:'공격은 못 하지만 가까운 탑들을 강화 (여러 개는 안 겹쳐요)' },
};
const TYPES = ['arrow','cannon','frost','magic','poison','lightning','wind','quake','mine','flag'];
// ===== 태초탑 = 변기탑 (협동 무한만): 내 신화 탑 2개(종류 달라도 됨)가 옆 칸에 붙어 있으면 '태초 합체'. 직접 지을 수 없음 =====
// 똥 폭탄(범위 피해) → 떨어진 자리에 똥 웅덩이(느리게 + 계속 피해) + 웅덩이 주변 파리 떼가 물어요. 6초마다 파리 대폭주
TOWER.toilet = { name:'태초 변기탑', icon:'🚽', cost:0, build:0, dmg:1550, rate:.6, range:4.6, splash:1.3, proj:'poop', pspd:6.5, prime:true, color:'#8d6e63', desc:'똥 폭탄 + 똥 웅덩이 + 파리 떼' };
// cost 합체 골드, time 공사(초), max 1인당 개수(신화 개수와 따로), zr·zt 웅덩이 반경·시간, zd 웅덩이 초당 피해(공격력 대비), zs 웅덩이 감속,
// zn 탑 하나당 웅덩이 수, fr 파리 범위(웅덩이 반경 배수), fd 파리 한 번 무는 피해(공격력 대비), fn 파리가 한 번에 무는 적 수, fc 무는 간격(초),
// sk 파리 대폭주 피해 배수, sv 냄새: 받는 피해 증가, svT 냄새 시간(초)
const PRIME_CFG = { cost: 600, time: 12, max: 1, zr: 1.1, zt: 4, zd: .23, zs: .35, zn: 3, fr: 1.7, fd: .07, fn: 6, fc: .5, sk: 1, sv: .25, svT: 3 };
const PRIME = { name:'태초 변기탑', icon:'🚽', sk:'파리 대폭주', desc:'6초마다 파리 떼가 사거리 안 모든 적을 물어요 + 냄새로 3초 동안 받는 피해 +25%' };
const TYPES_ALL = TYPES.concat(['toilet']);
// 업그레이드: Lv별 비용 배수, 공사 시간, 공격력 배수, 사거리 추가
const UPG = { cost:[0, .7, 1.0], time:[0, 3, 4.5], dmg:[1, 1.75, 3.0], range:[0, .25, .5] };

// 승급: 타워마다 3갈래. Lv3 → 4단계(갈래 선택) → 5단계(t2, 최종 진화)
const EVO = {
  arrow: [
    { name:'연사 궁수탑', short:'연사', icon:'🎯', desc:'화살 3발을 동시에 다른 적에게', dmgMul:1.25, rateMul:1.1, multi:3,
      t2:{ name:'폭풍 연사탑', short:'폭풍연사', icon:'🌪️', desc:'화살 5발 동시 발사', dmgMul:1.3, multi:5 } },
    { name:'저격 궁수탑', short:'저격', icon:'🔭', desc:'사거리 크게↑, 25% 확률 2.5배 치명타', dmgMul:1.9, rateMul:.9, rangeAdd:1.6, crit:.25, critMul:2.5,
      t2:{ name:'명사수탑', short:'명사수', icon:'🦅', desc:'35% 확률 3.5배 치명타, 사거리 더↑', dmgMul:1.45, rangeAdd:.6, crit:.35, critMul:3.5 } },
    { name:'파쇄 궁수탑', short:'파쇄', icon:'🪓', desc:'맞은 적 방어력을 깎아요 (다른 타워 피해도↑)', dmgMul:1.2, shred:.03,
      t2:{ name:'철갑 파쇄탑', short:'철갑', icon:'⚒️', desc:'방어력을 크게 깎고 더 빨리 쏴요', dmgMul:1.4, rateMul:1.1, shred:.05 } },
  ],
  cannon: [
    { name:'스턴 박격포', short:'박격포', icon:'💥', desc:'더 넓은 폭발 + 25% 확률로 기절', dmgMul:1.9, rangeAdd:1.2, splashAdd:.5, stun:.25, stunT:.7,
      t2:{ name:'대지진 포', short:'대지진', icon:'🌋', desc:'더 넓게, 35% 확률 1초 기절', dmgMul:1.7, splashAdd:.3, stun:.35, stunT:1 } },
    { name:'화염 방사탑', short:'화염', icon:'🔥', desc:'짧은 사거리, 빠른 연속 화염 + 화상', dmgMul:.55, rateMul:4, rangeAdd:-.8, splashAdd:-.45, burn:1,
      t2:{ name:'용의 숨결탑', short:'용숨결', icon:'🐉', desc:'불길 더 세고 화상 1.5배', dmgMul:1.8, burn:1.5 } },
    { name:'충격 대포', short:'충격', icon:'🌀', desc:'30% 확률로 적을 뒤로 밀어내요', dmgMul:1.6, knock:.3, knockD:.8,
      t2:{ name:'폭풍 대포', short:'폭풍포', icon:'💨', desc:'45% 확률로 더 멀리 밀어내요', dmgMul:1.6, splashAdd:.3, knock:.45, knockD:1.2 } },
  ],
  frost: [
    { name:'눈보라탑', short:'눈보라', icon:'🌨️', desc:'사거리↑, 감속 55%', dmgMul:2, rangeAdd:1, slow:.55,
      t2:{ name:'혹한 폭풍탑', short:'혹한', icon:'🌬️', desc:'사거리 더↑, 감속 65%', dmgMul:1.8, rangeAdd:.6, slow:.65 } },
    { name:'얼음 송곳탑', short:'송곳', icon:'🧊', desc:'피해↑, 20% 확률로 1초 얼림', dmgMul:3.5, freeze:.2, freezeT:1,
      t2:{ name:'빙하 송곳탑', short:'빙하', icon:'🏔️', desc:'30% 확률로 1.3초 얼림', dmgMul:1.8, freeze:.3, freezeT:1.3 } },
    { name:'저주 냉기탑', short:'저주', icon:'💠', desc:'맞은 적이 받는 피해 +20%', dmgMul:2, vuln:.2,
      t2:{ name:'수정 결계탑', short:'결계', icon:'💎', desc:'받는 피해 +35%, 사거리↑', dmgMul:1.6, rangeAdd:.5, vuln:.35 } },
  ],
  magic: [
    { name:'번개 마법탑', short:'번개', icon:'⚡', desc:'번개가 최대 5마리에게 튐', dmgMul:1.5, chain:5, chainFall:.8,
      t2:{ name:'폭풍 번개탑', short:'뇌우', icon:'🌩️', desc:'최대 8마리, 덜 약해짐', dmgMul:1.6, chain:8, chainFall:.85 } },
    { name:'비전 포탑', short:'비전포', icon:'🌟', desc:'초강력 한 방, 보스 피해 3배', dmgMul:3.2, rateMul:.7, rangeAdd:.8, bossMul:3,
      t2:{ name:'별빛 포탑', short:'별빛', icon:'🌠', desc:'더 강한 한 방, 보스 피해 4배', dmgMul:1.7, bossMul:4 } },
    { name:'마력 폭발탑', short:'마력폭발', icon:'🎆', desc:'맞은 곳이 터져 주변까지 피해', dmgMul:1.6, splash:1.3,
      t2:{ name:'행성 폭발탑', short:'행성', icon:'🪐', desc:'더 크고 강한 폭발', dmgMul:1.7, splash:1.7 } },
  ],
  poison: [
    { name:'역병탑', short:'역병', icon:'🦠', desc:'맞은 곳 주변 적까지 독이 퍼짐', splash:1.2, dotMul:1.6,
      t2:{ name:'대역병탑', short:'대역병', icon:'☣️', desc:'더 넓게 퍼지고 독 피해↑', splash:1.6, dotMul:1.6 } },
    { name:'맹독탑', short:'맹독', icon:'🐍', desc:'독 최대 10중첩, 독 피해↑', maxStack:10, dotMul:2, rateMul:1.3,
      t2:{ name:'독룡탑', short:'독룡', icon:'🐲', desc:'독 최대 15중첩', maxStack:15, dotMul:1.5 } },
    { name:'마비독탑', short:'마비독', icon:'🕸️', desc:'독 걸린 적 30% 감속', dotMul:1.5, slow:.3, slowT:1.5,
      t2:{ name:'신경독탑', short:'신경독', icon:'🧪', desc:'감속 45%, 독 피해↑', dotMul:1.5, slow:.45 } },
  ],
  lightning: [
    { name:'낙뢰 폭풍탑', short:'낙뢰', icon:'🌩️', desc:'번개 3개가 서로 다른 적에게', dmgMul:1.3, multi:3,
      t2:{ name:'천둥 군주탑', short:'천둥', icon:'⛈️', desc:'번개 5개가 동시에', dmgMul:1.3, multi:5 } },
    { name:'심판의 벼락탑', short:'심판', icon:'🔱', desc:'아주 센 한 방, 보스 피해 2배', dmgMul:3, rateMul:.75, splashAdd:.25, bossMul:2,
      t2:{ name:'신의 벼락탑', short:'신벼락', icon:'☀️', desc:'더 센 한 방, 보스 피해 3배', dmgMul:1.7, bossMul:3 } },
    { name:'감전 번개탑', short:'감전', icon:'🔋', desc:'더 넓게, 25% 확률로 기절', dmgMul:1.7, splashAdd:.4, stun:.25, stunT:.6,
      t2:{ name:'방전 번개탑', short:'방전', icon:'🔌', desc:'35% 확률로 0.9초 기절', dmgMul:1.6, splashAdd:.2, stun:.35, stunT:.9 } },
  ],
  wind: [
    { name:'회오리탑', short:'회오리', icon:'🌀', desc:'더 넓은 회오리로 여러 마리를 날려요', dmgMul:1.6, splashAdd:.4, wind:1.5,
      t2:{ name:'대폭풍탑', short:'대폭풍', icon:'🌫️', desc:'아주 넓게, 더 멀리 날려요', dmgMul:1.5, splashAdd:.3, wind:1.8 } },
    { name:'돌풍탑', short:'돌풍', icon:'💨', desc:'더 빨리 불고, 맞은 적 30% 느리게', dmgMul:1.5, rateMul:1.5, slow:.3, slowT:1.5,
      t2:{ name:'질풍탑', short:'질풍', icon:'🍃', desc:'훨씬 빨리 불고 45% 느리게', dmgMul:1.4, rateMul:1.3, slow:.45 } },
    { name:'칼바람탑', short:'칼바람', icon:'🗡️', desc:'날카로운 바람, 피해 크게↑ (방어 무시)', dmgMul:4, pierce:true,
      t2:{ name:'폭풍 칼날탑', short:'칼날', icon:'⚜️', desc:'피해 더↑, 사거리↑', dmgMul:1.8, rangeAdd:.6 } },
  ],
  quake: [
    { name:'대지 분쇄탑', short:'분쇄', icon:'🔨', desc:'피해 크게↑, 맞은 적 방어력을 깎아요', dmgMul:2.4, shred:.04,
      t2:{ name:'산맥 분쇄탑', short:'산맥', icon:'⛰️', desc:'피해 더↑, 방어력을 더 깎아요', dmgMul:1.7, shred:.06 } },
    { name:'여진탑', short:'여진', icon:'〰️', desc:'더 넓게, 0.6초 멈춤', dmgMul:1.6, rangeAdd:.6, stunAll:.6,
      t2:{ name:'대격동탑', short:'대격동', icon:'🌏', desc:'아주 넓게, 0.8초 멈춤', dmgMul:1.5, rangeAdd:.5, stunAll:.8 } },
    { name:'용암 균열탑', short:'용암', icon:'♨️', desc:'땅이 갈라져 화상을 입혀요', dmgMul:1.8, burn:.8,
      t2:{ name:'마그마 심장탑', short:'마그마', icon:'🌋', desc:'화상 1.5배, 더 빨리 울려요', dmgMul:1.4, burn:1.2, rateMul:1.3 } },
  ],
  mine: [
    { name:'금맥 광산', short:'금맥', icon:'💰', desc:'웨이브 골드 1.8배', mineMul:1.8,
      t2:{ name:'황금 광산', short:'황금', icon:'🏆', desc:'웨이브 골드 2.7배', mineMul:1.5 } },
    { name:'행운 광산', short:'행운', icon:'🍀', desc:'25% 확률로 잭팟! 골드 4배', jp:.25, jpMul:4,
      t2:{ name:'보물 광산', short:'보물', icon:'💎', desc:'35% 확률로 잭팟! 골드 5배', jp:.35, jpMul:5 } },
    { name:'현상금 광산', short:'현상금', icon:'📜', desc:'주변에서 잡은 적 골드 +30%', rangeAdd:2.6, bounty:.3,
      t2:{ name:'황금 현상금탑', short:'큰현상금', icon:'🏅', desc:'주변 적 골드 +50%, 범위↑', rangeAdd:.6, bounty:.5, mineMul:1.2 } },
  ],
  flag: [
    { name:'전쟁 깃발', short:'전쟁', icon:'🎌', desc:'가까운 탑 공격력 +55%', bd:.55,
      t2:{ name:'승리의 깃발', short:'승리', icon:'🏆', desc:'가까운 탑 공격력 +75%', bd:.75 } },
    { name:'질풍 깃발', short:'질풍', icon:'🏃', desc:'공격력 +40%, 공속 +25%', bd:.4, bs:.25,
      t2:{ name:'천둥 깃발', short:'천둥', icon:'⚡', desc:'공격력 +45%, 공속 +40%', bd:.45, bs:.4 } },
    { name:'지휘 깃발', short:'지휘', icon:'📯', desc:'더 넓게 +40%, 사거리 +0.5', rangeAdd:.8, bd:.4, br:.5,
      t2:{ name:'왕국 깃발', short:'왕국', icon:'🏰', desc:'아주 넓게 +50%, 사거리 +0.8', rangeAdd:.5, bd:.5, br:.8 } },
  ],
};

// 협동은 공격·공속을 100단계까지: 11단계부터 값은 1.03배씩만 오르고 효과는 mpStep씩 (혼자 하기는 10단계 그대로)
const globMul = (k, lv) => { const G = GLOBAL[k]; return 1 + G.step * Math.min(lv, G.max) + (G.mpStep || 0) * Math.max(0, lv - G.max); };
const GLOBAL = {
  atk:  { name:'전체 공격력', short:'공격 강화', icon:'⚔️', step:.1,  base:150, grow:1.5, max:10, desc:'모든 타워 공격력 +10%',
          mpMax:100, mpGrow:1.03, mpStep:.1 },
  spd:  { name:'전체 공속',   short:'공속 강화', icon:'⏩', step:.07, base:150, grow:1.5, max:10, desc:'모든 타워 공격 속도 +7%',
          mpMax:100, mpGrow:1.03, mpStep:.01 },
  gold: { name:'처치 골드',   short:'골드 강화', icon:'💰', step:.12, base:100, grow:1.6, max:8,  desc:'적 처치 골드 +12%' },
};
const TARGETS = ['선두', '약한 적', '강한 적'];

// ===== 협동 무한 전용: 카드 고르기 (5웨이브마다) =====
// r: 0 일반(회색) · 1 희귀(파랑) · 2 전설(금색), w: 나올 확률 무게
const CARD = {
  gold:  { icon:'💰', name:'골드 주머니', w:10 },
  chip:  { icon:'🔧', name:'발사체 칩',   w:9 },
  reset: { icon:'☄️', name:'스킬 초기화', w:5 },
  extra: { icon:'✨', name:'스킬 추가',   w:5 },
  heal:  { icon:'❤️', name:'성문 수리',   w:6 },
  free:  { icon:'⬆️', name:'무료 강화',   w:8 },
  accel: { icon:'🔥', name:'각성 가속',   w:6 },
  glob:  { icon:'🛡️', name:'공용 강화',   w:6 },
  chest: { icon:'🎁', name:'보물 상자',   w:3 },
};
const CARDS = ['gold','chip','reset','extra','heal','free','accel','glob','chest'];
const CARD_CFG = { every: 5, time: 20, breakAfter: 10, maxRs: 2, extraWaves: 5, healMax: 30, accel: .4, bossBox: .3 };   // bossBox: 보스를 잡으면 사람마다 30% 확률로 전설 상자
// 발사체 칩 (카드로만 얻음, 공격 탑 3단계 이상, 탑당 1칸, 같은 칩이면 Lv↑ 최대 3)
const CHIP = {
  pierce: { name:'관통', icon:'🗡️', col:'#4dd0e1', desc:'적을 뚫고 뒤의 적까지 타격' },
  rico:   { name:'도탄', icon:'🔁', col:'#ffa726', desc:'맞으면 주변 적에게 튕겨요' },
  split:  { name:'분열', icon:'✳️', col:'#ce93d8', desc:'맞은 곳에서 작은 탄환이 퍼져요' },
  exec:   { name:'처형', icon:'🔪', col:'#ef5350', desc:'체력이 조금 남은 적을 바로 처치' },
};
const CHIPS = ['pierce','rico','split','exec'];
// 칩 등급 6단계 (효과 세기 배수 mul, 기본 확률 p%). 신화 칩은 뽑기로만 나오고 추가 옵션 1개
const CHIP_GR = [
  { name:'일반', col:'#9e9e9e', mul:1,   p:45 },
  { name:'고급', col:'#66bb6a', mul:1.3, p:27 },
  { name:'희귀', col:'#42a5f5', mul:1.7, p:15 },
  { name:'영웅', col:'#ab47bc', mul:2.2, p:8 },
  { name:'전설', col:'#ff9800', mul:3,   p:4 },
  { name:'신화', col:'#ff4081', mul:4,   p:1 },
];
const CHIP_X = ['공격력 +20%', '공격 속도 +15%', '사거리 +15%', '10% 확률 2배 피해', '처치 골드 +1'];
// 칩 숫자: 등급 배수만큼 '추가 피해 총량'이 커짐 (n 추가로 맞히는 수, f 원래 피해 대비 비율)
const CHIP_R = { pierce: 2.5, rico: 2.2, split: 1.4 };   // 관통: 길 앞뒤 칸 수, 도탄·분열: 반경
const CHIP_V = {};
for (const k of CHIPS) CHIP_V[k] = CHIP_GR.map(G => {
  const m = G.mul;
  if (k === 'exec') return { thr: Math.min(.4, .12 * m), boss: Math.min(.15, .04 * m) };
  const [n0, f0] = { pierce: [2, .45], rico: [1, .5], split: [3, .4] }[k], n = Math.round(n0 + m - 1);
  return { n, f: n0 * f0 * m / n };
});
// 칩 하나를 숫자 하나로: 종류·등급·신화 옵션 (카드·아이템·전송에 씀)
const chipPack = (c, gr, x) => c * 64 + gr * 8 + (x + 1);
const chipUnpack = v => ({ c: (v / 64) | 0, gr: ((v / 8) | 0) % 8, x: (v % 8) - 1 });
// 웨이브가 높을수록 신화 칩 확률↑ (5웨이브 1% → 최대 8%, 늘어난 만큼 일반에서 뺌)
const chipOdds = w => { const my = Math.min(8, 1 + Math.max(0, w - 5) * .08); return CHIP_GR.map((G, i) => i === 5 ? my : i === 0 ? G.p - (my - 1) : G.p); };

// ===== 신화 탑 (협동 무한만): 같은 종류 내 5단계 탑 2개가 옆 칸(상하좌우)에 붙어 있으면 합체 =====
// cost 탑 가격 배수, time 공사(초), every 몇 웨이브마다 1개 더, max 최대 개수, mul 공격력 배수, cd 고유 능력 간격(초)
const MYTH_CFG = { cost: 2.5, time: 10, every: 10, max: 10, mul: 2.5, range: .5, cd: 6 };
const MYTH = {
  arrow:     { name:'무지개 궁수탑', icon:'🌈', sk:'화살비',   desc:'6초마다 사거리 안 적 8마리에게 화살비' },
  cannon:    { name:'천벌 포대',     icon:'🚀', sk:'융단 폭격', desc:'6초마다 큰 폭발 3번 (피해 2배)' },
  frost:     { name:'절대영도탑',   icon:'☃️', sk:'절대영도', desc:'6초마다 사거리 안 모두 1.5초 얼림' },
  magic:     { name:'은하 마법탑',   icon:'🌌', sk:'별의 낙하', desc:'6초마다 가장 단단한 적에게 6배 피해' },
  poison:    { name:'독전갈 제왕탑', icon:'🦂', sk:'역병 폭발', desc:'6초마다 사거리 안 모두 독 최대 중첩' },
  lightning: { name:'뇌신의 탑',     icon:'💫', sk:'천벌',     desc:'6초마다 사거리 안 모두 번개 + 0.5초 기절' },
  wind:      { name:'바람 신령탑',   icon:'🎐', sk:'태풍',     desc:'6초마다 사거리 안 적을 멀리 날려요 (보스는 느리게)' },
  quake:     { name:'대지 거신탑',   icon:'🗻', sk:'대붕괴',   desc:'6초마다 넓게 2배 피해 + 1.2초 멈춤' },
  mine:      { name:'황금 보물고',   icon:'🏦', sk:'황금비',   desc:'웨이브 골드 2.2배 + 주변 처치 골드 +20%' },
  flag:      { name:'사자왕 깃발',   icon:'🦁', sk:'왕의 군기', desc:'강화량 1.25배 · 공속 +10% · 범위 +1' },
};
// 신화 탑 힘: 5단계 하나의 약 2.5배 (금광·깃발은 따로 약하게)
function mythEff(type, s) {
  if (type === 'mine') { s.mine *= 2.2; s.bounty += .2; s.range = Math.max(s.range, 2.6); return; }
  if (type === 'flag') { s.bd *= 1.25; s.bs += .1; s.range += 1; return; }
  s.dmg *= MYTH_CFG.mul; s.dot *= MYTH_CFG.mul; s.range += MYTH_CFG.range;
}
// 아직 안 넣은 기능은 카드에서 빠짐 (단계별로 켬)
const FEAT = { chip: true, awaken: true };
// 각성 퀘스트 (협동 무한만): 탑마다 전투 목표(q)를 goal만큼 채우면 자동 각성 (한 번, 팔면 사라짐)
// q: kills 처치 · dmg 누적 피해 · slow 냉기 적중 · stack 독 중첩 · push 날려 보냄 · stun 멈춤 · gold 번 골드 · waves 지켜 낸 웨이브
const AWAKEN = {
  arrow:     { q:'kills', goal:80,   qn:'처치',           desc:'공격 속도 +40% · 치명타 +15%',      eff: s => { s.rate *= 1.4; s.crit += .15; if (s.critMul < 2) s.critMul = 2; } },
  cannon:    { q:'dmg',   goal:50000, qn:'누적 피해',      desc:'폭발 범위 +40% · 피해 +30%',        eff: s => { s.splash = (s.splash || .6) * 1.4; s.dmg *= 1.3; } },
  frost:     { q:'slow',  goal:900,   qn:'냉기 적중',      desc:'감속 +15%p · 25% 확률로 1초 얼림',  eff: s => { s.slow = Math.min(.8, s.slow + .15); s.freeze = Math.max(s.freeze, .25); s.freezeT = Math.max(s.freezeT, 1); } },
  magic:     { q:'dmg',   goal:45000, qn:'누적 피해',      desc:'피해 +50% · 보스 피해 +1배',        eff: s => { s.dmg *= 1.5; s.bossMul += 1; } },
  poison:    { q:'stack', goal:220,   qn:'독 묻힌 횟수',   desc:'독 피해 +60% · 최대 중첩 +5',       eff: s => { s.dot *= 1.6; s.maxStack += 5; } },
  lightning: { q:'kills', goal:70,   qn:'처치',           desc:'번개 +1개 · 피해 +25%',             eff: s => { s.multi += 1; s.dmg *= 1.25; } },
  wind:      { q:'push',  goal:450,   qn:'날려 보낸 횟수', desc:'날리는 거리 +50% · 피해 +40%',      eff: s => { s.wind *= 1.5; s.dmg *= 1.4; } },
  quake:     { q:'stun',  goal:250,   qn:'멈추게 한 적',   desc:'멈춤 시간 +50% · 피해 +40%',        eff: s => { s.stunAll *= 1.5; s.dmg *= 1.4; } },
  mine:      { q:'gold',  goal:600,  qn:'번 골드',        desc:'웨이브 골드 +60%',                  eff: s => { s.mine *= 1.6; } },
  flag:      { q:'waves', goal:8,     qn:'지켜 낸 웨이브', desc:'강화량 +15%p · 범위 +0.5',          eff: s => { s.bd += .15; if (s.bs) s.bs += .1; s.range += .5; } },
};

// ===== 길 계산 (맵마다 따로) =====
function makeMap(cols, rows, pts0, decor) {
  const pts = pts0.map(([c, r]) => ({ x: c + .5, y: r + .5 }));
  const segs = []; let L = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], len = Math.hypot(b.x - a.x, b.y - a.y);
    segs.push({ a, b, len, s: L }); L += len;
  }
  const cells = new Set();
  for (let i = 0; i < pts0.length - 1; i++) {
    let [c, r] = pts0[i]; const [c2, r2] = pts0[i + 1];
    const dc = Math.sign(c2 - c), dr = Math.sign(r2 - r);
    for (;;) {
      if (r >= 0 && r < rows && c >= 0 && c < cols) cells.add(r * cols + c);
      if (c === c2 && r === r2) break; c += dc; r += dr;
    }
  }
  const PATH = { pts, segs, len: L, cells };
  const DECOR_SET = new Set(decor.map(([c, r]) => r * cols + c));
  // 지을 수 있는 칸: 길 바로 옆(대각선 포함) 빈 칸만
  const BUILDABLE = new Set();
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const k = r * cols + c; if (cells.has(k) || DECOR_SET.has(k)) continue;
    let adj = false;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const rr = r + dr, cc = c + dc; if (rr >= 0 && rr < rows && cc >= 0 && cc < cols && cells.has(rr * cols + cc)) adj = true;
    }
    if (adj) BUILDABLE.add(k);
  }
  function posAt(d, out) {
    for (const s of segs) {
      if (d <= s.s + s.len) { const f = (d - s.s) / s.len; out.x = s.a.x + (s.b.x - s.a.x) * f; out.y = s.a.y + (s.b.y - s.a.y) * f; out.dx = Math.sign(s.b.x - s.a.x); out.dy = Math.sign(s.b.y - s.a.y); return out; }
    }
    const p = pts[pts.length - 1]; out.x = p.x; out.y = p.y; return out;
  }
  return { COLS: cols, ROWS: rows, PATH, DECOR: decor, DECOR_SET, BUILDABLE, posAt };
}
const MAP = makeMap(COLS, ROWS, PATH_PTS, DECOR);
const { PATH, DECOR_SET, BUILDABLE, posAt } = MAP;
// 협동 무한 전용 큰 맵 (가로 2배, 세로 약 2배): 왼쪽으로 내려갔다가 오른쪽으로 올라와 오른쪽 위 성문으로
const BIG_PTS = [[3,-1],[3,3],[10,3],[10,6],[3,6],[3,10],[10,10],[10,13],[3,13],[3,17],[10,17],[10,20],[3,20],[3,24],[20,24],[20,20],[14,20],[14,17],[20,17],[20,13],[14,13],[14,10],[20,10],[20,6],[14,6],[14,3],[21,3],[21,-1]];
const BIG_DECOR = [[0,0,'tree'],[12,0,'rock'],[23,1,'tree'],[12,8,'tree'],[6,8,'rock'],[17,8,'tree'],[0,12,'rock'],[12,15,'rock'],[6,15,'tree'],[17,15,'tree'],[23,14,'tree'],[6,22,'tree'],[12,22,'tree'],[17,22,'rock'],[0,27,'tree'],[6,27,'rock'],[11,27,'tree'],[17,27,'rock'],[23,27,'tree'],[0,20,'tree']];
const BIG = makeMap(24, 28, BIG_PTS, BIG_DECOR);

function waveGroups(w) {
  const G = [];
  if (w % 5 === 0) {
    const k = w / 5;
    const esc = k <= 6 ? ['normal','fast','tank','swarm','tank','tank'][k - 1] : CYC[k % 4];
    G.push({ t: esc, n: Math.round(CNT[esc](w) * .6) });
    if (w >= 30 && w % 10 === 0) { G.push({ t: 'fast', n: Math.round(CNT.fast(w) * .5) }); G.push({ t: 'fboss', n: 1 }); }
    else G.push({ t: 'boss', n: 1 });
  } else {
    const b = Math.floor((w - 1) / 5), p = (w - 1) % 5;
    const main = CYC[(p + b) % 4]; G.push({ t: main, n: CNT[main](w) });
    if (w >= 11) { const sec = CYC[(p + b + 2) % 4]; G.push({ t: sec, n: Math.round(CNT[sec](w) * .4) }); }
  }
  return G;
}
function waveInfo(w) {
  const groups = waveGroups(w);
  return { w, groups, boss: w % 5 === 0, count: groups.reduce((a, g) => a + g.n, 0) };
}

function applyEvo(s, E) {
  s.dmg *= E.dmgMul || 1; s.rate *= E.rateMul || 1; s.range += E.rangeAdd || 0;
  s.splash += E.splashAdd || 0; if (E.splash) s.splash = E.splash;
  s.dot *= E.dotMul || 1; s.mine *= E.mineMul || 1;
  for (const k of ['slow','slowT','multi','crit','critMul','stun','stunT','freeze','freezeT','chain','chainFall','burn','maxStack','bossMul','shred','knock','knockD','vuln',
    'wind','pierce','stunAll','jp','jpMul','bounty','bd','bs','br']) if (E[k] != null) s[k] = E[k];
}
function statsOf(type, lv, evo, glob, tier) {
  const B = TOWER[type], li = Math.min(lv, 3) - 1, um = B.prime ? 1 : UPG.dmg[li];
  const s = {
    dmg: B.dmg * um, rate: B.rate, range: B.range + (B.mine || B.prime ? 0 : UPG.range[li]), splash: B.splash || 0,
    slow: B.slow || 0, slowT: B.slowT || 0, dot: (B.dot || 0) * UPG.dmg[li], dotT: B.dotT || 0, maxStack: B.maxStack || 0,
    pierce: !!B.pierce, bossMul: B.bossMul || 1, multi: 1, crit: 0, critMul: 1, stun: 0, stunT: 0, freeze: 0, freezeT: 0,
    chain: 0, chainFall: 0, burn: 0, pulse: !!B.pulse, shred: 0, knock: 0, knockD: 0, vuln: 0,
    strike: !!B.strike, wind: B.wind || 0, quake: !!B.quake, stunAll: B.stunAll || 0, noAtk: !!B.noAtk,
    mine: B.mine ? B.mine[li] : 0, jp: 0, jpMul: 1, bounty: 0, bd: B.aura ? B.aura[li] : 0, bs: 0, br: 0,
  };
  if (evo >= 0 && EVO[type]) {
    const E = EVO[type][evo];
    applyEvo(s, E);
    if ((tier || 1) >= 2) applyEvo(s, E.t2);
    if (tier >= 3) mythEff(type, s);
  }
  if (glob) {
    const am = globMul('atk', glob.atk);
    s.dmg *= am; s.dot *= am; s.rate *= globMul('spd', glob.spd);
  }
  return s;
}

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ===== 게임 =====
function createGame(seed, diff, opts) {
  if (!DIFF[diff]) diff = 'normal';
  const DF = DIFF[diff];
  // 협동(두 폰)은 큰 맵: 아래 이름들이 이 판의 맵을 가리킨다
  const M = opts && opts.mp ? BIG : MAP;
  const { COLS, ROWS, PATH, BUILDABLE, posAt } = M;
  const rnd = mulberry32(seed == null ? (Date.now() & 0x7fffffff) : seed);
  const g = {
    t: 0, gold: CFG.startGold, lives: CFG.startLives, wave: 0, phase: 'prep', timer: 0, waveTime: 0,
    towers: [], enemies: [], projs: [], sq: [], sqi: 0, events: [],
    nid: 1, occ: new Map(), kills: 0, leakLog: {}, rnd,
    diff, endless: !!DF.endless, maxWave: DF.endless ? Infinity : CFG.maxWave, map: M,
  };
  // 플레이어별 골드·강화·스킬 (혼자 하기는 1명, 두 폰 협동은 2명: 0=방장, 1=친구)
  const np = opts && opts.mp ? 2 : 1;
  g.mp = np > 1;
  g.pl = [];
  for (let i = 0; i < np; i++) g.pl.push({ gold: CFG.startGold, glob: { atk: 0, spd: 0, gold: 0 }, sk: { meteor: { cd: 0, auto: false }, freeze: { cd: 0, auto: false }, gold: { cd: 0, auto: false } }, goldT: 0, mineGold: 0, kills: 0 });
  // 협동 전용: 스킬 초기화 보관 수(rs), 스킬 추가 횟수(sx)·끝나는 웨이브(sxw), 탑에 쓸 아이템(inv)
  if (g.mp) for (const p of g.pl) { p.rs = 0; p.sx = { meteor: 0, freeze: 0, gold: 0 }; p.sxw = { meteor: 0, freeze: 0, gold: 0 }; p.inv = []; }
  // 예전 코드(혼자 하기·시뮬레이션)는 g.gold 처럼 0번 플레이어를 그대로 씀
  for (const k of ['gold', 'glob', 'sk', 'goldT', 'mineGold']) Object.defineProperty(g, k, { get: () => g.pl[0][k], set: v => { g.pl[0][k] = v; }, enumerable: true });
  const P = o => g.pl[o || 0];
  const ev = (type, o) => { o = o || {}; o.type = type; g.events.push(o); };
  const over = () => g.phase === 'won' || g.phase === 'lost';
  const tmp = [], tmp2 = [];
  const P0 = { x: 0, y: 0 };
  // 깃발탑 강화가 바뀔 수 있을 때 모든 탑 능력치를 다시 계산
  const dirty = () => { for (const x of g.towers) x._s = null; };

  g.isOver = over;
  g.canPlace = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS && BUILDABLE.has(r * COLS + c);
  g.tileFree = (c, r) => g.canPlace(c, r) && !g.occ.has(r * COLS + c);
  g.towerAt = (c, r) => g.occ.get(r * COLS + c) || null;
  // 깃발탑: 완성된 깃발의 범위 안 공격 탑에게 강화 (여러 깃발은 겹치지 않고 가장 센 것만)
  function auraFor(t) {
    let bd = 0, bs = 0, br = 0;
    for (const f of g.towers) {
      if (f === t || f.state !== 'ready' || !TOWER[f.type].aura) continue;
      const fs = f._s || (f._s = baseStats(f));
      const dx = f.x - t.x, dy = f.y - t.y;
      if (dx * dx + dy * dy > fs.range * fs.range + .01) continue;
      if (fs.bd > bd) bd = fs.bd; if (fs.bs > bs) bs = fs.bs; if (fs.br > br) br = fs.br;
    }
    return bd || bs || br ? { bd, bs, br } : null;
  }
  // 각성한 탑은 각성 효과를 더함 (혼자 하기는 각성이 없어 그대로)
  function baseStats(t) {
    const s = statsOf(t.type, t.lv, t.evo, P(t.owner).glob, t.et); if (t.awk) AWAKEN[t.type].eff(s);
    // 신화 칩 추가 옵션 (2배 피해·처치 골드는 hurt·kill에서)
    const x = t.chip ? t.chip.x : -1;
    if (x === 0) { s.dmg *= 1.2; s.dot *= 1.2; } else if (x === 1) s.rate *= 1.15; else if (x === 2) s.range *= 1.15;
    return s;
  }
  g.stats = t => {
    if (t._s) return t._s;
    const s = baseStats(t);
    if (!s.noAtk) { const a = auraFor(t); if (a) { s.dmg *= 1 + a.bd; s.dot *= 1 + a.bd; s.rate *= 1 + a.bs; s.range += a.br; s.buff = a; } }
    return (t._s = s);
  };

  g.build = (type, c, r, o) => {
    const B = TOWER[type], p = P(o);
    if (!B || B.prime || over() || !g.tileFree(c, r) || p.gold < B.cost) return null;
    p.gold -= B.cost;
    const t = { id: g.nid++, type, c, r, x: c + .5, y: r + .5, lv: 1, evo: -1, et: 0, spent: B.cost, state: 'build', bt: 0, btMax: B.build, cd: 0, tgt: 0, kills: 0, dmg: 0, earned: 0, ang: -Math.PI / 2, _s: null, owner: o || 0, ap: 0, awk: false };
    g.towers.push(t); g.occ.set(r * COLS + c, t); ev('place', { t });
    return t;
  };
  g.upCost = t => t.lv >= 3 ? 0 : Math.round(TOWER[t.type].cost * UPG.cost[t.lv] / 5) * 5;
  g.upTime = t => UPG.time[Math.min(t.lv, 2)];
  g.canUp = t => !over() && t.state === 'ready' && t.lv < 3 && t.evo < 0 && P(t.owner).gold >= g.upCost(t);
  g.upgrade = t => {
    if (!g.canUp(t)) return false;
    const c = g.upCost(t); P(t.owner).gold -= c; t.spent += c;
    t.state = 'upgrade'; t.pend = { lv: t.lv + 1 }; t.bt = 0; t.btMax = UPG.time[t.lv]; dirty(); ev('work', { t }); return true;
  };
  g.evoCost = t => Math.round(TOWER[t.type].cost * CFG.evoCost / 5) * 5;
  g.canEvo = t => !over() && t.state === 'ready' && t.lv === 3 && t.evo < 0 && P(t.owner).gold >= g.evoCost(t);
  g.evolve = (t, i) => {
    if (!g.canEvo(t)) return false;
    const c = g.evoCost(t); P(t.owner).gold -= c; t.spent += c;
    t.state = 'upgrade'; t.pend = { evo: i }; t.bt = 0; t.btMax = CFG.evoTime; dirty(); ev('work', { t }); return true;
  };
  g.evo2Cost = t => Math.round(TOWER[t.type].cost * CFG.evo2Cost / 5) * 5;
  g.canEvo2 = t => !over() && t.state === 'ready' && t.et === 1 && P(t.owner).gold >= g.evo2Cost(t);
  g.evolve2 = t => {
    if (!g.canEvo2(t)) return false;
    const c = g.evo2Cost(t); P(t.owner).gold -= c; t.spent += c;
    t.state = 'upgrade'; t.pend = { et: 2 }; t.bt = 0; t.btMax = CFG.evo2Time; dirty(); ev('work', { t }); return true;
  };
  g.sellValue = t => t.state === 'build' ? t.spent : Math.floor(t.spent * CFG.sellRate);
  g.sell = t => {
    const i = g.towers.indexOf(t); if (i < 0) return 0;
    const v = g.sellValue(t); P(t.owner).gold += v; g.towers.splice(i, 1); g.occ.delete(t.r * COLS + t.c); t.dead = true; dirty();
    ev('sold', { x: t.x, y: t.y, gold: v, o: t.owner }); return v;
  };
  g.cycleTarget = t => { t.tgt = (t.tgt + 1) % 3; };
  g.gMax = k => (g.mp && GLOBAL[k].mpMax) || GLOBAL[k].max;
  g.gCost = (k, o) => {
    const G = GLOBAL[k], lv = P(o).glob[k];
    const c = lv < G.max ? G.base * Math.pow(G.grow, lv) : G.base * Math.pow(G.grow, G.max - 1) * Math.pow(G.mpGrow, lv - G.max + 1);
    return Math.round(c / 5) * 5;
  };
  g.canG = (k, o) => !over() && P(o).glob[k] < g.gMax(k) && P(o).gold >= g.gCost(k, o);
  g.buyG = (k, o) => {
    if (!g.canG(k, o)) return false;
    const p = P(o); p.gold -= g.gCost(k, o); p.glob[k]++; dirty(); ev('global', { k, o: o || 0 }); return true;
  };
  g.nextBonus = () => g.phase === 'break' ? Math.floor(g.timer) * (1 + Math.floor(g.wave / 4)) : 0;
  g.canCall = () => g.phase === 'break' || g.phase === 'countdown';
  g.callNext = () => {
    if (g.phase === 'break') { const b = g.nextBonus(); for (const p of g.pl) p.gold += b; if (b) ev('bonus', { gold: b }); startWave(g.wave + 1); return true; }
    if (g.phase === 'countdown') { startWave(1); return true; }
    return false;
  };
  g.remaining = () => (g.sq.length - g.sqi) + g.enemies.length;

  // ===== 스킬 =====
  // 난이도 배율은 1웨이브 1배 → 30웨이브에 DF.hp배까지 점점 커진다 (초반은 비슷하게)
  const dMul = (v, w) => 1 + (v - 1) * Math.min(1, (w - 1) / 29);
  const waveHp = () => CFG.hpBase * Math.pow(CFG.hpGrowth, Math.max(1, g.wave) - 1) * dMul(DF.hp, Math.max(1, g.wave)) * (g.wave > 30 ? Math.pow(CFG.endlessGrowth, g.wave - 30) : 1) * (g.mp ? CFG.mpHp : 1);
  g.canSkill = (k, o) => !over() && g.phase === 'wave' && P(o).sk[k].cd <= 0 && g.enemies.length > 0;
  function meteorSpot() {
    let best = null, bn = 0; const R2 = SKILL.meteor.r * SKILL.meteor.r;
    for (const a of g.enemies) {
      if (a.dead || a.y < 0) continue;
      let n = a.boss ? 4 : 0;
      for (const b of g.enemies) { if (b.dead) continue; const dx = b.x - a.x, dy = b.y - a.y; if (dx * dx + dy * dy <= R2) n += 1 + b.dist / PATH.len; }
      if (n > bn) { bn = n; best = a; }
    }
    return best ? { x: best.x, y: best.y, n: bn } : null;
  }
  g.meteorSpot = meteorSpot;
  g.cast = (k, x, y, o) => {
    if (!g.canSkill(k, o)) return false;
    o = o || 0;
    const S = SKILL[k];
    if (k === 'meteor') {
      if (x == null) { const p = meteorSpot(); if (!p) return false; x = p.x; y = p.y; }
      const dmg = waveHp() * S.power;
      ev('skill', { k, x, y, r: S.r, o });
      for (const e of inRange(x, y, S.r, tmp2)) hurt(e, e.boss ? dmg * S.bossMul : dmg, { pierce: true, bossMul: 1 }, null, 0, o);
    } else if (k === 'freeze') {
      for (const e of g.enemies) if (!e.dead) { const t = e.boss ? S.bossT : S.t; e.stun = Math.max(e.stun, t); e.iceT = Math.max(e.iceT, t); }
      ev('skill', { k, o });
    } else { P(o).goldT = S.t; ev('skill', { k, o }); }
    // 스킬 추가 카드: 남은 횟수가 있으면 대기시간 없이 한 번 더
    const p = P(o);
    if (g.mp && p.sx[k] > 0 && g.wave <= p.sxw[k]) { p.sx[k]--; p.sk[k].cd = 1; }
    else p.sk[k].cd = S.cd;
    return true;
  };
  g.toggleAuto = (k, o) => (P(o).sk[k].auto = !P(o).sk[k].auto);
  function autoSkills() {
    for (let o = 0; o < g.pl.length; o++) for (const k of SKILLS) {
      if (!P(o).sk[k].auto || !g.canSkill(k, o)) continue;
      if (k === 'meteor') { const p = meteorSpot(); if (p && p.n >= 4) g.cast(k, p.x, p.y, o); }
      else if (k === 'freeze') { if (g.enemies.length >= 8 || g.enemies.some(e => e.boss || e.dist > PATH.len * .55)) g.cast(k, null, null, o); }
      else if (g.remaining() >= 6) g.cast(k, null, null, o);
    }
  }

  // ===== 카드 고르기 (협동 무한만) =====
  const glKeys = ['atk', 'spd', 'gold'];
  g.chipOk = t => FEAT.chip && t.state !== 'build' && !TOWER[t.type].noAtk && t.lv >= 3;
  g.accelOk = t => FEAT.awaken && !t.awk && t.state !== 'build' && !!AWAKEN[t.type];
  const own = (o, f) => g.towers.some(t => t.owner === o && f(t));
  function cardOk(k, o) {
    const p = P(o);
    if (k === 'chip' || k === 'chest') return own(o, g.chipOk);
    if (k === 'accel') return own(o, g.accelOk);
    if (k === 'reset') return p.rs < CARD_CFG.maxRs;
    if (k === 'heal') return g.lives < CARD_CFG.healMax;
    if (k === 'glob') return glKeys.some(q => p.glob[q] < g.gMax(q));
    return true;
  }
  function makeCard(k, o) {
    const R = g.crnd, w = g.wave, p = P(o);
    if (k === 'gold') { const r = R() < .65 ? 0 : R() < .77 ? 1 : 2; return { k, r, v: Math.round((40 + 10 * w) * [1, 1.8, 3][r] / 5) * 5 }; }
    if (k === 'heal') { const r = R() < .75 ? 0 : 1; return { k, r, v: r ? 8 : 4 }; }
    if (k === 'chip') { const v = rollChip(), gr = chipUnpack(v).gr; return { k, r: gr >= 4 ? 2 : gr >= 2 ? 1 : 0, v }; }
    if (k === 'extra') return { k, r: 1, v: (R() * SKILLS.length) | 0 };
    if (k === 'glob') { const ok = glKeys.map((q, i) => i).filter(i => p.glob[glKeys[i]] < g.gMax(glKeys[i])); return { k, r: 1, v: ok[(R() * ok.length) | 0] }; }
    return { k, r: k === 'chest' ? 2 : k === 'free' ? 0 : 1, v: 0 };
  }
  // 칩 뽑기: 등급은 웨이브별 확률, 신화면 추가 옵션 하나 무작위
  // box: 전설 상자 — 전설·신화 확률 2배, 늘어난 만큼 일반에서 뺌
  function rollChip(box) {
    const R = cr(), odds = chipOdds(g.wave), c = (R() * CHIPS.length) | 0;
    if (box) { odds[0] -= odds[4] + odds[5]; odds[4] *= 2; odds[5] *= 2; }
    let x = R() * 100, gr = 0;
    for (; gr < 5; gr++) { x -= odds[gr]; if (x < 0) break; }
    return chipPack(c, gr, gr === 5 ? (R() * CHIP_X.length) | 0 : -1);
  }
  function dealHand(o) {
    const pool = CARDS.filter(k => cardOk(k, o)), hand = [];
    while (hand.length < 3 && pool.length) {
      let tot = 0; for (const k of pool) tot += CARD[k].w;
      let x = g.crnd() * tot, i = 0;
      for (; i < pool.length - 1; i++) { x -= CARD[pool[i]].w; if (x < 0) break; }
      hand.push(makeCard(pool[i], o)); pool.splice(i, 1);
    }
    return hand;
  }
  function cr() { if (!g.crnd) g.crnd = mulberry32((rnd() * 4294967296) | 0); return g.crnd; }
  function startCards() {
    cr();
    g.phase = 'cards'; g.timer = CARD_CFG.time;
    g.cards = { hand: g.pl.map((p, o) => dealHand(o)), pick: g.pl.map(() => -1) };
    ev('cards', { w: g.wave });
  }
  function endCards() {
    for (let o = 0; o < g.pl.length; o++) if (g.cards.pick[o] < 0) g.pickCard(o, -1);
    g.phase = 'break'; g.timer = CARD_CFG.breakAfter;
  }
  // i < 0 이면 무작위 (시간 초과·친구가 나감)
  g.pickCard = (o, i) => {
    const C = g.cards;
    if (g.phase !== 'cards' || !C || !C.hand[o] || C.pick[o] >= 0) return false;
    const hand = C.hand[o];
    if (i < 0) i = (g.crnd() * hand.length) | 0;
    const c = hand[i]; if (!c) return false;
    C.pick[o] = i;
    const p = P(o), out = { o, k: c.k, r: c.r, v: c.v, auto: false };
    if (c.k === 'gold') p.gold += c.v;
    else if (c.k === 'heal') g.lives += c.v;
    else if (c.k === 'reset') p.rs = Math.min(CARD_CFG.maxRs, p.rs + 1);
    else if (c.k === 'extra') { const k = SKILLS[c.v]; p.sx[k]++; p.sxw[k] = g.wave + CARD_CFG.extraWaves; }
    else if (c.k === 'glob') { const k = glKeys[c.v]; if (p.glob[k] < g.gMax(k)) { p.glob[k]++; dirty(); } else p.gold += g.gCost(k, o); }
    else if (c.k === 'free') p.inv.push({ k: 'free' });
    else if (c.k === 'accel') p.inv.push({ k: 'accel' });
    else if (c.k === 'chip') p.inv.push({ k: 'chip', v: c.v });
    else if (c.k === 'chest') {
      // 보물 상자: 항상 칩 1개 (등급은 칩 카드와 같은 확률)
      const v = rollChip(); p.inv.push({ k: 'chip', v }); out.chip = v;
    }
    ev('card', out);
    if (C.pick.every(x => x >= 0)) endCards();
    return true;
  };
  // 아이템을 내 탑에 쓰기 (무료 강화·각성 가속·칩). i: 진화 갈래, c: 칩 번호(chipPack)
  g.hasItem = (o, k, c) => g.mp ? P(o).inv.findIndex(it => it.k === k && (c == null || it.v === c)) : -1;
  g.canItem = (o, k, t, c) => {
    if (!g.mp || !t || t.owner !== o || over()) return false;
    if (g.hasItem(o, k, c) < 0) return false;
    if (k === 'free') return t.state === 'ready' && t.et < 2;
    if (k === 'accel') return g.accelOk(t);
    if (k === 'chip') return g.chipOk(t) && !!g.chipFit(t, c == null ? P(o).inv[g.hasItem(o, k)].v : c);
    return false;
  };
  g.useItem = (o, k, t, c, i) => {
    if (!g.canItem(o, k, t, c)) return false;
    const p = P(o), ii = g.hasItem(o, k, c), it = p.inv[ii];
    if (k === 'free') {
      let cost, ok;
      if (t.lv < 3) { cost = g.upCost(t); p.gold += cost; ok = g.upgrade(t); }
      else if (t.et === 1) { cost = g.evo2Cost(t); p.gold += cost; ok = g.evolve2(t); }
      else if (i >= 0 && i <= 2) { cost = g.evoCost(t); p.gold += cost; ok = g.evolve(t, i); }
      else return false;
      if (!ok) { p.gold -= cost; return false; }
      t.spent -= cost;   // 공짜로 받은 강화는 판매 값에 안 들어감
    } else if (k === 'accel') { if (!g.accelAdd || !g.accelAdd(t)) return false; }
    let up = 0;
    if (k === 'chip') { up = g.addChip(t, it.v); if (!up) return false; }
    p.inv.splice(ii, 1);
    const e = { k, tid: t.id, x: t.x, y: t.y, o };
    if (k === 'chip') { e.c = chipPack(t.chip.c, t.chip.gr, t.chip.x); if (up === 2) e.up = 1; }
    ev('item', e);
    return true;
  };
  // 칩 끼운 결과 (못 끼우면 null): 같은 종류·같은 등급이면 한 등급↑(전설까지),
  // 같은 종류면 더 높은 등급만, 다른 종류면 바꿔 끼움
  g.chipFit = (t, v) => {
    const it = chipUnpack(v), C = t.chip;
    if (!CHIPS[it.c] || it.gr > 5) return null;
    if (!C || C.c !== it.c) return it;
    if (it.gr === C.gr) return C.gr < 4 ? { c: C.c, gr: C.gr + 1, x: -1 } : null;
    return it.gr > C.gr ? it : null;
  };
  // 1: 끼움/바꿈, 2: 등급 올림
  g.addChip = (t, v) => {
    const f = g.chipFit(t, v); if (!f) return 0;
    const up = t.chip && t.chip.c === f.c && f.gr === t.chip.gr + 1 && chipUnpack(v).gr === t.chip.gr ? 2 : 1;
    t.chip = f; dirty(); return up;
  };

  // ===== 신화 탑 합체 =====
  const NB = [[0, -1], [0, 1], [-1, 0], [1, 0]];
  const mythOk = (t, q) => q && q !== t && q.owner === t.owner && q.type === t.type && q.et === 2 && q.state === 'ready';
  g.mythMate = t => {
    if (!g.mp || !t || t.et !== 2 || t.state !== 'ready') return null;
    for (const [dc, dr] of NB) { const q = g.towerAt(t.c + dc, t.r + dr); if (mythOk(t, q)) return q; }
    return null;
  };
  // 지을 수 있는 수: 10웨이브마다 1개 (최대 10), 지금 가진 수(공사 중 포함)로 셈
  g.mythCap = () => g.mp ? Math.min(MYTH_CFG.max, Math.floor(g.wave / MYTH_CFG.every)) : 0;
  g.mythN = o => { let n = 0; for (const t of g.towers) if (t.owner === o && t.type !== 'toilet' && (t.et >= 3 || (t.pend && t.pend.et === 3))) n++; return n; };
  g.mythCost = t => Math.round(TOWER[t.type].cost * MYTH_CFG.cost / 5) * 5;
  g.canMyth = t => !over() && !!g.mythMate(t) && g.mythN(t.owner) < g.mythCap() && P(t.owner).gold >= g.mythCost(t);
  g.mythMerge = t => {
    if (!g.canMyth(t)) return false;
    const q = g.mythMate(t), c = g.mythCost(t);
    P(t.owner).gold -= c;
    // 칩·각성은 좋은 쪽 하나만 남김
    if (q.chip && (!t.chip || q.chip.gr > t.chip.gr)) t.chip = q.chip;
    if (q.awk) t.awk = true;
    t.ap = Math.max(t.ap || 0, q.ap || 0);
    t.spent += q.spent + c; t.kills += q.kills; t.dmg += q.dmg; t.earned += q.earned;
    g.towers.splice(g.towers.indexOf(q), 1); g.occ.delete(q.r * COLS + q.c); q.dead = true;
    t.state = 'upgrade'; t.pend = { et: 3 }; t.bt = 0; t.btMax = MYTH_CFG.time; t.mcd = 1; dirty();
    ev('myth', { t, x: t.x, y: t.y, qx: q.x, qy: q.y, o: t.owner, k: t.type });
    return true;
  };
  // ===== 태초 합체 (변기탑): 내 신화 탑 2개 (종류 달라도 됨) =====
  const primeOk = (t, q) => q && q !== t && q.owner === t.owner && q.et === 3 && q.type !== 'toilet' && q.state === 'ready';
  g.primeMate = t => {
    if (!g.mp || !t || t.et !== 3 || t.type === 'toilet' || t.state !== 'ready') return null;
    for (const [dc, dr] of NB) { const q = g.towerAt(t.c + dc, t.r + dr); if (primeOk(t, q)) return q; }
    return null;
  };
  g.primeN = o => { let n = 0; for (const t of g.towers) if (t.owner === o && t.type === 'toilet') n++; return n; };
  g.primeCost = () => PRIME_CFG.cost;
  g.canPrime = t => !over() && !!g.primeMate(t) && g.primeN(t.owner) < PRIME_CFG.max && P(t.owner).gold >= PRIME_CFG.cost;
  g.primeMerge = t => {
    if (!g.canPrime(t)) return false;
    const q = g.primeMate(t), c = PRIME_CFG.cost;
    P(t.owner).gold -= c;
    if (q.chip && (!t.chip || q.chip.gr > t.chip.gr)) t.chip = q.chip;
    // 칩은 공격하는 변기탑에 그대로 (금광·깃발 신화에서 온 칩은 없음), 각성은 변기탑엔 없음
    t.spent += q.spent + c; t.kills += q.kills; t.dmg += q.dmg; t.earned += q.earned;
    g.towers.splice(g.towers.indexOf(q), 1); g.occ.delete(q.r * COLS + q.c); q.dead = true;
    const from = t.type;
    t.type = 'toilet'; t.lv = 3; t.evo = -1; t.awk = false; t.ap = 0; t.tgt = 0;
    t.state = 'upgrade'; t.pend = { et: 4 }; t.bt = 0; t.btMax = PRIME_CFG.time; t.mcd = 1; dirty();
    ev('prime', { t, x: t.x, y: t.y, qx: q.x, qy: q.y, o: t.owner, k: from, k2: q.type });
    return true;
  };
  // 똥 웅덩이: 맞은 자리에 남아 위의 적을 느리게 + 계속 피해, 주변 파리 떼가 0.5초마다 물어요
  g.zones = [];
  const PIERCE = { pierce: true, bossMul: 1 };
  function addZone(src, s, x, y) {
    let n = 0, old = -1;
    for (let i = 0; i < g.zones.length; i++) if (g.zones[i].src === src) { n++; if (old < 0) old = i; }
    if (n >= PRIME_CFG.zn) g.zones.splice(old, 1);
    g.zones.push({ src, x, y, r: PRIME_CFG.zr, t: PRIME_CFG.zt, dps: s.dmg * PRIME_CFG.zd, fly: s.dmg * PRIME_CFG.fd, fc: PRIME_CFG.fc * .5 });
    ev('poo', { x, y, r: PRIME_CFG.zr, d: PRIME_CFG.zt, o: src.owner });
  }
  function zoneStep() {
    for (let i = g.zones.length - 1; i >= 0; i--) {
      const z = g.zones[i];
      if ((z.t -= STEP) <= 0 || z.src.dead) { g.zones.splice(i, 1); continue; }
      for (const e of inRange(z.x, z.y, z.r, tmp2)) {
        if (PRIME_CFG.zs >= e.slow || e.slowT <= 0) { e.slow = PRIME_CFG.zs; e.slowT = Math.max(e.slowT, .25); }
        hurt(e, z.dps * STEP, PIERCE, z.src, 1);
      }
      if ((z.fc -= STEP) <= 0) {
        z.fc = PRIME_CFG.fc;
        const L = inRange(z.x, z.y, z.r * PRIME_CFG.fr, tmp2);
        for (let j = 0; j < L.length && j < PRIME_CFG.fn; j++) hurt(L[j], z.fly, PIERCE, z.src, 1);
      }
    }
  }
  // 신화 탑 고유 능력 (6초마다, 사거리 안에 적이 있을 때)
  const byDist = (a, b) => b.dist - a.dist;
  function mythSkill(t, s) {
    const L = inRange(t.x, t.y, t.type === 'quake' ? s.range * 1.5 : s.range, tmp);
    if (!L.length) return false;
    const k = t.type, d = s.dmg, ex = { k, x: t.x, y: t.y, r: s.range, o: t.owner };
    if (k === 'arrow') {
      const T = L.slice().sort(byDist).slice(0, 8);
      for (const e of T) hurt(e, d, s, t, 1);
      ex.pts = T.map(e => ({ x: e.x, y: e.y }));
    } else if (k === 'cannon') {
      const T = L.slice().sort(byDist).slice(0, 3), R = Math.max(1.2, s.splash);
      ex.pts = T.map(e => ({ x: e.x, y: e.y })); ex.r = R;
      for (const p of ex.pts) for (const e of inRange(p.x, p.y, R, tmp2)) hurt(e, d * 2, s, t, 1);
    } else if (k === 'frost') {
      for (const e of L) { const q = e.boss ? .7 : 1.5; e.stun = Math.max(e.stun, q); e.iceT = Math.max(e.iceT, q); hurt(e, d, s, t, 1); }
    } else if (k === 'magic') {
      let b = L[0]; for (const e of L) if (e.hp > b.hp) b = e;
      ex.pts = [{ x: b.x, y: b.y }]; hurt(b, d * 6, s, t, 0);
    } else if (k === 'poison') {
      for (const e of L) { e.pn = Math.max(e.pn, s.maxStack); e.pd = Math.max(e.pd, s.dot); e.pt = s.dotT; }
    } else if (k === 'lightning') {
      ex.pts = L.slice().sort(byDist).slice(0, 8).map(e => ({ x: e.x, y: e.y }));
      for (const e of L) { e.stun = Math.max(e.stun, e.boss ? .25 : .5); hurt(e, d * 1.5, s, t, 1); }
    } else if (k === 'wind') {
      for (const e of L) {
        if (!e.boss && (e.mk || 0) < 2) { e.dist = Math.max(0, e.dist - 2.5); e.mk = (e.mk || 0) + 1; }
        else if (e.boss) { e.slow = Math.max(e.slow, .5); e.slowT = Math.max(e.slowT, 1.5); }
        hurt(e, d, s, t, 1);
      }
    } else if (k === 'toilet') {
      // 파리 대폭주: 사거리 안 모두 물고 냄새 (받는 피해↑)
      ex.pts = L.slice().sort(byDist).slice(0, 10).map(e => ({ x: e.x, y: e.y }));
      for (const e of L) { if (PRIME_CFG.sv >= e.vuln || e.vulnT <= 0) { e.vuln = PRIME_CFG.sv; e.vulnT = PRIME_CFG.svT; } hurt(e, d * PRIME_CFG.sk, PIERCE, t, 1); }
    } else if (k === 'quake') {
      ex.r = s.range * 1.5;
      for (const e of L) { e.stun = Math.max(e.stun, e.boss ? .6 : 1.2); hurt(e, d * 2, s, t, 1); }
    }
    ev('mys', ex);
    return true;
  }
  // 각성 진행
  const awOn = () => g.mp && FEAT.awaken;
  function aw(t, q, v) {
    if (!t || t.awk || !awOn()) return;
    const A = AWAKEN[t.type]; if (!A || A.q !== q) return;
    t.ap += v; if (t.ap >= A.goal) awaken(t);
  }
  function awaken(t) { t.awk = true; t.ap = AWAKEN[t.type].goal; dirty(); ev('awaken', { t, o: t.owner, x: t.x, y: t.y, k: t.type }); }
  g.accelAdd = t => { if (t.awk || !awOn()) return false; t.ap += AWAKEN[t.type].goal * CARD_CFG.accel; if (t.ap >= AWAKEN[t.type].goal) awaken(t); return true; };
  g.resetSkill = (o, k) => {
    const p = P(o);
    if (!g.mp || !SKILL[k] || p.rs <= 0 || p.sk[k].cd <= 0 || over()) return false;
    p.rs--; p.sk[k].cd = 0; ev('rs', { k, o }); return true;
  };

  // 협동은 한 웨이브에 몹 2배 (간격은 절반, 보스는 2.5초 간격)
  g.waveInfo = w => {
    const wi = waveInfo(w); if (!g.mp) return wi;
    const groups = wi.groups.map(q => ({ t: q.t, n: q.n * 2 }));
    return { w, groups, boss: wi.boss, count: wi.count * 2 };
  };
  function startWave(w) {
    g.wave = w; g.phase = 'wave'; g.waveTime = 0; g.sq = []; g.sqi = 0;
    if (g.mp) for (const p of g.pl) for (const k of SKILLS) if (w > p.sxw[k]) p.sx[k] = 0;
    let t = 0;
    for (const grp of (g.mp ? g.waveInfo(w).groups : waveGroups(w))) {
      const gap = g.mp ? (ENEMY[grp.t].boss ? 2.5 : GAP[grp.t] / 2) : GAP[grp.t];
      for (let i = 0; i < grp.n; i++) { g.sq.push({ at: t, type: grp.t }); t += gap; }
      t += 1.5;
    }
    ev('wave', { w, boss: w % 5 === 0 });
  }
  function spawn(type) {
    const D = ENEMY[type], w = g.wave;
    const hp = CFG.hpBase * Math.pow(CFG.hpGrowth, w - 1) * D.hp * dMul(DF.hp, w) * (w > 30 ? Math.pow(CFG.endlessGrowth, w - 30) : 1) * (g.mp ? CFG.mpHp : 1);
    const e = { id: g.nid++, type, hp, max: hp, armor: D.armor, spd: D.spd * dMul(DF.spd, w) * (g.mp ? CFG.mpSpd : 1), vuln: 0, vulnT: 0, iceT: 0, kn: 0, wk: 0, simm: 0, dist: 0, x: 0, y: 0, dx: 0, dy: 1,
      slow: 0, slowT: 0, stun: 0, pn: 0, pd: 0, pt: 0, bd: 0, bt: 0, lives: D.lives, boss: !!D.boss, size: D.size,
      bounty: D.gold * CFG.goldBase * Math.pow(CFG.goldGrowth, w - 1), wob: rnd() * 6.28, hitT: 0 };
    posAt(0, e); g.enemies.push(e);
    if (e.boss) ev('boss', { e });
  }
  // o: 스킬을 쓴 플레이어. 마지막으로 때린 플레이어(e.lo)가 독·화상으로 죽어도 골드를 받음
  function hurt(e, amt, s, src, flags, o) {
    if (e.dead) return;
    if (src) { e.lo = src.owner; if (src.chip && src.chip.x === 3 && rnd() < .1) { amt *= 2; flags |= 2; } }
    else if (o != null) e.lo = o;
    if (!(s && s.pierce)) amt *= 1 - e.armor;
    if (e.boss && s) amt *= s.bossMul;
    if (e.vulnT > 0) amt *= 1 + e.vuln;
    if (e.boss && src && g.mp && g.wave > 30) amt += e.max * CFG.bossPct;
    e.hp -= amt; e.hitT = .12;
    if (src) { src.dmg += amt; aw(src, 'dmg', amt); }
    if (!(flags & 1)) ev('hit', { x: e.x, y: e.y, v: amt, crit: !!(flags & 2) });
    if (e.hp <= 0) kill(e, src);
  }
  function kill(e, src) {
    e.dead = true;
    // 현상금 광산: 범위 안에서 잡힌 적 골드 추가 (여러 개면 가장 큰 것만)
    let bm = 0, bt = null;
    for (const t of g.towers) {
      if (t.state === 'build' || !TOWER[t.type].mine) continue;
      const s = g.stats(t); if (s.bounty <= bm) continue;
      const dx = t.x - e.x, dy = t.y - e.y; if (dx * dx + dy * dy <= s.range * s.range) { bm = s.bounty; bt = t; }
    }
    // 잡은 탑(또는 마지막으로 때린 플레이어)의 주인이 골드를 받고, 현상금 추가분은 광산 주인이 받음
    const o = src ? src.owner : (e.lo || 0), p = P(o);
    const base = e.bounty * (1 + GLOBAL.gold.step * p.glob.gold) * (p.goldT > 0 ? SKILL.gold.mul : 1);
    const kg = src && src.chip && src.chip.x === 4 ? 1 : 0;   // 신화 칩: 처치 골드 +1
    const gold = Math.max(1, Math.round(base * (1 + bm))) + kg;
    const mine = Math.max(1, Math.round(base)) + kg;
    if (bt) { const extra = gold - mine; bt.earned += extra; P(bt.owner).mineGold += extra; P(bt.owner).gold += extra; }
    p.gold += bt ? mine : gold; g.kills++; p.kills++; if (src) { src.kills++; aw(src, 'kills', 1); }
    if (bt) aw(bt, 'gold', gold - mine);
    ev('kill', { x: e.x, y: e.y, gold, boss: e.boss, etype: e.type, o });
    // 협동: 보스를 잡으면 두 사람이 각자 확률로 전설 상자 (바로 열려 칩이 아이템 칸에)
    if (g.mp && e.boss && FEAT.chip) for (let q = 0; q < g.pl.length; q++) if (cr()() < CARD_CFG.bossBox) {
      const v = rollChip(true); P(q).inv.push({ k: 'chip', v }); ev('box', { o: q, chip: v, x: e.x, y: e.y });
    }
  }
  function poison(e, s) {
    if (e.dead) return;
    e.pn = Math.min(e.pn + 1, Math.max(s.maxStack, 1)); e.pd = Math.max(e.pd, s.dot); e.pt = s.dotT;
  }
  // 맞았을 때 붙는 효과 (독·기절·감속·방어 파괴·약화·넉백·바람)
  function onHit(e, s, src) {
    if (e.dead) return;
    if (s.dot) { poison(e, s); aw(src, 'stack', 1); }
    if (s.stun && e.simm <= 0 && rnd() < s.stun) e.stun = Math.max(e.stun, s.stunT);
    if (s.slow && !s.pulse && (s.slow >= e.slow || e.slowT <= 0)) { e.slow = s.slow; e.slowT = s.slowT; }
    if (s.shred) e.armor = Math.max(0, e.armor - s.shred);
    if (s.vuln && (s.vuln >= e.vuln || e.vulnT <= 0)) { e.vuln = s.vuln; e.vulnT = 2; }
    if (s.knock && !e.boss && e.kn < CFG.maxKnock && rnd() < s.knock) { e.dist = Math.max(0, e.dist - s.knockD); e.kn++; }
    if (s.wind && !e.boss && e.wk < CFG.maxWind) { e.dist = Math.max(0, e.dist - s.wind); e.wk++; aw(src, 'push', 1); }
    else if (s.wind && e.boss && (e.slow <= CFG.windBossSlow || e.slowT <= 0)) { e.slow = CFG.windBossSlow; e.slowT = Math.max(e.slowT, 1); aw(src, 'push', 1); }
  }
  function inRange(x, y, R, out) {
    out.length = 0; const R2 = R * R;
    for (const e of g.enemies) {
      if (e.dead || e.y < 0 || e.y > ROWS) continue;
      const dx = e.x - x, dy = e.y - y; if (dx * dx + dy * dy <= R2) out.push(e);
    }
    return out;
  }
  const score = [e => e.dist, e => -e.hp, e => e.hp];
  function best(list, mode) {
    let b = null, bs = -Infinity; const f = score[mode];
    for (const e of list) { const v = f(e); if (v > bs) { bs = v; b = e; } }
    return b;
  }
  function fire(t, s) {
    const L = inRange(t.x, t.y, s.range, tmp);
    if (!L.length) return false;
    if (s.pulse) {
      for (const e of L) {
        hurt(e, s.dmg, s, t, 1);
        if (s.slow >= e.slow || e.slowT <= 0) { e.slow = s.slow; e.slowT = s.slowT; }
        if (s.freeze && e.simm <= 0 && rnd() < s.freeze) e.stun = Math.max(e.stun, s.freezeT);
        if (s.vuln) onHit(e, s, t);
        aw(t, 'slow', 1);
      }
      ev('pulse', { x: t.x, y: t.y, r: s.range, ice: s.freeze > 0 });
      if (t.chip) { const e0 = best(L, t.tgt); if (e0) chipProc(t, e0, s.dmg, e0.x, e0.y); }
      return true;
    }
    // 지진탑: 주변 모두 피해 + 잠깐 멈춤 (보스는 짧게)
    if (s.quake) {
      for (const e of L) {
        hurt(e, s.dmg, s, t, 1);
        if (e.dead) continue;
        if (s.stunAll && e.simm <= 0) { e.stun = Math.max(e.stun, e.boss ? s.stunAll * .6 : s.stunAll); aw(t, 'stun', 1); }
        if (s.shred) e.armor = Math.max(0, e.armor - s.shred);
        if (s.burn) { e.bd = Math.max(e.bd, s.dmg * s.burn); e.bt = 2; }
      }
      ev('quake', { x: t.x, y: t.y, r: s.range, lava: s.burn > 0 });
      if (t.chip) { const e0 = best(L, t.tgt); if (e0) chipProc(t, e0, s.dmg, e0.x, e0.y); }
      return true;
    }
    const tg = best(L, t.tgt);
    t.ang = Math.atan2(tg.y - t.y, tg.x - t.x);
    // 번개탑: 하늘에서 바로 떨어짐 (날아가는 시간 없음)
    if (s.strike) {
      const targets = s.multi > 1 ? L.slice().sort((a, b) => score[t.tgt](b) - score[t.tgt](a)).slice(0, s.multi) : [tg];
      for (const e0 of targets) {
        const x = e0.x, y = e0.y;
        ev('strike', { x, y, r: s.splash, stun: s.stun > 0 });
        for (const e of inRange(x, y, s.splash, tmp2)) { hurt(e, s.dmg, s, t, e === e0 ? 0 : 1); onHit(e, s, t); }
        if (t.chip) chipProc(t, e0, s.dmg, x, y);
      }
      return true;
    }
    if (s.chain) {
      const pts = [{ x: t.x, y: t.y - .3 }], hit = new Set(); let cur = tg, d = s.dmg;
      for (let i = 0; i < s.chain && cur; i++) {
        hit.add(cur); pts.push({ x: cur.x, y: cur.y }); hurt(cur, d, s, t, 0); d *= s.chainFall;
        let nb = null, nd = 1.8 * 1.8;
        for (const e of g.enemies) { if (e.dead || hit.has(e)) continue; const dx = e.x - cur.x, dy = e.y - cur.y, q = dx * dx + dy * dy; if (q < nd) { nd = q; nb = e; } }
        cur = nb;
      }
      ev('chain', { pts });
      if (t.chip) chipProc(t, tg, s.dmg, tg.x, tg.y);
      return true;
    }
    if (s.burn) {
      ev('flame', { x: t.x, y: t.y, tx: tg.x, ty: tg.y });
      for (const e of inRange(tg.x, tg.y, s.splash, tmp2)) {
        hurt(e, s.dmg, s, t, e === tg ? 0 : 1);
        if (!e.dead) { e.bd = Math.max(e.bd, s.dmg * s.burn); e.bt = 2; }
      }
      if (t.chip) chipProc(t, tg, s.dmg, tg.x, tg.y);
      return true;
    }
    let targets;
    if (s.multi > 1) { targets = L.slice().sort((a, b) => score[t.tgt](b) - score[t.tgt](a)).slice(0, s.multi); }
    else targets = [tg];
    const B = TOWER[t.type];
    for (const e of targets) {
      const crit = s.crit && rnd() < s.crit;
      g.projs.push({ x: t.x, y: t.y - .3, sx: t.x, sy: t.y - .3, e, tx: e.x, ty: e.y, spd: B.pspd, kind: B.proj, dmg: s.dmg * (crit ? s.critMul : 1), crit, s, src: t, evo: t.evo, chip: t.chip ? t.chip.c : -1 });
    }
    ev('shot', { kind: B.proj });
    return true;
  }
  // ===== 발사체 칩 효과: 탑의 '주 목표'를 맞힌 뒤에 한 번 =====
  const tmp3 = [];
  function chipProc(t, e, amt, hx, hy) {
    const C = t && t.chip; if (!C || !e) return;
    const k = CHIPS[C.c], N = CHIP_V[k][C.gr];
    const show = g.t - (t.cfx || -9) > .2; if (show) t.cfx = g.t;
    if (k === 'exec') {
      if (!e.dead && e.hp <= e.max * (e.boss ? N.boss : N.thr)) {
        t.dmg += Math.max(0, e.hp); e.lo = t.owner; e.hp = 0; ev('chip', { k, x: e.x, y: e.y }); kill(e, t);
      }
      return;
    }
    const d = amt * N.f, R = CHIP_R[k], hit = tmp3; hit.length = 0;
    if (k === 'pierce') {
      // 관통: 맞은 적을 뚫고 길 위 줄지어 선 적들까지 (가까운 순서)
      const d0 = e.dist;
      for (const q of g.enemies) {
        if (q === e || q.dead || q.y < 0 || q.y > ROWS) continue;
        const a = Math.abs(q.dist - d0); if (a <= R) { q._a = a; hit.push(q); }
      }
      hit.sort((a, b) => a._a - b._a); hit.length = Math.min(hit.length, N.n);
      for (const q of hit) hurt(q, d, null, t, 1);
      if (show && hit.length) { hit.sort((a, b) => a.dist - b.dist); ev('chip', { k, pts: [{ x: hx, y: hy }, ...hit.map(q => ({ x: q.x, y: q.y }))] }); }
    } else if (k === 'rico') {
      const pts = [{ x: hx, y: hy }]; let cx = hx, cy = hy; const used = new Set([e]);
      for (let b = 0; b < N.n; b++) {
        let nb = null, nd = R * R;
        for (const q of g.enemies) { if (q.dead || used.has(q) || q.y < 0 || q.y > ROWS) continue; const dx = q.x - cx, dy = q.y - cy, z = dx * dx + dy * dy; if (z < nd) { nd = z; nb = q; } }
        if (!nb) break;
        used.add(nb); pts.push({ x: nb.x, y: nb.y }); hurt(nb, d, null, t, 1); cx = nb.x; cy = nb.y;
      }
      if (show && pts.length > 1) ev('chip', { k, pts });
    } else if (k === 'split') {
      const R2 = R * R;
      for (const q of g.enemies) { if (q === e || q.dead || q.y < 0 || q.y > ROWS) continue; const dx = q.x - hx, dy = q.y - hy, z = dx * dx + dy * dy; if (z <= R2) { q._a = z; hit.push(q); } }
      hit.sort((a, b) => a._a - b._a); hit.length = Math.min(hit.length, N.n);
      for (const q of hit) hurt(q, d, null, t, 1);
      if (show) ev('chip', { k, x: hx, y: hy, n: N.n, pts: hit.map(q => ({ x: q.x, y: q.y })) });
    }
    hit.length = 0;
  }
  function hitProj(p) {
    const s = p.s;
    if (s.splash > 0) {
      ev('boom', { x: p.tx, y: p.ty, r: s.splash, kind: p.kind });
      for (const e of inRange(p.tx, p.ty, s.splash, tmp2)) {
        hurt(e, p.dmg, s, p.src, e === p.e ? (p.crit ? 2 : 0) : 1);
        onHit(e, s, p.src);
      }
    } else if (p.e && !p.e.dead) {
      hurt(p.e, p.dmg, s, p.src, p.crit ? 2 : 0);
      onHit(p.e, s, p.src);
    }
    if (p.src && p.src.chip && !p.src.dead) chipProc(p.src, p.e, p.dmg, p.tx, p.ty);
    if (p.kind === 'poop' && p.src && !p.src.dead) addZone(p.src, s, p.tx, p.ty);
  }

  g.step = () => {
    if (over()) return;
    g.t += STEP;
    // 진행 단계
    if (g.phase === 'countdown') { g.timer -= STEP; if (g.timer <= 0) startWave(1); }
    else if (g.phase === 'break') { g.timer -= STEP; if (g.timer <= 0) startWave(g.wave + 1); }
    else if (g.phase === 'cards') { g.timer -= STEP; if (g.timer <= 0) endCards(); }
    if (g.phase === 'wave') {
      g.waveTime += STEP;
      while (g.sqi < g.sq.length && g.sq[g.sqi].at <= g.waveTime) spawn(g.sq[g.sqi++].type);
    }
    for (const p of g.pl) { for (const k of SKILLS) if (p.sk[k].cd > 0) p.sk[k].cd -= STEP; if (p.goldT > 0) p.goldT -= STEP; }
    if (g.phase === 'wave') autoSkills();
    // 타워
    for (const t of g.towers) {
      if (t.state !== 'ready') {
        t.bt += STEP;
        if (t.bt >= t.btMax) {
          const was = t.state;
          if (t.pend) { if (t.pend.lv) t.lv = t.pend.lv; if (t.pend.evo != null) { t.evo = t.pend.evo; t.et = 1; } if (t.pend.et) t.et = t.pend.et; t.pend = null; }
          t.state = 'ready'; dirty(); t.cd = .2;
          ev('done', t.et >= 4 ? { t, was, pr: 1 } : t.et >= 3 && was === 'upgrade' ? { t, was, my: 1 } : { t, was });
          if (g.phase === 'prep') { g.phase = 'countdown'; g.timer = CFG.firstDelay; ev('firstReady'); }
        }
        continue;
      }
      if (TOWER[t.type].noAtk) continue;
      t.cd -= STEP;
      if (t.cd <= 0) {
        const s = g.stats(t);
        if (fire(t, s)) t.cd += 1 / s.rate; else t.cd = 0;
      }
      if (t.et >= 3 && (t.mcd = (t.mcd || 0) - STEP) <= 0) t.mcd = mythSkill(t, g.stats(t)) ? MYTH_CFG.cd : .5;
    }
    if (g.zones.length) zoneStep();
    // 적
    for (const e of g.enemies) {
      if (e.dead) continue;
      if (e.hitT > 0) e.hitT -= STEP;
      if (e.pt > 0) { e.pt -= STEP; hurt(e, e.pn * e.pd * STEP, { pierce: true, bossMul: 1 }, null, 1); if (e.pt <= 0) { e.pn = 0; e.pd = 0; } if (e.dead) continue; }
      if (e.bt > 0) { e.bt -= STEP; hurt(e, e.bd * STEP, { pierce: false, bossMul: 1 }, null, 1); if (e.bt <= 0) e.bd = 0; if (e.dead) continue; }
      if (e.slowT > 0) { e.slowT -= STEP; if (e.slowT <= 0) e.slow = 0; }
      if (e.vulnT > 0) { e.vulnT -= STEP; if (e.vulnT <= 0) e.vuln = 0; }
      if (e.iceT > 0) e.iceT -= STEP;
      let f = 1 - e.slow;
      if (e.stun > 0) { e.stun -= STEP; f = 0; if (e.stun <= 0) e.simm = CFG.stunImmune; }
      else if (e.simm > 0) e.simm -= STEP;
      e.dist += e.spd * f * STEP;
      if (e.dist >= PATH.len) {
        e.dead = true; e.leaked = true;
        g.lives -= e.lives; g.leakLog[g.wave] = (g.leakLog[g.wave] || 0) + e.lives;
        ev('leak', { n: e.lives, boss: e.boss });
        if (g.lives <= 0) { g.lives = 0; g.phase = 'lost'; ev('lost', { w: g.wave }); return; }
        continue;
      }
      posAt(e.dist, e);
    }
    // 투사체
    for (const p of g.projs) {
      if (p.e && !p.e.dead) { p.tx = p.e.x; p.ty = p.e.y; }
      const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), mv = p.spd * STEP;
      if (d <= mv) { p.x = p.tx; p.y = p.ty; hitProj(p); p.done = true; }
      else { p.x += dx / d * mv; p.y += dy / d * mv; }
    }
    if (g.projs.some(p => p.done)) g.projs = g.projs.filter(p => !p.done);
    if (g.enemies.some(e => e.dead)) g.enemies = g.enemies.filter(e => !e.dead);
    // 웨이브 끝
    if (g.phase === 'wave' && g.sqi >= g.sq.length && !g.enemies.length) {
      const bonus = Math.round(CFG.clearBase + CFG.clearPerWave * g.wave);
      for (const p of g.pl) p.gold += bonus; ev('clear', { w: g.wave, bonus });
      // 금광: 웨이브를 막을 때마다 골드 (공사 중 금광도 지금 단계로 지급, 새로 짓는 중이면 없음)
      for (const t of g.towers) {
        if (t.state === 'build' || !TOWER[t.type].mine) continue;
        const s = g.stats(t), jp = s.jp > 0 && rnd() < s.jp, v = Math.round(s.mine * (jp ? s.jpMul : 1));
        P(t.owner).gold += v; t.earned += v; P(t.owner).mineGold += v; ev('mine', { x: t.x, y: t.y, gold: v, jp, o: t.owner });
        aw(t, 'gold', v);
      }
      if (awOn()) for (const t of g.towers) if (t.state === 'ready' && TOWER[t.type].aura) aw(t, 'waves', 1);
      if (g.wave >= g.maxWave) { g.phase = 'won'; ev('won'); }
      else if (g.mp && g.wave % CARD_CFG.every === 0) startCards();
      else { g.phase = 'break'; g.timer = CFG.breakTime; }
    }
  };
  return g;
}

const API = { AWAKEN, CARD, CARDS, CARD_CFG, CHIP, CHIPS, CHIP_GR, CHIP_X, CHIP_V, chipPack, chipUnpack, chipOdds, MYTH, MYTH_CFG, PRIME, PRIME_CFG, TYPES_ALL, FEAT, STEP, MAP, BIG, COLS, ROWS, CFG, DIFF, DIFFS, SKILL, SKILLS, ENEMY, TOWER, TYPES, UPG, EVO, GLOBAL, TARGETS, PATH, DECOR, DECOR_SET, BUILDABLE, posAt, waveInfo, statsOf, createGame };
root.TDLogic = API;
})(typeof window !== 'undefined' ? window : globalThis);
