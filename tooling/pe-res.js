// Разбор PE-ресурсов Lunar: где лежат ELECTRONASAR / OWEINTEGRITY / OWEASARSIG.
const fs = require("fs");
const EXE = require("path").join(__dirname, "..", "app", "LunarForRoblox.exe");
const buf = fs.readFileSync(EXE);

const peOff = buf.readUInt32LE(0x3c);
const numSections = buf.readUInt16LE(peOff + 6);
const optSize = buf.readUInt16LE(peOff + 20);
const optOff = peOff + 24;
const magic = buf.readUInt16LE(optOff);
const is64 = magic === 0x20b;
const dataDirOff = optOff + (is64 ? 112 : 96);
const resRva = buf.readUInt32LE(dataDirOff + 2 * 8);
const resSize = buf.readUInt32LE(dataDirOff + 2 * 8 + 4);

const sections = [];
const secOff = optOff + optSize;
for (let i = 0; i < numSections; i++) {
  const o = secOff + i * 40;
  sections.push({
    name: buf.subarray(o, o + 8).toString("latin1").replace(/\0+$/, ""),
    vsize: buf.readUInt32LE(o + 8),
    vaddr: buf.readUInt32LE(o + 12),
    rawSize: buf.readUInt32LE(o + 16),
    rawPtr: buf.readUInt32LE(o + 20),
  });
}
const rva2off = (rva) => {
  for (const s of sections) {
    if (rva >= s.vaddr && rva < s.vaddr + Math.max(s.vsize, s.rawSize)) {
      return s.rawPtr + (rva - s.vaddr);
    }
  }
  return -1;
};
const resOff = rva2off(resRva);
console.log("resource dir rva", resRva.toString(16), "offset", resOff, "size", resSize);

const names = [];
function readName(entryOff) {
  const nameField = buf.readUInt32LE(entryOff);
  if (nameField & 0x80000000) {
    const no = resOff + (nameField & 0x7fffffff);
    const len = buf.readUInt16LE(no);
    return buf.subarray(no + 2, no + 2 + len * 2).toString("utf16le");
  }
  return "#" + nameField;
}
function walkDir(dirOff, depth, pathParts) {
  const nNamed = buf.readUInt16LE(dirOff + 12);
  const nId = buf.readUInt16LE(dirOff + 14);
  for (let i = 0; i < nNamed + nId; i++) {
    const e = dirOff + 16 + i * 8;
    const name = readName(e);
    const dataField = buf.readUInt32LE(e + 4);
    const parts = [...pathParts, name];
    if (dataField & 0x80000000) {
      walkDir(resOff + (dataField & 0x7fffffff), depth + 1, parts);
    } else {
      const leaf = resOff + dataField;
      const rva = buf.readUInt32LE(leaf);
      const size = buf.readUInt32LE(leaf + 4);
      const off = rva2off(rva);
      names.push({ path: parts.join("/"), off, size });
      if (/INTEGRITY|ASAR/i.test(parts.join("/"))) {
        const data = buf.subarray(off, off + Math.min(size, 900));
        console.log("\n>>>", parts.join("/"), "size", size, "off", off);
        console.log(data.toString("latin1"));
      }
    }
  }
}
walkDir(resOff, 0, []);
console.log("\nвсего ресурсов:", names.length);
console.log(names.map((n) => `${n.path} (${n.size})`).join("\n"));