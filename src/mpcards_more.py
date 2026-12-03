# mpcards.py 'more' 단계: 칩(친구가 자기 탑에 장착) · 각성 동기화
H.evaluate("""(() => { const g = __td.g(); const t = g.towers.find(t => t.owner === 1 && t.type === 'magic' && t.r > 6 && t.r < 18 && t.c > 4 && t.c < 18);
  t.lv = 3; t.state = 'ready'; t.pend = null; g.pl[1].inv.length = 0; g.pl[1].inv.push({ k: 'chip', c: 1, n: 1 }); window.__tid = t.id; })()""")
G.wait_for_timeout(900)
tid = H.evaluate('window.__tid')
print('guest inv (chip)', G.inner_text('#inv').replace('\n', ' / '))
G.tap('#inv button >> nth=0'); G.wait_for_timeout(200)
t = G.evaluate(f"(() => {{ const t = __td.g().towers.find(t => t.id === {tid}); return [t.c, t.r]; }})()")
ts, ox, oy, hh, cx, cy = G.evaluate(f"__td.cam({t[0]} - 6, {t[1]} - 9), __td.geo()")
G.touchscreen.tap(ox + (t[0] + .5 - cx) * ts, oy + (t[1] + .5 - cy) * ts); G.wait_for_timeout(1000)
print('chip on guest tower (host view)', H.evaluate(f"JSON.stringify(__td.g().towers.find(t => t.id === {tid}).chip)"), '| guest view', G.evaluate(f"JSON.stringify(__td.g().towers.find(t => t.id === {tid}).chip)"))
H.evaluate("(() => { const g = __td.g(); if (g.canCall()) g.callNext(); })()"); G.wait_for_timeout(4000)
print('guest projectiles with chip', G.evaluate("__td.g().projs.filter(p => p.chip >= 0).length"), 'of', G.evaluate("__td.g().projs.length"))
if H.evaluate("typeof __td.g().towers[0].ap") == 'number':
    H.evaluate(f"(() => {{ const g = __td.g(), t = g.towers.find(t => t.id === {tid}); g.accelAdd(t); g.accelAdd(t); g.accelAdd(t); }})()"); G.wait_for_timeout(1500)
    print('awaken host', H.evaluate(f"__td.g().towers.find(t => t.id === {tid}).awk"), '| guest', G.evaluate(f"__td.g().towers.find(t => t.id === {tid}).awk"))
G.screenshot(path=f'{out}/c3_guest_chip.png')
