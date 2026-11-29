'use strict';
const fs = require('fs');
const crypto = require('crypto');
const EXE = require('path').join(__dirname, '..', 'app', 'LunarForRoblox.exe');
const ASAR = require('path').join(__dirname, '..', 'app', 'resources', 'app.asar');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

function readHeaderBuf(p) {
  const fd = fs.openSync(p, 'r');
  const h = Buffer.alloc(16); fs.readSync(fd, h, 0, 16, 0);
  const pickleSize = h.readUInt32LE(4), strLen = h.readUInt32LE(12);
  const j = Buffer.alloc(strLen); fs.readSync(fd, j, 0, strLen, 16);
  fs.closeSync(fd);
  return { strLen, json: j, tree: JSON.parse(j.toString('utf8')), baseOffset: 8 + pickleSize };
}
function fileIntegrity(buf) {
  const bs = 4194304, blocks = [];
  for (let i = 0; i < buf.length; i += bs) blocks.push(sha256(buf.subarray(i, i + bs)));
  return { algorithm: 'SHA256', hash: sha256(buf), blockSize: bs, blocks };
}
function buildHeader(tree) {
  const j = Buffer.from(JSON.stringify(tree), 'utf8');
  const pad = (4 - (j.length % 4)) % 4;
  const jp = 4 + j.length + pad, ps = 4 + jp;
  const h = Buffer.alloc(16 + j.length + pad);
  h.writeUInt32LE(4, 0); h.writeUInt32LE(ps, 4); h.writeUInt32LE(jp, 8); h.writeUInt32LE(j.length, 12);
  j.copy(h, 16); if (pad) h.fill(0, 16 + j.length);
  return h;
}
function leaves(tree) {
  const out = [];
  (function w(n, pre) {
    for (const [name, e] of Object.entries(n.files || {})) {
      const rel = pre ? pre + '/' + name : name;
      if (e.files) w(e, rel); else out.push({ rel, node: e });
    }
  })(tree, '');
  return out;
}
function repack(asarPath, edits) {
  const { tree, baseOffset } = readHeaderBuf(asarPath);
  const fd = fs.openSync(asarPath, 'r');
  const chunks = []; let offset = 0;
  for (const it of leaves(tree)) {
    const n = it.node;
    if (n.unpacked) continue;
    let buf;
    if (edits && edits[it.rel]) buf = edits[it.rel];
    else { buf = Buffer.alloc(n.size); if (n.size) fs.readSync(fd, buf, 0, n.size, baseOffset + Number(n.offset)); }
    n.size = buf.length; n.offset = String(offset);
    if (n.integrity) n.integrity = fileIntegrity(buf);
    chunks.push(buf); offset += buf.length;
  }
  fs.closeSync(fd);
  const header = buildHeader(tree);
  // ВАЖНО: позиционная запись (writeSync с offset) НЕ сдвигает позицию файла,
  // поэтому после header данные писались бы поверх него. Пишем одним буфером.
  const out = fs.openSync(asarPath, 'w');
  fs.writeSync(out, header, 0, header.length);
  for (const c of chunks) fs.writeSync(out, c, 0, c.length);
  fs.closeSync(out);
  return sha256(header.subarray(16, 16 + header.readUInt32LE(12)));
}
function patchExeResource(newHash, exePath) {
  const target = exePath || EXE;
  const buf = fs.readFileSync(target);
  const marker = Buffer.from('resources\\\\app.asar","alg":"SHA256","value":"', 'latin1');
  const at = buf.indexOf(marker);
  if (at < 0) throw new Error('маркер не найден');
  const pos = at + marker.length;
  const old = buf.subarray(pos, pos + 64).toString('latin1');
  buf.write(newHash, pos, 'latin1');
  fs.writeFileSync(target, buf);
  return { pos, old, new: newHash };
}
module.exports = { sha256, fileIntegrity, readHeaderBuf, buildHeader, leaves, repack, patchExeResource };

if (require.main === module) {
  const cmd = process.argv[2];
  const { json, baseOffset, tree } = readHeaderBuf(ASAR);
  console.log('header hash:', sha256(json), 'strLen:', json.length);
  if (cmd === 'verify') {
    const fd = fs.openSync(ASAR, 'r');
    let bad = 0, checked = 0;
    for (const it of leaves(tree)) {
      const n = it.node;
      if (n.unpacked || !n.integrity) continue;
      const buf = Buffer.alloc(n.size);
      if (n.size) fs.readSync(fd, buf, 0, n.size, baseOffset + Number(n.offset));
      checked++;
      if (sha256(buf) !== n.integrity.hash) { bad++; if (bad <= 5) console.log('  BAD', it.rel); }
    }
    fs.closeSync(fd);
    console.log('проверено:', checked, 'расхождений:', bad);
    const exe = fs.readFileSync(EXE);
    const marker = Buffer.from('resources\\\\app.asar","alg":"SHA256","value":"', 'latin1');
    const at = exe.indexOf(marker) + marker.length;
    const inExe = exe.subarray(at, at + 64).toString('latin1');
    console.log('в exe:', inExe);
    console.log('совпадает:', inExe === sha256(json));
  }
}