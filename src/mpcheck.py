# mpcheck.py — 가짜 Firebase로 두 폰(방장·친구) 동시 점검
import os, sys, json
from playwright.sync_api import sync_playwright
url = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:9200/index.html'
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shots'); os.makedirs(out, exist_ok=True)
errors = []
def attach(p, name):
    p.on('console', lambda m: errors.append(f'{name}: {m.text}') if m.type == 'error' else None)
    p.on('pageerror', lambda e: errors.append(f'{name}: {e}'))

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def phone():
        c = b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=2, has_touch=True, is_mobile=True)
        return c, c.new_page()
    ch, H = phone(); attach(H, 'host'); H.goto(url); H.wait_for_timeout(500)
    cg, G = phone(); attach(G, 'guest'); G.goto(url); G.wait_for_timeout(500)
    # 방장: 둘이 하기 → 방 만들기
    H.tap('.db[data-d="mp"]'); H.wait_for_timeout(200); H.screenshot(path=f'{out}/mp0_menu.png')
    H.tap('#mpBody [data-m="host"]'); H.wait_for_selector('#mp .code', timeout=5000)
    code = H.inner_text('#mp .code'); print('room code', code)
    H.screenshot(path=f'{out}/mp1_host_code.png')
    # 친구: 방 들어가기 → 잘못된 번호 먼저
    G.tap('.db[data-d="mp"]'); G.tap('#mpBody [data-m="join"]')
    for d in '0000': G.tap(f'#mp .key[data-k="{d}"]')
    G.wait_for_timeout(600); print('wrong code msg:', G.inner_text('#mp .msg'))
    for d in code: G.tap(f'#mp .key[data-k="{d}"]')
    G.screenshot(path=f'{out}/mp2_guest_typing.png')
    G.wait_for_timeout(1500)
    print('host started:', H.evaluate('__td.g().mp'), '| guest me:', G.evaluate('__td.me()'), '| guest mp overlay:', G.evaluate("document.getElementById('mp').classList.contains('show')"))
    # 둘 다 탑 짓기: 방장은 화면 터치로, 친구도 화면 터치로
    def tap_tile(p, c, r):
        p.evaluate(f'__td.cam({c} - 4, {r} - 6)')
        ts, ox, oy, hh, cx, cy = p.evaluate('__td.geo()')
        box = p.evaluate("(() => { const c = document.getElementById('cv').getBoundingClientRect(); return [c.left, c.top]; })()")
        x, y = box[0] + ox + (c + .5 - cx) * ts, box[1] + oy + (r + .5 - cy) * ts
        p.touchscreen.tap(x, y); p.wait_for_timeout(120); p.touchscreen.tap(x, y)
    H.tap('.cb[data-i="0"]'); tap_tile(H, 2, 4)
    G.tap('.cb[data-i="1"]'); tap_tile(G, 9, 4)
    G.wait_for_timeout(1500)
    tw = lambda p: p.evaluate('__td.g().towers.map(t => [t.id, t.type, t.c, t.r, t.owner, t.state]).sort()')
    print('host towers ', tw(H)); print('guest towers', tw(G))
    print('gold host view', H.evaluate('__td.g().pl.map(p => p.gold)'), '| guest view', G.evaluate('__td.g().pl.map(p => p.gold)'))
    G.wait_for_timeout(4500)  # 완성 + 3초 카운트 → 1웨이브
    H.screenshot(path=f'{out}/mp3_host.png'); G.screenshot(path=f'{out}/mp3_guest.png')
    eh = H.evaluate('__td.g().enemies.map(e => [e.id, +e.dist.toFixed(2)])'); eg = G.evaluate('__td.g().enemies.map(e => [e.id, +e.dist.toFixed(2)])')
    print('phase', H.evaluate('__td.g().phase'), G.evaluate('__td.g().phase'), '| enemies host', len(eh), 'guest', len(eg))
    dh = dict(map(tuple, eh)); diffs = [abs(dh[i] - d) for i, d in eg if i in dh]
    print('enemy position gap (tiles) max', round(max(diffs), 2) if diffs else None, 'avg', round(sum(diffs) / len(diffs), 2) if diffs else None)
    # 친구가 자기 탑 강화, 방장 탑은 못 건드림
    G.evaluate("__td.g().pl[1].gold")
    gid = G.evaluate("__td.g().towers.find(t => t.owner === 1).id"); hid = G.evaluate("__td.g().towers.find(t => t.owner === 0).id")
    G.evaluate(f"__td.select(__td.g().towers.find(t => t.id === {hid}))"); G.wait_for_timeout(300)
    G.tap('#pop [data-a="up"]'); G.wait_for_timeout(200)
    print('guest pop on host tower:', G.inner_text('#pop .pd'), '| main:', G.inner_text('#pop .pm'))
    G.screenshot(path=f'{out}/mp4_guest_friend_tower.png')
    H.evaluate('__td.g().pl[1].gold = 500')
    G.wait_for_timeout(500)
    G.evaluate(f"__td.select(__td.g().towers.find(t => t.id === {gid}))"); G.wait_for_timeout(300)
    G.tap('#pop [data-a="up"]'); G.wait_for_timeout(800)
    print('guest tower after up (host view):', H.evaluate(f"(() => {{ const t = __td.g().towers.find(t => t.id === {gid}); return [t.state, t.pend && t.pend.lv, Math.round(__td.g().pl[1].gold), Math.round(__td.g().pl[0].gold)]; }})()"))
    G.tap('#pop [data-a="g_atk"]'); G.wait_for_timeout(800)
    print('glob after guest buy: host p0', H.evaluate('__td.g().pl[0].glob.atk'), 'p1', H.evaluate('__td.g().pl[1].glob.atk'), '| guest sees own', G.evaluate('__td.g().pl[1].glob.atk'))
    G.screenshot(path=f'{out}/mp5_guest_own_popup.png')
    G.evaluate('__td.select(null)')
    # 친구 스킬
    H.evaluate('__td.g().pl[1].sk.freeze.cd = 0')
    G.wait_for_timeout(400)
    G.tap('.sk[data-k="freeze"]'); G.wait_for_timeout(700)
    print('freeze cd: p0', round(H.evaluate('__td.g().pl[0].sk.freeze.cd')), 'p1', round(H.evaluate('__td.g().pl[1].sk.freeze.cd')))
    # 일시정지는 같이
    G.tap('#bPause'); G.wait_for_timeout(700)
    print('pause from guest → host paused:', H.evaluate("document.getElementById('bPause').textContent"))
    H.tap('#bPause'); G.wait_for_timeout(700)
    print('resume from host → guest paused?', G.evaluate("document.getElementById('bPause').textContent"))
    # 처치 골드는 잡은 탑 주인에게
    H.evaluate('__td.g().pl[0].gold = 9999; __td.g().pl[1].gold = 9999')
    for i, (c, r) in enumerate([(4, 2), (5, 2), (6, 2), (7, 2)]):
        H.evaluate(f"__td.cmd({{a:'build', k:'magic', c:{c}, r:{r}}})")
    G.wait_for_timeout(500)
    for c, r in [(15, 2), (16, 2), (17, 2), (18, 2)]:
        G.evaluate(f"__td.cmd({{a:'build', k:'lightning', c:{c}, r:{r}}})")
    G.wait_for_timeout(1500)
    print('towers by owner (host view):', H.evaluate('[0,1].map(o => __td.g().towers.filter(t => t.owner === o).length)'), '| guest view', G.evaluate('[0,1].map(o => __td.g().towers.filter(t => t.owner === o).length)'))
    H.wait_for_timeout(9000)
    print('kills p0/p1:', H.evaluate('__td.g().pl.map(p => p.kills)'), '| guest sees', G.evaluate('__td.g().pl.map(p => p.kills)'), '| wave', H.evaluate('__td.g().wave'), G.evaluate('__td.g().wave'))
    H.screenshot(path=f'{out}/mp6_host_battle.png'); G.screenshot(path=f'{out}/mp6_guest_battle.png')
    # 친구 화면이 끊기면 방장은 자동 일시정지
    cg.set_offline(True); H.wait_for_timeout(8500)
    print('guest offline → host paused:', H.evaluate("document.getElementById('bPause').textContent"), '| chip', H.inner_text('#bRoom'))
    H.screenshot(path=f'{out}/mp7_host_wait.png')
    G.wait_for_timeout(500); print('guest wait msg shown (offline):', G.evaluate('__td.g() && 1'))
    G.screenshot(path=f'{out}/mp7_guest_offline.png')
    cg.set_offline(False); H.wait_for_timeout(9000)
    print('guest back → host paused:', H.evaluate("document.getElementById('bPause').textContent"), '| chip', H.inner_text('#bRoom'), '| guest chip', G.inner_text('#bRoom'))
    # 패배 → 둘 다 끝 화면, 방장이 다시 하기 → 친구도 새 판
    H.evaluate('__td.g().lives = 1'); H.evaluate('(() => { const g = __td.g(); for (const t of g.towers.slice()) g.sell(t); })()')
    H.evaluate('(() => { const g = __td.g(); if (g.phase !== "wave") g.callNext(); })()'); H.wait_for_timeout(3000); H.evaluate('__td.g().enemies.forEach(e => e.dist = __td.g().map.PATH.len - .5)')
    H.wait_for_timeout(20000)
    print('over host', H.evaluate("document.getElementById('over').classList.contains('show')"), H.inner_text('#oText').replace('\n', ' / '))
    print('over guest', G.evaluate("document.getElementById('over').classList.contains('show')"), G.inner_text('#oText').replace('\n', ' / '), '| guest btn', G.inner_text('#oBtn'))
    G.screenshot(path=f'{out}/mp8_guest_over.png')
    H.tap('#oBtn'); G.wait_for_timeout(1500)
    print('after restart: guest over shown', G.evaluate("document.getElementById('over').classList.contains('show')"), '| guest wave', G.evaluate('__td.g().wave'), '| towers', G.evaluate('__td.g().towers.length'))
    # 친구가 나가기
    G.tap('#bRoom'); G.tap('#lGo'); H.wait_for_timeout(1500)
    print('guest left → guest net', G.evaluate('!!__td.net()'), '| start shown', G.evaluate("document.getElementById('start').classList.contains('show')"))
    H.wait_for_timeout(8000)
    print('host after guest bye: paused', H.evaluate("document.getElementById('bPause').textContent"))
    # 방장이 나가면 친구 화면도 방 닫힘 (다시 들어와서 확인)
    G.tap('.db[data-d="mp"]'); G.tap('#mpBody [data-m="join"]')
    for d in code: G.tap(f'#mp .key[data-k="{d}"]')
    G.wait_for_timeout(1500); print('rejoin ok:', G.evaluate('!!__td.net() && __td.g().mp'), '| host banner', H.inner_text('#banner b'))
    H.tap('#bRoom'); H.tap('#lGo'); G.wait_for_timeout(1500)
    print('host left → guest net', G.evaluate('!!__td.net()'), '| guest start shown', G.evaluate("document.getElementById('start').classList.contains('show')"))
    # 혼자 하기는 그대로
    H.tap('.db[data-d="normal"]'); H.wait_for_timeout(300)
    print('solo after mp: mp', H.evaluate('__td.g().mp'), 'gold', H.evaluate('__td.g().gold'), 'chip hidden', H.evaluate("document.getElementById('bRoom').style.display"))
    b.close()
print('ERRORS:', errors if errors else 'none')
