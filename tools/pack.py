# -*- coding: utf-8 -*-
"""把 ROOM CQB 工程打成发布包 Room CQB压缩包/Room CQB v0.8.zip。
用法：python tools/pack.py
结构：无顶层目录，条目直接是 index.html / css/ / js/ / vendor/ ...（与 v0 一致）。
"""
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'Room CQB压缩包', 'Room CQB v0.8.zip')
# node-portable/ 是 135MB 的便携 Node + cloudflared，联机才需要；
# 打进包里会让产物从 ~5MB 膨胀到 170MB（v0.6 踩过这个坑），默认排除。
SKIP_DIRS = {'Room CQB压缩包', '_tmp', '.git', '.workbuddy', 'node_modules', '__pycache__', 'node-portable'}
SKIP_EXT = {'.pyc', '.zip', '.log'}

entries = []
for dirpath, dirnames, filenames in os.walk(ROOT):
    rel_dir = os.path.relpath(dirpath, ROOT)
    parts = [] if rel_dir == '.' else rel_dir.split(os.sep)
    dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
    if parts and parts[0] in SKIP_DIRS:
        continue
    for d in dirnames:
        rel_d = d if rel_dir == '.' else os.path.join(rel_dir, d)
        entries.append((rel_d.replace('\\', '/') + '/', None))
    for f in filenames:
        if os.path.splitext(f)[1].lower() in SKIP_EXT:
            continue
        rel = os.path.join(rel_dir, f) if rel_dir != '.' else f
        entries.append((rel.replace('\\', '/'), os.path.join(dirpath, f)))

entries.sort(key=lambda e: e[0])
os.makedirs(os.path.dirname(OUT), exist_ok=True)
with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for rel, src in entries:
        if src is None:
            z.writestr(rel, b'')
        else:
            z.write(src, rel)

with zipfile.ZipFile(OUT) as z:
    names = z.namelist()
    bad = z.testzip()
    print('输出:', OUT)
    print('条目:', len(names), '压缩后:', os.path.getsize(OUT), 'bytes', '损坏:', bad)
    for n in names:
        print('  ', n)
    assert 'js/02b-settings.js' in names, '设置模块未打包'
    assert 'js/06a-heroes.js' in names, '英雄表未打包'
    assert 'js/02d-encyclopedia.js' in names, '武器图鉴未打包'
    assert 'js/02e-minimap.js' in names, '小地图未打包'
    assert 'js/02f-audioviz.js' in names, '声纹条未打包'
    assert 'js/03c-dock.js' in names, '装卸货场地图未打包'
    assert 'js/03d-nuketown.js' in names, '小镇庭院地图未打包'
    assert 'js/09-net.js' in names, '联机模块未打包'
    assert 'js/09b-net3v3.js' in names, '3v3 联机模块未打包'
    assert 'js/07b-tdm.js' in names, '团队战模式未打包'
    assert 'js/07c-loadout.js' in names, '3v3 装备选择未打包'
    assert 'js/04b-viewmodel.js' in names, '第一人称枪模未打包'
    assert 'server/cqb-server.js' in names, '联机服务端未打包'
    assert 'index.html' in names and 'vendor/rapier.mjs' in names
    assert z.read('index.html') == open(os.path.join(ROOT, 'index.html'), 'rb').read(), 'index.html 不一致'
print('OK')
