#!/usr/bin/env python3
# build.py — template.html 에 logic.js, net.js, ui.js 를 넣어 dist/index.html 하나로 묶기
# DB 주소를 바꿔서 시험할 때: DB=http://127.0.0.1:9100 python3 build.py
import os
here = os.path.dirname(os.path.abspath(__file__))
def rd(n): return open(os.path.join(here, n), encoding='utf-8').read()
net = rd('net.js') if os.path.exists(os.path.join(here, 'net.js')) else ''
if os.environ.get('DB'): net = net.replace('https://assd-35054-default-rtdb.asia-southeast1.firebasedatabase.app', os.environ['DB'])
html = rd('template.html').replace('/*LOGIC*/', rd('logic.js')).replace('/*NET*/', net).replace('/*UI*/', rd('ui.js'))
os.makedirs(os.path.join(here, 'dist'), exist_ok=True)
open(os.path.join(here, 'dist', 'index.html'), 'w', encoding='utf-8').write(html)
print('dist/index.html', len(html), 'bytes')
