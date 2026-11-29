// Проверяем, что в собранный helper-код попали настройки качества.
const HP = require(require('path').join(__dirname, 'patch-h-pkg.js'));
const src = String(HP.H_PKG_HELPERS);

const checks = [
  ['.hq', 'расширение кэша .hq'],
  ['toJPEG(95)', 'JPEG качества 95'],
  ['quality: "best"', 'ресайз качества best'],
  ['toPNG()', 'PNG как альтернатива'],
  ['pngBytes.length < jpgBytes.length', 'выбор меньшего файла']
];

let bad = 0;
for (const [needle, label] of checks) {
  const ok = src.includes(needle);
  if (!ok) bad += 1;
  console.log((ok ? 'ok    ' : 'ПРОВАЛ ') + label);
}
console.log(bad === 0 ? 'ВСЁ НА МЕСТЕ' : 'ПРОВАЛОВ: ' + bad);
process.exit(bad === 0 ? 0 : 1);
