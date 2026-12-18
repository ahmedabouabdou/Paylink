"""Combines the report and its appendices into one page, to print as the PDF.

    python scripts/build-report.py

Open paylink-report.html in a browser and print it to PDF. Needs no packages.
"""
import html
import re

DOCUMENTS = [
    'final-report', 'patterns', 'architecture-quality',
    'adr/0001-modular-monolith-with-a-worker', 'adr/0002-events-through-an-outbox', 'adr/0003-data-ownership',
    'tdd-evidence', 'change-request-electroco-v2', 'deployment-comparison',
]
BASE = 'https://github.com/usef131/Paylink/blob/main/docs/'


def inline(text):
    result = ''
    for part in re.split(r'(`[^`]+`)', text):
        if len(part) > 1 and part.startswith('`'):
            result += '<code>' + html.escape(part[1:-1]) + '</code>'
            continue
        part = re.sub(r'&lt;(https?://[^&]+)&gt;', r'<a href="\1">\1</a>', html.escape(part, quote=False))
        part = re.sub(
            r'\[([^\]]+)\]\(([^)]+)\)',
            lambda m: f'<a href="{m[2] if m[2].startswith("http") else BASE + m[2]}">{m[1]}</a>', part)
        result += part
    return re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', result)


def convert(lines):
    """Handles the Markdown that our documents use, not all of Markdown."""
    out, i = [], 0
    item = re.compile(r'(- |\d+\. )')
    while i < len(lines):
        line = lines[i]
        if line.startswith('```'):
            end = next(j for j in range(i + 1, len(lines)) if lines[j].startswith('```'))
            out.append('<pre>' + html.escape('\n'.join(lines[i + 1:end])) + '</pre>')
            i = end + 1
        elif heading := re.match(r'(#+) (.*)', line):
            out.append(f'<h{len(heading[1])}>{inline(heading[2])}</h{len(heading[1])}>')
            i += 1
        elif line.startswith('|'):
            rows = []
            while i < len(lines) and lines[i].startswith('|'):
                rows.append([cell.strip() for cell in lines[i].strip().strip('|').split('|')])
                i += 1
            row = lambda cells, tag: '<tr>' + ''.join(f'<{tag}>{inline(c)}</{tag}>' for c in cells) + '</tr>'
            out.append('<table>' + row(rows[0], 'th') + ''.join(row(r, 'td') for r in rows[2:]) + '</table>')
        elif item.match(line):
            tag, items = ('ol' if line[0].isdigit() else 'ul'), []
            while i < len(lines) and lines[i].strip() and (item.match(lines[i]) or lines[i].startswith(' ')):
                if item.match(lines[i]):
                    items.append(item.sub('', lines[i], count=1))
                else:
                    items[-1] += ' ' + lines[i].strip()
                i += 1
            out.append(f'<{tag}>' + ''.join(f'<li>{inline(x)}</li>' for x in items) + f'</{tag}>')
        elif not line.strip() or line == '---':
            i += 1
        else:
            tag, words = ('blockquote' if line.startswith('>') else 'p'), []
            while i < len(lines) and lines[i].strip() and not re.match(r'(\||```|#|- |\d+\. )', lines[i]):
                words.append(lines[i].lstrip('> '))
                i += 1
            out.append(f'<{tag}>{inline(" ".join(words))}</{tag}>')
    return '\n'.join(out)


CSS = """
@page { size: A4; margin: 15mm }
body { font: 9.5pt/1.36 "Segoe UI", Arial, sans-serif; color: #1b2430 }
h1 { font-size: 17pt; margin: 22px 0 8px } h2 { font-size: 12.5pt; margin: 14px 0 5px } h3 { font-size: 10.5pt; margin: 10px 0 3px }
h1, h2, h3 { break-after: avoid }
p, ul, ol { margin: 5px 0 }
table { border-collapse: collapse; width: 100%; margin: 7px 0 } tr, pre { break-inside: avoid }
th, td { border: 1px solid #cbd3dc; padding: 3px 6px; text-align: left; vertical-align: top } th { background: #eef2f6 }
code { font: 8.6pt Consolas, monospace }
pre { font: 8pt/1.28 Consolas, monospace; background: #f6f8fa; padding: 7px; white-space: pre-wrap }
blockquote { border-left: 4px solid #d08700; background: #fff8e8; margin: 7px 0; padding: 5px 10px }
a { color: #0b5cad; text-decoration: none }
"""

sections = []
for number, name in enumerate(DOCUMENTS):
    with open(f'docs/{name}.md', encoding='utf-8') as source:
        text = source.read()
    if number:
        text = text.replace('# ', f'# Appendix {chr(64 + number)}. ', 1)
    sections.append(convert(text.split('\n')))

with open('paylink-report.html', 'w', encoding='utf-8') as page:
    page.write(f'<!doctype html><meta charset="utf-8"><title>PayLink final report</title><style>{CSS}</style>')
    page.write('\n'.join(sections))
print('Wrote paylink-report.html')
