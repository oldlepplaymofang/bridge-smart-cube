/* serve.cjs — 起一个只监听 127.0.0.1 的静态服务，让页面走 http://127.0.0.1 打开。
   为什么必须这样：Web Bluetooth 要求"安全上下文"，file:// 不算，浏览器会直接关掉蓝牙开关。
   http://127.0.0.1 / http://localhost 算安全上下文，所以能连 GAN i4。
   用法: node tools/serve.cjs [端口]   （默认 8777）
   特性: 只绑 127.0.0.1（外网碰不到）、cache-control: no-store（改完刷新就是新的）。 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const root = process.cwd();
const port = Number(process.argv[2] || 8777);
const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8',
};
const srv = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { p = '/'; }
  if (p === '/' || p === '') p = '/魔方实时镜像.html';
  /* 给个纯英文短址，省得中文路径在某些浏览器/输入法下被转义搞坏 */
  if (p === '/mirror' || p === '/m') p = '/魔方实时镜像.html';
  const f = path.join(root, p);
  if (!f.startsWith(root)) { res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('403'); }
  fs.readFile(f, (e, b) => {
    if (e) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('404 ' + p); }
    res.writeHead(200, {
      'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(b);
  });
});
srv.on('error', (e) => {
  if (e && e.code === 'EADDRINUSE') {
    console.log('端口 ' + port + ' 已被占用 —— 可能上次那个已经在跑了，直接开 http://127.0.0.1:' + port + '/ 试试；要换端口就 node tools/serve.cjs 8778');
  } else console.log('启动失败: ' + (e && e.message));
  process.exit(1);
});
srv.listen(port, '127.0.0.1', () => {
  console.log('服务已起：http://127.0.0.1:' + port + '/魔方实时镜像.html');
  console.log('根目录：' + root);
});
