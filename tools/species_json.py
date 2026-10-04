#!/usr/bin/env python3
"""Read and write data/species.json in its hand-edited layout.

The file is meant to be edited by hand, so it keeps a compact, readable shape: small
settings objects on one line, the "conditions" and "forage" tips one per line, and
each seasonal phase on one line. Scripts that change the file (and tools/export_tables.py,
which reads it) use these helpers so a rewrite doesn't reformat everything.

  python tools/species_json.py          rewrite species.json in the standard layout
  python tools/species_json.py --check  exit 1 if the file isn't in the standard layout
"""
import json
import sys

PATH = 'data/species.json'
MULTILINE = ('conditions', 'forage')   # objects written one entry per line


def inline(value):
    """One-line JSON with a space inside braces: { "a": 1, "b": 2 }."""
    if isinstance(value, dict):
        if not value:
            return '{}'
        return '{ ' + ', '.join(f'{json.dumps(k, ensure_ascii=False)}: {inline(v)}' for k, v in value.items()) + ' }'
    if isinstance(value, list):
        return '[' + ', '.join(inline(v) for v in value) + ']'
    return json.dumps(value, ensure_ascii=False)


def block(obj, indent):
    """The lines for one profile (or the defaults): one setting per line."""
    pad = ' ' * indent
    lines = []
    items = list(obj.items())
    for i, (key, value) in enumerate(items):
        comma = ',' if i < len(items) - 1 else ''
        name = json.dumps(key, ensure_ascii=False)
        if key == 'phases':
            if not value:
                lines.append(f'{pad}{name}: []{comma}')
                continue
            lines.append(f'{pad}{name}: [')
            for j, phase in enumerate(value):
                lines.append(f'{pad}  {inline(phase)}{"," if j < len(value) - 1 else ""}')
            lines.append(f'{pad}]{comma}')
        elif key in MULTILINE and isinstance(value, dict):
            lines.append(f'{pad}{name}: {{')
            entries = list(value.items())
            for j, (k, v) in enumerate(entries):
                lines.append(f'{pad}  {json.dumps(k, ensure_ascii=False)}: {inline(v)}{"," if j < len(entries) - 1 else ""}')
            lines.append(f'{pad}}}{comma}')
        else:
            lines.append(f'{pad}{name}: {inline(value)}{comma}')
    return lines


def dump(data):
    """The whole file as text."""
    out = ['{']
    keys = list(data.keys())
    for i, key in enumerate(keys):
        comma = ',' if i < len(keys) - 1 else ''
        value = data[key]
        if key == 'defaults':
            out.append('  "defaults": {')
            out += block(value, 4)
            out.append(f'  }}{comma}')
        elif key == 'species':
            out.append('  "species": [')
            for j, profile in enumerate(value):
                out.append('    {')
                out += block(profile, 6)
                out.append('    }' + (',' if j < len(value) - 1 else ''))
            out.append(f'  ]{comma}')
        else:
            out.append(f'  {json.dumps(key)}: {inline(value)}{comma}')
    out.append('}')
    return '\n'.join(out) + '\n'


def load(path=PATH):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def save(data, path=PATH):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(dump(data))


def set_phase_value(phase, key, value, after='activity'):
    """Set a phase field, keeping it next to `after` so the line stays readable."""
    if key in phase:
        phase[key] = value
        return
    items = list(phase.items())
    keys = [k for k, _ in items]
    pos = keys.index(after) + 1 if after in keys else len(items)
    items.insert(pos, (key, value))
    phase.clear()
    phase.update(items)


if __name__ == '__main__':
    text = open(PATH, encoding='utf-8').read()
    formatted = dump(json.loads(text))
    if '--check' in sys.argv:
        sys.exit(0 if formatted == text else 1)
    save(json.loads(text))
    print('species.json rewritten in the standard layout')
