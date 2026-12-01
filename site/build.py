#!/usr/bin/env python3
"""Monta as páginas do site: src/_head.html + src/<página>.html + src/_foot.html → <página>.html
Rode depois de mexer em qualquer arquivo de src/:  python3 site/build.py"""
import os, re
here = os.path.dirname(os.path.abspath(__file__))
src = os.path.join(here, 'src')
head = open(os.path.join(src, '_head.html'), encoding='utf-8').read()
foot = open(os.path.join(src, '_foot.html'), encoding='utf-8').read()
for name in sorted(os.listdir(src)):
    if name.startswith('_') or not name.endswith('.html'):
        continue
    raw = open(os.path.join(src, name), encoding='utf-8').read()
    m = re.match(r'---\n(.*?)\n---\n', raw, re.S)
    meta = dict(line.split(': ', 1) for line in m.group(1).splitlines()) if m else {}
    body = raw[m.end():] if m else raw
    page = head.replace('{{title}}', meta.get('title', 'BattleCord')).replace('{{description}}', meta.get('description', ''))
    for key in ('download', 'diretrizes'):
        page = page.replace('{{nav_%s}}' % key, ' aria-current="page"' if meta.get('nav') == key else '')
    open(os.path.join(here, name), 'w', encoding='utf-8').write(page + body + foot)
    print('ok', name)
