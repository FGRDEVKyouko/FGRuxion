'use strict';
// Вписывает иконку icon.ico в RT_GROUP_ICON/RT_ICON экзешника Electron.
// Старые иконки не удаляются, а перезаписываются на месте короткими байтами,
// поэтому размер всех ресурсов и смещения сохраняются — меняются только пиксели.
// .rsrc не трогает ELECTRONASAR, так что хеш asar в exe остаётся валидным.
const fs = require('fs');
const path = require('path');

const EXE = process.argv[2] || require('path').join(__dirname, '..', 'app', 'LunarForRoblox.exe');
const ICO = process.argv[3] || path.join(__dirname, 'icon', 'icon.ico');
const OUT = process.argv[4] || '';
const APPLY = process.argv.includes('--apply');

// ---------- PE ----------
function pe(buf) {
  const peOff = buf.readUInt32LE(0x3c);
  const numSections = buf.readUInt16LE(peOff + 6);
  const optSize = buf.readUInt16LE(peOff + 20);
  const optOff = peOff + 24;
  const is64 = buf.readUInt16LE(optOff) === 0x20b;
  const dataDirOff = optOff + (is64 ? 112 : 96);
  const resRva = buf.readUInt32LE(dataDirOff + 2 * 8);
  const resSize = buf.readUInt32LE(dataDirOff + 2 * 8 + 4);
  const sections = [];
  const secOff = optOff + optSize;
  for (let i = 0; i < numSections; i++) {
    const o = secOff + i * 40;
    sections.push({
      name: buf.subarray(o, o + 8).toString('latin1').replace(/\0+$/, ''),
      vsize: buf.readUInt32LE(o + 8),
      vaddr: buf.readUInt32LE(o + 12),
      rawSize: buf.readUInt32LE(o + 16),
      rawPtr: buf.readUInt32LE(o + 20),
    });
  }
  const rva2off = (rva) => {
    for (const s of sections) {
      if (rva >= s.vaddr && rva < s.vaddr + Math.max(s.vsize, s.rawSize)) return s.rawPtr + (rva - s.vaddr);
    }
    return -1;
  };
  const off2rva = (off) => {
    for (const s of sections) {
      if (off >= s.rawPtr && off < s.rawPtr + s.rawSize) return s.vaddr + (off - s.rawPtr);
    }
    return -1;
  };
  return { buf, resRva, resSize, resOff: rva2off(resRva), rva2off, off2rva, sections };
}

// ---------- ICO ----------
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

function parseIco(buf) {
  const reserved = buf.readUInt16LE(0);
  const type = buf.readUInt16LE(2);
  const count = buf.readUInt16LE(4);
  if (reserved !== 0 || type !== 1) throw new Error('не ICO-файл');
  const images = [];
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 16;
    const width = buf[o] || 256;
    const height = buf[o + 1] || 256;
    const bpp = buf.readUInt16LE(o + 6);
    const size = buf.readUInt32LE(o + 8);
    const offset = buf.readUInt32LE(o + 12);
    images.push({ width, height, bpp, size, offset, data: buf.subarray(offset, offset + size) });
  }
  return images;
}

// ---------- обход ресурсов ----------
function resources(p) {
  const { buf, resOff } = p;
  const out = [];
  const readName = (entryOff) => {
    const f = buf.readUInt32LE(entryOff);
    if (f & 0x80000000) {
      const no = resOff + (f & 0x7fffffff);
      const len = buf.readUInt16LE(no);
      return { text: buf.subarray(no + 2, no + 2 + len * 2).toString('utf16le') };
    }
    return { id: f };
  };
  const walk = (dirOff, parts) => {
    const nNamed = buf.readUInt16LE(dirOff + 12);
    const nId = buf.readUInt16LE(dirOff + 14);
    for (let i = 0; i < nNamed + nId; i++) {
      const e = dirOff + 16 + i * 8;
      const nm = readName(e);
      const df = buf.readUInt32LE(e + 4);
      const key = nm.text !== undefined ? nm.text : nm.id;
      if (df & 0x80000000) {
        walk(resOff + (df & 0x7fffffff), [...parts, key]);
      } else {
        const leaf = resOff + df;
        const rva = buf.readUInt32LE(leaf);
        const size = buf.readUInt32LE(leaf + 4);
        out.push({ type: parts[0], id: parts[1], rva, size, off: p.rva2off(rva) });
      }
    }
  };
  walk(resOff, []);
  return out;
}

function main() {
  const src = fs.readFileSync(EXE);
  const p = pe(src);
  const res = resources(p);
  const groups = res.filter((r) => r.type === 14);
  const icons = res.filter((r) => r.type === 3);
  console.log('RT_GROUP_ICON групп:', groups.length, 'RT_ICON картинок:', icons.length);
  if (!groups.length || !icons.length) throw new Error('в exe нет иконочных ресурсов');

  const ico = parseIco(fs.readFileSync(ICO));
  console.log('в ICO картинок:', ico.length, ico.map((i) => `${i.width}x${i.height}@${i.bpp}`).join(', '));

  // Выбираем группу: та, где больше всего ссылок.
  const groupOff = groups[0].off;
  const grp = src.subarray(groupOff, groupOff + groups[0].size);
  const gReserved = grp.readUInt16LE(0);
  const gType = grp.readUInt16LE(2);
  const gCount = grp.readUInt16LE(4);
  console.log('группа:', { gReserved, gType, gCount, size: groups[0].size });

  // Записи группы: 14 байт каждая, ID первой картинки лежит в первых записях.
  const groupIds = [];
  for (let i = 0; i < gCount; i++) groupIds.push(grp.readUInt16LE(6 + i * 14 + 12));
  console.log('ID картинок в группе:', groupIds.join(','));

  const icoById = new Map();
  const sorted = [...ico].sort((a, b) => b.width * b.height - a.width * a.height);
  const resById = new Map(icons.map((r) => [r.id, r]));

  // Каждой картинке подбираем PNG из ICO под ширину её DIB-заголовка.
  const dibWidth = (off) => {
    // В слот мог уже лечь PNG из прошлой установки — тогда ширина живёт в IHDR.
    if (src.subarray(off, off + 4).equals(PNG_SIG)) return src.readUInt32BE(off + 16);
    const hs = src.readUInt32LE(off);
    return (hs === 12 || hs === 40 || hs === 108 || hs === 124) ? Math.abs(src.readInt32LE(off + 4)) : 0;
  };
  let written = 0;
  const patched = Buffer.from(src);
  for (let i = 0; i < groupIds.length; i++) {
    const id = groupIds[i];
    const slot = resById.get(id);
    if (!slot) continue;
    const want = dibWidth(slot.off);
    const exact = ico.find((x) => x.width === want && x.data.subarray(0, 4).equals(PNG_SIG));
    const pick = exact || sorted.reduce((best, x) => (Math.abs(x.width - want) < Math.abs(best.width - want) ? x : best), sorted[0]);
    const payload = pick.data;
    if (payload.length > slot.size) {
      console.log(`  id ${id}: не влезает (${payload.length} > ${slot.size}) — пропуск`);
      continue;
    }
    patched.fill(0, slot.off, slot.off + slot.size);
    payload.copy(patched, slot.off);
    console.log(`  id ${id}: ${want}px <- ${pick.width}px PNG, ${payload.length} из ${slot.size}`);
    written++;
  }

  // Записи группы тоже приводим к новым размерам, чтобы оболочка не путалась.
  for (let i = 0; i < gCount; i++) {
    const o = groupOff + 6 + i * 14;
    const slot = resById.get(groupIds[i]);
    const want = slot ? dibWidth(slot.off) : 256;
    const exact = ico.find((x) => x.width === want && x.data.subarray(0, 4).equals(PNG_SIG));
    const pick = exact || sorted.reduce((best, x) => (Math.abs(x.width - want) < Math.abs(best.width - want) ? x : best), sorted[0]);
    patched[o] = pick.width >= 256 ? 0 : pick.width;
    patched[o + 1] = pick.height >= 256 ? 0 : pick.height;
    patched[o + 2] = 0; // colorCount
    patched[o + 3] = 0; // reserved
    patched.writeUInt16LE(1, o + 4); // planes
    const bytes = pick.bpp || 32;
    patched.writeUInt16LE(bytes >= 256 ? 0 : bytes, o + 6); // wBitCount, 0 значит 256
    patched.writeUInt32LE(pick.size, o + 8); // dwBytesInRes
    // dwID на o + 12 не трогаем — по нему группа находит RT_ICON
  }

  console.log('перезаписано картинок:', written);
  const target = APPLY ? EXE : OUT || path.join(__dirname, 'exe-icon-test.exe');
  if (APPLY) {
    if (!fs.existsSync(EXE + '.bak-icon')) fs.copyFileSync(EXE, EXE + '.bak-icon');
    fs.writeFileSync(target, patched);
    console.log('записан в', target);
  } else {
    fs.writeFileSync(target, patched);
    console.log('записан в', target);
  }
}

main();
