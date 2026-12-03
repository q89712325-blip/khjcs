// same.mjs — 혼자 하기 규칙이 바뀌지 않았는지 확인 (같은 씨앗 → 같은 결과)
// 사용: node same.mjs > out.txt  (고치기 전·후 결과를 비교)
import fs from 'fs';
import vm from 'vm';
vm.runInThisContext(fs.readFileSync(new URL('./logic.js', import.meta.url), 'utf8'));
const L = globalThis.TDLogic;
const out = [];
for (const diff of ['normal', 'hard', 'endless']) for (let seed = 1; seed <= 4; seed++) {
  const g = L.createGame(seed * 101, diff);
  if (seed % 2) for (const k of L.SKILLS) g.sk[k].auto = true;
  const tiles = [...L.BUILDABLE]; let n = 0, oi = 0;
  while (!g.isOver() && g.t < 4000) {
    if (n++ % 30 === 0) {
      const type = L.TYPES[oi % L.TYPES.length], k = tiles[(oi * 7 + seed) % tiles.length];
      if (g.towers.length < 6 + g.wave && g.build(type, k % 12, (k / 12) | 0)) oi++;
      else if (g.tileFree(k % 12, (k / 12) | 0) === false) oi++;
      for (const t of g.towers) { if (t.lv < 3) g.upgrade(t); else if (t.evo < 0) g.evolve(t, t.id % 3); else g.evolve2(t); }
      if (g.wave > 6) for (const k2 of ['atk', 'spd', 'gold']) g.buyG(k2);
      if (g.canCall() && g.wave % 3 === 0) g.callNext();
    }
    g.step(); g.events.length = 0;
  }
  out.push(`${diff} ${seed}: ${g.phase} w${g.wave} lives${g.lives} gold${Math.round(g.gold)} kills${g.kills} mine${Math.round(g.mineGold)} towers${g.towers.length} t${g.t.toFixed(2)} glob${JSON.stringify(g.glob)}`);
}
console.log(out.join('\n'));
