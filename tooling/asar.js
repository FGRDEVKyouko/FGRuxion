// Минимальный читатель/писатель Electron ASAR.
// Формат: 4 байта (uint32 = 4), 4 байта (size pickle), 4 байта (json pickle size),
// 4 байта (длина строки json), затем JSON-дерево, затем сырые данные файлов.
// Смещение файла считается от конца заголовка (8 + headerPickleSize).
'use strict';
const fs = require('fs');
const path = require('path');

function readHeader(fd) {
  const head = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 16, 0);
  const pickleSize = head.readUInt32LE(4);      // размер pickle с размером json
  const jsonPickle = head.readUInt32LE(8);      // размер pickle со строкой
  const strLen = head.readUInt32LE(12);
  const json = Buffer.alloc(strLen);
  fs.readSync(fd, json, 0, strLen, 16);
  const baseOffset = 8 + pickleSize;            // = 16 + выравнивание
  return { tree: JSON.parse(json.toString('utf8')), baseOffset, strLen, jsonPickle };
}

function walk(node, prefix, out) {
  for (const [name, entry] of Object.entries(node.files || {})) {
    const p = prefix ? prefix + '/' + name : name;
    if (entry.files) walk(entry, p, out);
    else out.push({ path: p, size: entry.size || 0, offset: entry.offset, unpacked: !!entry.unpacked });
  }
  return out;
}

function list(asarPath) {
  const fd = fs.openSync(asarPath, 'r');
  try {
    const { tree, baseOffset } = readHeader(fd);
    return { baseOffset, files: walk(tree, '', []) };
  } finally { fs.closeSync(fd); }
}

function extract(asarPath, outDir, filter) {
  const fd = fs.openSync(asarPath, 'r');
  let n = 0, bytes = 0;
  try {
    const { tree, baseOffset } = readHeader(fd);
    const files = walk(tree, '', []);
    for (const f of files) {
      if (f.unpacked) continue;
      if (filter && !filter(f.path)) continue;
      const dest = path.join(outDir, ...f.path.split('/'));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      const buf = Buffer.alloc(f.size);
      if (f.size) fs.readSync(fd, buf, 0, f.size, baseOffset + Number(f.offset));
      fs.writeFileSync(dest, buf);
      n++; bytes += f.size;
    }
    return { n, bytes, total: files.length };
  } finally { fs.closeSync(fd); }
}

// Пересборка: новый заголовок + данные. Сохраняет unpacked-флаг как есть.
function pack(srcDir, asarPath, unpackedSet) {
  const files = [];
  (function scan(dir, prefix) {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const rel = prefix ? prefix + '/' + name : name;
      const st = fs.statSync(full);
      if (st.isDirectory()) scan(full, rel);
      else files.push({ rel, full, size: st.size });
    }
  })(srcDir, '');

  const tree = { files: {} };
  let offset = 0;
  const order = [];
  for (const f of files) {
    const parts = f.rel.split('/');
    let node = tree;
    for (let i = 0; i < parts.length - 1; i++) {
      node.files[parts[i]] = node.files[parts[i]] || { files: {} };
      node = node.files[parts[i]];
    }
    const leaf = parts[parts.length - 1];
    if (unpackedSet && unpackedSet.has(f.rel)) {
      node.files[leaf] = { size: f.size, unpacked: true };
    } else {
      node.files[leaf] = { size: f.size, offset: String(offset) };
      offset += f.size;
      order.push(f);
    }
  }

  let json = Buffer.from(JSON.stringify(tree), 'utf8');
  const pad = (4 - (json.length % 4)) % 4;
  const strLen = json.length;
  const jsonPickleSize = 4 + strLen + pad;
  const pickleSize = 4 + jsonPickleSize;

  const header = Buffer.alloc(16 + strLen + pad);
  header.writeUInt32LE(4, 0);
  header.writeUInt32LE(pickleSize, 4);
  header.writeUInt32LE(jsonPickleSize, 8);
  header.writeUInt32LE(strLen, 12);
  json.copy(header, 16);

  const out = fs.openSync(asarPath, 'w');
  try {
    fs.writeSync(out, header);
    for (const f of order) {
      const buf = fs.readFileSync(f.full);
      fs.writeSync(out, buf);
    }
  } finally { fs.closeSync(out); }
  return { files: files.length, headerBytes: header.length, dataBytes: offset };
}

module.exports = { list, extract, pack, readHeader, walk };

if (require.main === module) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'list') {
    const { files, baseOffset } = list(rest[0]);
    const pat = rest[1];
    const sel = pat ? files.filter(f => f.path.includes(pat)) : files;
    console.log('baseOffset', baseOffset, 'files', files.length);
    for (const f of sel.slice(0, Number(rest[2] || 60)))
      console.log(String(f.size).padStart(10), f.unpacked ? 'UNPACKED' : '        ', f.path);
  } else if (cmd === 'extract') {
    const pat = rest[2];
    console.log(extract(rest[0], rest[1], pat ? (p => p.includes(pat)) : null));
  } else if (cmd === 'pack') {
    console.log(pack(rest[0], rest[1]));
  } else {
    console.log('usage: node asar.js list|extract|pack ...');
  }
}