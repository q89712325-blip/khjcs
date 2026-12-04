# mpmyth.py — 가짜 Firebase로 두 폰 협동 '신화 탑 합체 + 칩 등급' 점검
import os, sys
from playwright.sync_api import sync_playwright
url = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:9200/index.html'
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'); os.makedirs(out, exist_ok=True)
errors = []
def attach(p, name):
    p.on('console', lambda m: errors.append(f'{name}: {m.text}') if m.type == 'error' and '404' not in m.text else None)
    p.on('pageerror', lambda e: errors.append(f'{name}: {e}'))
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def phone():
        c = b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=2, has_touch=True, is_mobile=True)
        return c, c.new_page()
    ch, H = phone(); attach(H, 'host'); H.goto(url); H.wait_for_timeout(400)
    cg, G = phone(); attach(G, 'guest'); G.goto(url); G.wait_for_timeout(400)
    H.tap('.db[data-d="mp"]'); H.tap('#mpBody [data-m="host"]'); H.wait_for_selector('#mp .code', timeout=5000)
    code = H.inner_text('#mp .code')
    G.tap('.db[data-d="mp"]'); G.tap('#mpBody [data-m="join"]')
    for d in code: G.tap(f'#mp .key[data-k="{d}"]')
    G.wait_for_timeout(1500)
    print('started', H.evaluate('__td.g().mp'), G.evaluate('__td.me()'))
    # 친구 탑 2개 (옆 칸), 방장 탑 1개 (친구 탑 옆) — 모두 5단계로
    pos = H.evaluate("""(() => { const g = __td.g(), M = g.map; g.pl[0].gold = 99999; g.pl[1].gold = 99999;
      for (const k of M.BUILDABLE) { const c = k % M.COLS, r = (k / M.COLS) | 0;
        if (r > 6 && r < 18 && c > 4 && c < 18 && g.tileFree(c + 1, r) && g.tileFree(c + 2, r) && g.tileFree(c, r)) return [c, r]; } })()""")
    c, r = pos
    G.evaluate(f"__td.cmd({{a:'build', k:'arrow', c:{c}, r:{r}}})"); G.evaluate(f"__td.cmd({{a:'build', k:'arrow', c:{c + 1}, r:{r}}})")
    H.evaluate(f"__td.cmd({{a:'build', k:'arrow', c:{c + 2}, r:{r}}})")
    G.wait_for_timeout(1200)
    H.evaluate("""(() => { const g = __td.g(); for (const t of g.towers) { t.state = 'ready'; t.pend = null; t.lv = 3; t.evo = t.id % 3; t.et = 2; t._s = null; }
      const gt = g.towers.filter(t => t.owner === 1); gt[0].chip = { c: 0, gr: 1, x: -1 }; gt[1].chip = { c: 2, gr: 3, x: -1 }; gt[1].awk = true; })()""")
    G.wait_for_timeout(1000)
    def tap_tile(P, c, r):
        ts, ox, oy, hh, cx, cy = P.evaluate(f"__td.cam({c} - 6, {r} - 9), __td.geo()")
        P.touchscreen.tap(ox + (c + .5 - cx) * ts, oy + (r + .5 - cy) * ts); P.wait_for_timeout(350)
    # 웨이브 0: 신화 0/0 → 합체 버튼은 보이지만 못 누름
    tap_tile(G, c, r)
    print('guest pop main (w0):', G.inner_text('#pop .pm'), '| row:', G.inner_text('#pop .mr') if G.query_selector('#pop .mr') else '-')
    G.tap('#pop [data-a="up"]'); G.wait_for_timeout(200); print('  warn:', G.inner_text('#pop .pd'))
    G.screenshot(path=f'{out}/m1_guest_cap0.png')
    H.evaluate("(() => { const g = __td.g(); g.wave = 10; g.phase = 'break'; g.timer = 999; })()"); G.wait_for_timeout(900)
    G.evaluate('__td.select(null)'); tap_tile(G, c, r)
    print('guest pop main (w10):', G.inner_text('#pop .pm'), '| inv label:', G.inner_text('#inv .mc'))
    G.screenshot(path=f'{out}/m2_guest_merge_btn.png')
    # 방장 탑은 옆에 같은 종류가 있어도 친구 탑과는 안 합쳐짐
    H.evaluate('__td.select(null)'); tap_tile(H, c + 2, r)
    print('host pop main (friend tower next to it):', H.inner_text('#pop .pm'))
    G.tap('#pop [data-a="up"]'); G.wait_for_timeout(1200)
    print('after merge host:', H.evaluate("__td.g().towers.map(t => [t.owner, t.c, t.et, t.state, t.pend && t.pend.et, t.chip && t.chip.gr, t.awk])"))
    print('after merge guest:', G.evaluate("__td.g().towers.map(t => [t.owner, t.c, t.et, t.state, t.pend && t.pend.et, t.chip && t.chip.gr, t.awk])"), '| gold p1', H.evaluate('__td.g().pl[1].gold'))
    G.wait_for_timeout(300); G.screenshot(path=f'{out}/m3_guest_merging.png')
    H.evaluate('__td.ff(11)'); G.wait_for_timeout(1500)
    print('mythic done host', H.evaluate("__td.g().towers.filter(t => t.et >= 3).length"), 'guest', G.evaluate("__td.g().towers.filter(t => t.et >= 3).length"), '| guest inv label', G.inner_text('#inv .mc'))
    G.evaluate('__td.select(null)'); tap_tile(G, c, r)
    print('guest pop on mythic:', G.inner_text('#pop .pn').replace('\n', ' / '), '|', G.inner_text('#pop .pd'))
    G.screenshot(path=f'{out}/m4_guest_mythic.png')
    # 신화 고유 능력이 친구 화면에도 보이는지 (웨이브 진행)
    G.evaluate('__td.select(null)')
    H.evaluate("(() => { const g = __td.g(); g.phase = 'break'; g.timer = .1; })()"); 
    seen = G.evaluate("""new Promise(res => { let n = 0; const g0 = __td.g; const t0 = performance.now();
      const iv = setInterval(() => { const ev = __td.g().events; for (const e of ev) if (e.type === 'mys') n++; if (performance.now() - t0 > 14000) { clearInterval(iv); res(n); } }, 30); })""")
    print('guest saw myth-skill events (approx):', seen, '| host towers kills', H.evaluate("__td.g().towers.map(t => t.kills)"))
    G.screenshot(path=f'{out}/m5_guest_wave.png'); H.screenshot(path=f'{out}/m5_host_wave.png')
    # 칩 카드 등급 테두리 + 아이템 이름
    H.evaluate("""(() => { const g = __td.g(), L = TDLogic; g.enemies.length = 0; g.sq = []; g.sqi = 0; g.wave = 15; g.phase = 'wave';
      })()"""); H.wait_for_timeout(600)
    H.evaluate("""(() => { const g = __td.g(), L = TDLogic; if (g.phase === 'cards') {
      g.cards.hand[1] = [0, 3, 5].map(gr => ({ k: 'chip', r: gr >= 4 ? 2 : gr >= 2 ? 1 : 0, v: L.chipPack(gr % 4, gr, gr === 5 ? 3 : -1) })); g.cards.hand[1][0].v = L.chipPack(2, 3, -1); } })()""")
    G.wait_for_timeout(1000)
    print('guest cards:', G.evaluate("[...document.querySelectorAll('#cards .card')].map(e => e.className + ':' + e.querySelector('.cr').textContent + ':' + e.querySelector('.cn').textContent).join(' | ')"))
    G.screenshot(path=f'{out}/m6_guest_chip_cards.png')
    G.tap('#cards .card[data-i="0"]'); G.wait_for_timeout(1300)
    print('guest inv after pick:', G.inner_text('#inv').replace('\n', ' / '), '| item mode', G.evaluate('JSON.stringify(__td.item())'))
    # 같은 종류·같은 등급(영웅 분열) → 신화 탑(영웅 분열)에 끼우면 전설로
    H.evaluate("(() => { const g = __td.g(); if (g.phase === 'cards') g.pickCard(0, -1); })()"); G.wait_for_timeout(1200)
    if G.evaluate('!!__td.item()'):
        tap_tile(G, c, r); G.wait_for_timeout(1200)
    print('chip on mythic after same grade (host):', H.evaluate("JSON.stringify(__td.g().towers.find(t => t.et >= 3).chip)"), '| guest', G.evaluate("JSON.stringify(__td.g().towers.find(t => t.et >= 3).chip)"))
    G.screenshot(path=f'{out}/m7_guest_chip_up.png')
    # 팔면 다시 지을 수 있음
    H.evaluate("(() => { const g = __td.g(); if (g.phase === 'cards') { g.pickCard(0, -1); } })()")
    tid = H.evaluate("__td.g().towers.find(t => t.et >= 3).id")
    G.evaluate(f"__td.cmd({{a:'sell', id:{tid}}})"); G.wait_for_timeout(1000)
    print('after sell: mythN p1', H.evaluate('__td.g().mythN(1)'), 'cap', H.evaluate('__td.g().mythCap()'), '| guest label', G.inner_text('#inv .mc'))
    b.close()
print('ERRORS:', errors if errors else 'none')
