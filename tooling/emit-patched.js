'use strict';
// Собирает пропатченные бандлы во временный каталог для проверки синтаксиса.
const fs = require('fs');
const path = require('path');
const M = require('./patch-main.js');
const base = require('path').join(__dirname, '..', 'app') + require('path').sep;
const out = require('path').join(__dirname, '..', 'patched') + require('path').sep;
for (const rel of [M.MAIN, M.RENDERER, M.PRELOAD, M.INDEX_HTML]) {
  const src = fs.readFileSync(base + rel, 'utf8');
  const patched = rel === M.MAIN ? M.patchMain(src)
    : rel === M.PRELOAD ? M.patchPreload(src)
    : rel === M.INDEX_HTML ? M.patchIndexHtml(src)
    : M.patchRenderer(src);
  const dest = path.join(out, ...rel.split('/'));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, patched);
  console.log(rel, '->', dest, patched.length);
}
