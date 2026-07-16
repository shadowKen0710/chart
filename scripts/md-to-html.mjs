import fs from 'node:fs';
import path from 'node:path';

const [inputPath, outputPath] = process.argv.slice(2);

if (!inputPath || !outputPath) {
  console.error('Usage: node scripts/md-to-html.mjs <input.md> <output.html>');
  process.exit(1);
}

const escapeHtml = (value) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const inline = (value) => {
  let result = escapeHtml(value);
  result = result.replace(/`([^`]+)`/g, '<code>$1</code>');
  result = result.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  result = result.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  result = result.replace(/ {2}$/g, '<br>');
  return result;
};

const slug = (value) =>
  value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

const renderTable = (rows) => {
  const cells = rows.map((row) =>
    row
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((cell) => cell.trim())
  );
  const [head, , ...body] = cells;
  return [
    '<table>',
    '<thead><tr>',
    ...head.map((cell) => `<th>${inline(cell)}</th>`),
    '</tr></thead>',
    '<tbody>',
    ...body.map((row) => `<tr>${row.map((cell) => `<td>${inline(cell)}</td>`).join('')}</tr>`),
    '</tbody>',
    '</table>',
  ].join('');
};

const renderMarkdown = (markdown) => {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let listOpen = false;
  let codeOpen = false;
  let codeLines = [];
  let tableRows = [];

  const closeList = () => {
    if (listOpen) {
      html.push('</ul>');
      listOpen = false;
    }
  };

  const closeTable = () => {
    if (tableRows.length) {
      html.push(renderTable(tableRows));
      tableRows = [];
    }
  };

  const closeCode = () => {
    if (codeOpen) {
      html.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      codeLines = [];
      codeOpen = false;
    }
  };

  for (const line of lines) {
    if (line.startsWith('```')) {
      closeTable();
      closeList();
      if (codeOpen) {
        closeCode();
      } else {
        codeOpen = true;
      }
      continue;
    }

    if (codeOpen) {
      codeLines.push(line);
      continue;
    }

    if (/^\|.+\|$/.test(line)) {
      closeList();
      tableRows.push(line);
      continue;
    }

    closeTable();

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1].length;
      const text = heading[2].trim();
      html.push(`<h${level} id="${slug(text)}">${inline(text)}</h${level}>`);
      continue;
    }

    const bullet = /^-\s+(.+)$/.exec(line);
    if (bullet) {
      if (!listOpen) {
        html.push('<ul>');
        listOpen = true;
      }
      html.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }

    const ordered = /^\d+\.\s+(.+)$/.exec(line);
    if (ordered) {
      if (!listOpen) {
        html.push('<ul>');
        listOpen = true;
      }
      html.push(`<li>${inline(ordered[1])}</li>`);
      continue;
    }

    if (!line.trim()) {
      closeList();
      html.push('');
      continue;
    }

    closeList();
    html.push(`<p>${inline(line)}</p>`);
  }

  closeCode();
  closeTable();
  closeList();

  return html.join('\n');
};

const markdown = fs.readFileSync(inputPath, 'utf8');
const title = markdown.match(/^#\s+(.+)$/m)?.[1] ?? path.basename(inputPath);
const body = renderMarkdown(markdown);

const document = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(title)}</title>
  <style>
    @page {
      margin: 18mm 16mm;
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      color: #111827;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", Arial, sans-serif;
      font-size: 13px;
      line-height: 1.72;
    }

    h1,
    h2,
    h3,
    h4 {
      color: #0f172a;
      line-height: 1.35;
      page-break-after: avoid;
    }

    h1 {
      margin: 0 0 18px;
      padding-bottom: 12px;
      border-bottom: 2px solid #111827;
      font-size: 27px;
    }

    h2 {
      margin: 28px 0 10px;
      padding-bottom: 6px;
      border-bottom: 1px solid #d1d5db;
      font-size: 20px;
    }

    h3 {
      margin: 22px 0 8px;
      font-size: 16px;
    }

    h4 {
      margin: 18px 0 6px;
      font-size: 14px;
    }

    p {
      margin: 7px 0;
    }

    ul {
      margin: 7px 0 12px 20px;
      padding: 0;
    }

    li {
      margin: 4px 0;
    }

    code {
      padding: 1px 5px;
      border-radius: 4px;
      background: #f3f4f6;
      color: #991b1b;
      font-family: "SFMono-Regular", Consolas, monospace;
      font-size: 12px;
    }

    pre {
      margin: 10px 0 14px;
      padding: 12px;
      overflow-wrap: anywhere;
      white-space: pre-wrap;
      border: 1px solid #d1d5db;
      border-radius: 6px;
      background: #f8fafc;
    }

    pre code {
      padding: 0;
      background: transparent;
      color: #111827;
    }

    table {
      width: 100%;
      margin: 10px 0 16px;
      border-collapse: collapse;
      page-break-inside: avoid;
    }

    th,
    td {
      padding: 7px 8px;
      border: 1px solid #d1d5db;
      vertical-align: top;
      text-align: left;
    }

    th {
      background: #f3f4f6;
      color: #111827;
      font-weight: 700;
    }
  </style>
</head>
<body>
${body}
</body>
</html>
`;

fs.writeFileSync(outputPath, document);
