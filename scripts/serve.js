#!/usr/bin/env node
/* Local dev server that mirrors GitHub Pages:
     /stepwise/  -> this repo (the app)
     /puffdown/  -> old-address/ (the page that forwards the old address)
   Usage: node scripts/serve.js [port]   (default 8765), then open http://localhost:8765/stepwise/ */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.argv[2] || 8765;
const SITES = [
  { prefix: '/stepwise/', dir: ROOT },
  { prefix: '/puffdown/', dir: path.join(ROOT, 'old-address') }
];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8'
};

function send(res, code, file) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
    res.writeHead(code, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

http.createServer((req, res) => {
  let url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/' || url === '/stepwise' || url === '/puffdown') { res.writeHead(302, { Location: url === '/puffdown' ? '/puffdown/' : '/stepwise/' }); res.end(); return; }
  const site = SITES.find(s => url.startsWith(s.prefix));
  if (!site) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); return; }
  let rel = url.slice(site.prefix.length) || 'index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.resolve(site.dir, rel);
  if (!file.startsWith(site.dir) || rel.split('/').some(p => p.startsWith('.'))) { res.writeHead(403); res.end(); return; }
  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) return send(res, 200, file);
    // GitHub Pages serves the site's 404.html for missing pages
    send(res, 404, path.join(site.dir, '404.html'));
  });
}).listen(PORT, () => console.log(`Stepwise: http://localhost:${PORT}/stepwise/  (old address: http://localhost:${PORT}/puffdown/)`));
