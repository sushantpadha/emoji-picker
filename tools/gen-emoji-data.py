#!/usr/bin/env python3
"""Build data/emoji.json from Unicode emoji-test.txt and CLDR annotations.

Usage: gen-emoji-data.py EMOJI_TEST CLDR_ANNOTATIONS_XML CLDR_DERIVED_XML OUT_JSON

emoji-test.txt ships in Ubuntu's unicode-data package
(/usr/share/unicode/emoji/emoji-test.txt). The CLDR files are
common/annotations/en.xml and common/annotationsDerived/en.xml from
github.com/unicode-org/cldr.
"""
import json
import re
import sys
import xml.etree.ElementTree as ET

TONES = ['light skin tone', 'medium-light skin tone', 'medium skin tone',
         'medium-dark skin tone', 'dark skin tone']
SKIP_GROUPS = {'Component'}
LINE = re.compile(r'^([0-9A-F ]+?)\s*;\s*fully-qualified\s*#\s*\S+\s+E[\d.]+\s+(.+)$')


def load_annotations(*paths):
    out = {}
    for path in paths:
        for a in ET.parse(path).getroot().iter('annotation'):
            if a.get('type') == 'tts' or not a.text:
                continue
            kws = [k.strip() for k in a.text.split('|') if k.strip()]
            out.setdefault(a.get('cp'), kws)
    return out


def main(test_path, ann_path, derived_path, out_path):
    ann = load_annotations(ann_path, derived_path)
    groups, group, by_name = [], None, {}
    tone_variants = {}  # base name -> {tone index: char}
    for raw in open(test_path, encoding='utf-8'):
        raw = raw.rstrip('\n')
        if raw.startswith('# group:'):
            name = raw.split(':', 1)[1].strip()
            group = None if name in SKIP_GROUPS else {'name': name, 'emoji': []}
            if group:
                groups.append(group)
            continue
        m = LINE.match(raw)
        if not m or group is None:
            continue
        char = ''.join(chr(int(cp, 16)) for cp in m.group(1).split())
        name = m.group(2).strip()
        base, _, suffix = name.partition(': ')
        if suffix in TONES:
            tone_variants.setdefault(base, {})[TONES.index(suffix)] = char
            continue
        if any(t in suffix for t in TONES):
            continue  # mixed-tone sequences: reached via the base emoji only
        kws = ann.get(char) or ann.get(char.replace('\ufe0f', '')) or []
        kws = [k for k in kws if k.lower() != name.lower()]
        entry = [char, name, ' | '.join(kws)]
        group['emoji'].append(entry)
        by_name[name] = entry
    for base, variants in tone_variants.items():
        entry = by_name.get(base)
        if entry is not None and len(variants) == 5:
            entry.append([variants[i] for i in range(5)])
    data = {'version': '15.1', 'groups': groups}
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    n = sum(len(g['emoji']) for g in groups)
    toned = sum(1 for g in groups for e in g['emoji'] if len(e) > 3)
    print(f'{n} emoji in {len(groups)} groups, {toned} with skin tones -> {out_path}')


if __name__ == '__main__':
    if len(sys.argv) != 5:
        sys.exit(__doc__)
    main(*sys.argv[1:])
