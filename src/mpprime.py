# mpprime.py — 가짜 Firebase로 두 폰 협동 '태초 합체(변기탑)' 점검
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
    pos = H.evaluate("""(() => { const g = __td.g(), M = g.map; g.pl[0].gold = 99999; g.pl[1].gold = 99999;
      for (const k of M.BUILDABLE) { const c = k % M.COLS, r = (k / M.COLS) | 0;
        if (r > 6 && r < 18 && c > 4 && c < 18 && g.tileFree(c + 1, r) && g.tileFree(c + 2, r) && g.tileFree(c, r)) return [c, r]; } })()""")
    c, r = pos
    # 친구: 마법·대포 신화 탑 (옆 칸), 방장: 궁수 신화 탑 (친구 탑 옆)
    G.evaluate(f"__td.cmd({{a:'build', k:'magic', c:{c}, r:{r}}})"); G.evaluate(f"__td.cmd({{a:'build', k:'cannon', c:{c + 1}, r:{r}}})")
    H.evaluate(f"__td.cmd({{a:'build', k:'arrow', c:{c + 2}, r:{r}}})")
    G.wait_for_timeout(1200)
    print('guest build toilet directly (should be false on host):', H.evaluate(f"__td.g().build('toilet', {c}, {r + 2}, 1) === null"))
    H.evaluate("""(() => { const g = __td.g(); g.wave = 20; g.phase = 'break'; g.timer = 999;
      for (const t of g.towers) { t.state = 'ready'; t.pend = null; t.lv = 3; t.evo = t.id % 3; t.et = 3; t._s = null; }
      const gt = g.towers.filter(t => t.owner === 1); gt[1].chip = { c: 1, gr: 3, x: -1 }; })()""")
    G.wait_for_timeout(1000)
    def tap_tile(P, c, r):
        ts, ox, oy, hh, cx, cy = P.evaluate(f"__td.cam({c} - 6, {r} - 9), __td.geo()")
        P.touchscreen.tap(ox + (c + .5 - cx) * ts, oy + (r + .5 - cy) * ts); P.wait_for_timeout(350)
    tap_tile(G, c, r)
    print('guest pop main:', G.inner_text('#pop .pm'), '| desc:', G.inner_text('#pop .pd'))
    print('guest inv:', G.inner_text('#inv').replace('\n', ' / '))
    G.screenshot(path=f'{out}/p1_guest_prime_btn.png')
    H.evaluate('__td.select(null)'); tap_tile(H, c + 2, r)
    print('host pop main (friend myth next to it):', H.inner_text('#pop .pm'), '|', H.inner_text('#pop .mr') if H.query_selector('#pop .mr') else '-')
    G.tap('#pop [data-a="up"]'); G.wait_for_timeout(1300)
    print('after merge host:', H.evaluate("__td.g().towers.map(t => [t.owner, t.type, t.et, t.state, t.pend && t.pend.et, t.chip && t.chip.gr])"), '| myth p1', H.evaluate('__td.g().mythN(1)'), 'prime p1', H.evaluate('__td.g().primeN(1)'))
    print('after merge guest:', G.evaluate("__td.g().towers.map(t => [t.owner, t.type, t.et, t.state, t.pend && t.pend.et])"))
    G.wait_for_timeout(300); G.screenshot(path=f'{out}/p2_guest_merging.png')
    H.evaluate('__td.ff(13)'); G.wait_for_timeout(1500)
    print('done host', H.evaluate("__td.g().towers.filter(t => t.et >= 4).length"), 'guest', G.evaluate("__td.g().towers.filter(t => t.et >= 4).length"), '| guest inv', G.inner_text('#inv').replace('\n', ' / '))
    G.evaluate('__td.select(null)'); tap_tile(G, c, r)
    print('guest pop on toilet:', G.inner_text('#pop .pn').replace('\n', ' / '), '|', G.inner_text('#pop .pd'), '|', G.inner_text('#pop .pm'))
    G.screenshot(path=f'{out}/p3_guest_toilet_pop.png')
    G.evaluate('__td.select(null)')
    # 웨이브: 똥 폭탄·웅덩이·파리 대폭주가 친구 화면에도 오는지
    H.evaluate("(() => { const g = __td.g(); g.lives = 9999; g.phase = 'break'; g.timer = .1; })()")
    seen = G.evaluate("""new Promise(res => { const n = { poo: 0, mys: 0, poop: 0, boom: 0 }; const t0 = performance.now();
      const iv = setInterval(() => { const g = __td.g(); for (const e of g.events) { if (e.type === 'poo') n.poo++; if (e.type === 'mys' && e.k === 'toilet') n.mys++; if (e.type === 'boom' && e.kind === 'poop') n.boom++; }
        if (g.projs.some(p => p.kind === 'poop')) n.poop++; if (performance.now() - t0 > 9000) { clearInterval(iv); res(n); } }, 20); })""")
    print('guest saw:', seen, '| host zones', H.evaluate('__td.g().zones.length'), '| toilet dmg', H.evaluate("Math.round(__td.g().towers.find(t => t.type === 'toilet').dmg)"))
    G.evaluate(f"__td.cam({c} - 5, {r} - 6)"); G.wait_for_timeout(250)
    G.screenshot(path=f'{out}/p4_guest_wave.png'); H.evaluate(f"__td.cam({c} - 5, {r} - 6)"); H.screenshot(path=f'{out}/p4_host_wave.png')
    # 2번째 변기탑은 안 됨: 친구가 신화 탑 2개 더
    print('2 more myth built:', H.evaluate("""(() => { const g = __td.g(), M = g.map; g.phase = 'break'; g.timer = 999; g.enemies.length = 0; g.sq = []; g.sqi = 0;
      for (const k of M.BUILDABLE) { const c = k % M.COLS, r = (k / M.COLS) | 0; if (g.tileFree(c, r) && g.tileFree(c + 1, r) && g.canPlace(c + 1, r)) { g.build('quake', c, r, 1); g.build('wind', c + 1, r, 1); return [c, r]; } } })()"""))
    H.evaluate("(() => { const g = __td.g(); for (const t of g.towers) if (t.type !== 'toilet') { t.state = 'ready'; t.pend = null; t.lv = 3; t.evo = 0; t.et = 3; t._s = null; } })()")
    t2 = H.evaluate("(() => { const g = __td.g(); const t = g.towers.find(t => t.owner === 1 && t.type === 'quake'); return t ? [!!g.primeMate(t), g.canPrime(t), g.mythN(1)] : null; })()")
    print('second toilet blocked (mate, can, mythN):', t2)
    # 팔면 다시 가능
    tid = H.evaluate("__td.g().towers.find(t => t.type === 'toilet').id")
    G.evaluate(f"__td.cmd({{a:'sell', id:{tid}}})"); G.wait_for_timeout(1000)
    print('after sell: primeN', H.evaluate('__td.g().primeN(1)'), 'can', H.evaluate("(() => { const g = __td.g(); const t = g.towers.find(t => t.owner === 1 && t.type === 'quake'); return t ? g.canPrime(t) : null; })()"))
    b.close()
print('ERRORS:', errors if errors else 'none')
