// 把 交接报告.md 转成单文件 HTML 阅读版（侧边目录 + 代码高亮样式）
// 用法：node tools/gen-html.cjs   （在 开源交接/ 目录下）
const fs = require('fs');
const path = require('path');

const SRC = process.argv[2] || path.join(__dirname, '交接报告.md');
const OUT = process.argv[3] || path.join(__dirname, '交接报告阅读版.html');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (s) => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');

const lines = fs.readFileSync(SRC, 'utf8').split(/\r?\n/);
const out = [];
let i = 0, inCode = false, codeBuf = [], listType = null;

const closeList = () => { if (listType) { out.push(`</${listType}>`); listType = null; } };
const openList = (t) => { if (listType !== t) { closeList(); out.push(`<${t}>`); listType = t; } };

while (i < lines.length) {
  const ln = lines[i];

  // 代码块
  if (ln.trim().startsWith('```')) {
    if (inCode) { out.push('<pre><code>' + esc(codeBuf.join('\n')) + '</code></pre>'); codeBuf = []; inCode = false; }
    else { closeList(); inCode = true; }
    i++; continue;
  }
  if (inCode) { codeBuf.push(ln); i++; continue; }

  // 空行
  if (!ln.trim()) { closeList(); i++; continue; }

  // 分隔线
  if (/^---+\s*$/.test(ln)) { closeList(); out.push('<hr>'); i++; continue; }

  // 标题
  let m = ln.match(/^(#{1,6})\s+(.*)$/);
  if (m) {
    closeList();
    const lv = m[1].length;
    const txt = inline(m[2]);
    const id = 'sec-' + out.filter(x => /^<h[2-3]/.test(x)).length;
    out.push(`<h${lv} id="${id}">${txt}</h${lv}>`);
    i++; continue;
  }

  // 表格
  if (/^\|/.test(ln) && i + 1 < lines.length && /^\|[\s\-:|]+\|$/.test(lines[i + 1].trim())) {
    closeList();
    const head = ln.split('|').slice(1, -1).map(x => inline(x.trim()));
    i += 2;
    const rows = [];
    while (i < lines.length && /^\|/.test(lines[i])) {
      rows.push(lines[i].split('|').slice(1, -1).map(x => inline(x.trim())));
      i++;
    }
    out.push('<table><thead><tr>' + head.map(h => `<th>${h}</th>`).join('') + '</tr></thead><tbody>'
      + rows.map(r => '<tr>' + r.map(c => `<td>${c}</td>`).join('') + '</tr>').join('') + '</tbody></table>');
    continue;
  }

  // 引用
  if (/^>\s?/.test(ln)) {
    closeList();
    const buf = [];
    while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lnReplace(lines[i])); i++; }
    out.push('<blockquote>' + buf.join('<br>') + '</blockquote>');
    continue;
  }

  // 列表
  m = ln.match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
  if (m) {
    const t = /^\d/.test(m[2]) ? 'ol' : 'ul';
    openList(t);
    out.push(`<li>${inline(m[3])}</li>`);
    i++; continue;
  }

  // 普通段落（合并连续行）
  closeList();
  const buf = [ln];
  i++;
  while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\||>|```|---+\s*$|\s*([-*]|\d+\.)\s)/.test(lines[i])) {
    buf.push(lines[i]); i++;
  }
  out.push('<p>' + buf.map(inline).join('<br>') + '</p>');
}
closeList();

function lnReplace(s) { return inline(s.replace(/^>\s?/, '')); }

// 从 h2 生成目录
const toc = [];
out.forEach(x => {
  const m = x.match(/^<h2 id="([^"]+)">(.*?)<\/h2>$/);
  if (m) toc.push({ id: m[1], text: m[2].replace(/<[^>]+>/g, '') });
});

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>智能魔方计时与回看工具 · 开源交接报告</title>
<style>
:root{
  --bg:#f6f7f9; --panel:#fff; --ink:#1f2328; --sub:#57606a; --line:#d8dee4;
  --accent:#0969da; --code-bg:#0d1117; --code-ink:#e6edf3; --quote:#fff8c5;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;line-height:1.75;font-size:15px}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
#layout{display:flex;max-width:1400px;margin:0 auto}
#toc{width:260px;flex:none;position:sticky;top:0;height:100vh;overflow:auto;padding:28px 18px;border-right:1px solid var(--line);background:var(--panel)}
#toc .t{font-weight:700;font-size:15px;margin-bottom:14px;color:var(--ink)}
#toc a{display:block;padding:5px 10px;border-radius:6px;color:var(--sub);font-size:13px;margin-bottom:2px}
#toc a:hover{background:#eef2f6;color:var(--accent);text-decoration:none}
main{flex:1;min-width:0;padding:36px 48px 80px;background:var(--panel)}
h1{font-size:30px;line-height:1.35;margin:0 0 22px;padding-bottom:18px;border-bottom:2px solid var(--line)}
h2{font-size:22px;margin:44px 0 16px;padding:8px 0 8px 14px;border-left:4px solid var(--accent);scroll-margin-top:20px}
h3{font-size:18px;margin:28px 0 12px;color:#24292f}
p{margin:12px 0}
code{font-family:"SFMono-Regular",Consolas,"Liberation Mono",monospace;background:#eff1f3;color:#0550ae;padding:2px 5px;border-radius:4px;font-size:13px}
pre{background:var(--code-bg);color:var(--code-ink);padding:18px 20px;border-radius:8px;overflow:auto;margin:16px 0}
pre code{background:none;color:inherit;padding:0;font-size:13px;line-height:1.65}
table{border-collapse:collapse;width:100%;margin:16px 0;font-size:14px;display:block;overflow:auto}
th,td{border:1px solid var(--line);padding:9px 12px;text-align:left;vertical-align:top}
th{background:#f0f3f6;font-weight:600;white-space:nowrap}
tr:nth-child(even) td{background:#fafbfc}
blockquote{margin:16px 0;padding:12px 18px;background:var(--quote);border-left:4px solid #d4a72c;border-radius:0 6px 6px 0;color:#5a4b1e}
ul,ol{padding-left:26px;margin:12px 0}
li{margin:6px 0}
hr{border:0;border-top:1px solid var(--line);margin:36px 0}
strong{font-weight:700}
@media(max-width:900px){
  #toc{display:none}
  main{padding:24px 20px 60px}
  h1{font-size:24px}
  h2{font-size:19px}
}
</style>
</head>
<body>
<div id="layout">
<nav id="toc"><div class="t">目录</div>${toc.map(x => `<a href="#${x.id}">${x.text}</a>`).join('')}</nav>
<main>${out.join('\n')}</main>
</div>
</body>
</html>`;

fs.writeFileSync(OUT, html, 'utf8');
console.log('生成：' + OUT);
console.log('目录条目：' + toc.length + ' 个，HTML 大小：' + (html.length / 1024).toFixed(1) + 'KB');
