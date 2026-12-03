# mpcards.py — 가짜 Firebase로 두 폰 협동 새 기능 점검 (카드·아이템·스킬 초기화·칩·각성)
import os, sys, json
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
    # 두 사람 탑을 많이 지어 웨이브를 빨리 깸
    H.evaluate("""(() => { const g = __td.g(), M = g.map; g.pl[0].gold = 99999; g.pl[1].gold = 99999; let i = 0;
      for (const k of M.BUILDABLE) { if (i++ % 3) continue; g.build(i % 4 ? 'magic' : 'arrow', k % M.COLS, (k / M.COLS) | 0, i % 2); } })()""")
    for _ in range(60):
        H.evaluate("(() => { const g = __td.g(); if (g.canCall()) g.callNext(); })()")
        H.evaluate("__td.ff(3)")
        if H.evaluate("__td.g().phase") == 'cards': break
    G.wait_for_timeout(1200)
    print('host phase', H.evaluate('__td.g().phase'), 'wave', H.evaluate('__td.g().wave'), '| guest phase', G.evaluate('__td.g().phase'))
    print('guest sees own hand', G.evaluate("JSON.stringify(__td.g().cards && __td.g().cards.hand[1].map(c => c.k))"), '| host has', H.evaluate("JSON.stringify(__td.g().cards.hand[1].map(c => c.k))"))
    print('guest overlay', G.evaluate("document.getElementById('cards').classList.contains('show')"), G.evaluate("[...document.querySelectorAll('#cards .cn')].map(e=>e.textContent).join(',')"))
    G.screenshot(path=f'{out}/c1_guest_cards.png')
    G.tap('#cards .card[data-i="1"]'); G.wait_for_timeout(1200)
    print('host picks after guest tap', H.evaluate("JSON.stringify(__td.g().cards && __td.g().cards.pick)"), '| host overlay who', H.inner_text('#cards .who') if H.evaluate("document.getElementById('cards').classList.contains('show')") else '-')
    H.tap('#cards .card[data-i="2"]'); G.wait_for_timeout(1200)
    print('after both: host phase', H.evaluate('__td.g().phase'), 'guest phase', G.evaluate('__td.g().phase'), 'guest overlay', G.evaluate("document.getElementById('cards').classList.contains('show')"))
    # 친구 아이템·스킬 초기화 (방장이 넣어 줌)
    H.evaluate("(() => { const p = __td.g().pl[1]; p.inv.push({k:'free'}); p.rs = 1; p.sk.freeze.cd = 40; })()")
    G.wait_for_timeout(800)
    print('guest inv', G.inner_text('#inv'), '| rsb', G.inner_text('#rsb'))
    G.tap('#rsb'); G.wait_for_timeout(150); G.tap('.sk[data-k="freeze"]'); G.wait_for_timeout(900)
    print('guest freeze cd (host)', round(H.evaluate('__td.g().pl[1].sk.freeze.cd'), 1), 'rs', H.evaluate('__td.g().pl[1].rs'))
    # 친구가 방장 탑에 무료 강화 → 안 됨, 자기 탑 → 됨
    G.tap('#inv button'); G.wait_for_timeout(200)
    def tap_tower(P, cond):
        t = P.evaluate(f"(() => {{ const g = __td.g(); const t = g.towers.find(t => {cond} && t.r > 6 && t.r < 18 && t.c > 4 && t.c < 18); return t && [t.id, t.c, t.r]; }})()")
        ts, ox, oy, hh, cx, cy = P.evaluate(f"__td.cam({t[1]} - 6, {t[2]} - 9), __td.geo()")
        P.touchscreen.tap(ox + (t[1] + .5 - cx) * ts, oy + (t[2] + .5 - cy) * ts); P.wait_for_timeout(200)
        return t
    th = tap_tower(G, "t.owner === 0 && t.lv < 3 && t.state === 'ready'")
    print('guest tapped host tower → banner', G.inner_text('#banner b'), '| still item mode', G.evaluate('!!__td.item()'))
    tg = tap_tower(G, "t.owner === 1 && t.lv < 3 && t.state === 'ready'")
    G.wait_for_timeout(1000)
    print('guest own tower after free (host view)', H.evaluate(f"(() => {{ const t = __td.g().towers.find(t => t.id === {tg[0]}); return [t.state, t.pend && t.pend.lv]; }})()"), '| inv', H.evaluate("JSON.stringify(__td.g().pl[1].inv)"))
    G.screenshot(path=f'{out}/c2_guest_after.png'); H.screenshot(path=f'{out}/c2_host_after.png')
    if len(sys.argv) > 2 and sys.argv[2] == 'more':
        exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mpcards_more.py')).read())
    b.close()
print('ERRORS:', errors if errors else 'none')
