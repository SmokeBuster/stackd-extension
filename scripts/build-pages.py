# Turns PRIVACY.md into the web page the server shows. Run after editing the policy.
import html, json, re, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
inline = lambda t: re.sub(r'\[([^\]]+)\]\((https?://[^)]+)\)', r'<a href="\2">\1</a>', re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', html.escape(t, quote=False)))
out, lines = [], (root / 'PRIVACY.md').read_text().split('\n')
i = 0
while i < len(lines):
    line = lines[i]
    if line.startswith('|'):
        rows = []
        while i < len(lines) and lines[i].startswith('|'):
            cells = [c.strip() for c in lines[i].strip('|').split('|')]
            if not all(set(c) <= set('-: ') for c in cells):
                rows.append('<tr>' + ''.join(f'<td>{inline(c)}</td>' for c in cells) + '</tr>')
            i += 1
        out.append('<table border="1" cellpadding="6" style="border-collapse:collapse">' + ''.join(rows) + '</table>')
        continue
    heading = re.match(r'(#{1,3}) (.*)', line)
    if heading: out.append(f'<h{len(heading[1])}>{inline(heading[2])}</h{len(heading[1])}>')
    elif re.match(r'(-|\d+\.) ', line): out.append('<p style="margin:4px 0 4px 16px">• ' + inline(re.sub(r'^(-|\d+\.) ', '', line)) + '</p>')
    elif line.strip() and line.strip() != '---': out.append(f'<p>{inline(line)}</p>')
    i += 1
(root / 'server/src/privacy.json').write_text(json.dumps(''.join(out)))
