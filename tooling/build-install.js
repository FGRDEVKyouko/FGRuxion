'use strict';
// Собирает установленный app.asar с правками и вписывает новый хеш заголовка в exe.
// Источник — УСТАНОВЛЕННЫЙ архив (в нём уже правка OFFLINE_TICK_RATIO = 1),
// бандлы берём из patched/. Бэкапы оригиналов лежат в backup/.
const fs = require('fs');
const path = require('path');
const P = require('./patch.js');
const M = require('./patch-main.js');

// Пути берутся из окружения, чтобы тем же скриптом собирать и установленную копию,
// и папку на рабочем столе (релиз).
const ROOT = process.env.LUNAR_ROOT || path.join(__dirname, '..', 'app');
const ASAR = path.join(ROOT, 'resources', 'app.asar');
const PATCHED = process.env.LUNAR_PATCHED || path.join(__dirname, '..', 'patched');
const STAGE = process.env.LUNAR_STAGE || path.join(__dirname, '..', 'app-final.asar');
const ICON = process.env.LUNAR_ICON || path.join(__dirname, 'icon', 'icon.ico');

const edits = {};
for (const rel of [M.MAIN, M.RENDERER, M.PRELOAD, M.INDEX_HTML]) {
  edits[rel] = fs.readFileSync(path.join(PATCHED, ...rel.split('/')));
  console.log('правка:', rel, edits[rel].length, 'байт');
}

// Копируем установленный архив, чтобы не портить его при сбое на середине.
fs.copyFileSync(ASAR, STAGE);
const headerHash = P.repack(STAGE, edits);
console.log('новый header hash:', headerHash);
console.log('размер:', fs.statSync(STAGE).size);

// Проверяем пересобранный архив до установки.
const { tree, baseOffset, json } = P.readHeaderBuf(STAGE);
const fd = fs.openSync(STAGE, 'r');
let bad = 0, checked = 0;
for (const it of P.leaves(tree)) {
  const n = it.node;
  if (n.unpacked || !n.integrity) continue;
  const buf = Buffer.alloc(n.size);
  if (n.size) fs.readSync(fd, buf, 0, n.size, baseOffset + Number(n.offset));
  checked++;
  if (P.sha256(buf) !== n.integrity.hash) { bad++; if (bad <= 5) console.log('  BAD', it.rel); }
}
fs.closeSync(fd);
console.log('проверено файлов:', checked, 'расхождений:', bad);
if (bad > 0) { console.error('архив собран неверно, установка отменена'); process.exit(1); }

// Проверяем, что правки действительно внутри собранного архива.
const mainNode = P.leaves(tree).find((x) => x.rel === M.MAIN);
const fd2 = fs.openSync(STAGE, 'r');
const mb = Buffer.alloc(mainNode.node.size);
fs.readSync(fd2, mb, 0, mb.length, baseOffset + Number(mainNode.node.offset));
fs.closeSync(fd2);
const mt = mb.toString('utf8');
const mustHave = [
  'const OFFLINE_TICK_RATIO = 1;',
  'getUsersUseridFriendsFind',
  'async annotateServersWithFriends(',
  'this.lunarFriendsCache',
  'async getServerPlayerNames(userIds)',
  'IpcHandler("games:getServerPlayerNames")',
  'class AppearanceColorsSetting extends Setting',
  'class LunarAppearanceService',
  'LUNAR_MAX_WALL_WIDTH = 3840',
  'LUNAR_GUARD_CPU_LIMIT = 82',
  'IpcHandler("appearance:getState")',
  'const LUNAR_WALLPAPER_SCHEME = "lunar-wallpaper"',
  'container2.bind(TYPES.LunarAppearanceService)',
  'function lunarSceneBackgroundPath(',
  'function lunarPkgLargestImage(',
  'lunarLocalProjectDirs()',
  'lunarSceneCacheDir()',
  'function lunarFolderWallpapers(dir)',
  'async pickWallpaperFolder()',
  'IpcHandler("appearance:pickWallpaperFolder")',
  'IpcHandler("appearance:listFolderWallpapers")',
  'LUNAR_FOLDER_PREVIEW_ROOTS',
  'FGRuxion',
  'by Kyoukogrn',
];
for (const s of mustHave) {
  const ok = mt.includes(s);
  console.log((ok ? '  ok   ' : '  ПРОВАЛ ') + s);
  if (!ok) process.exit(1);
}

// Мост preload тоже обязан попасть в архив, иначе интерфейс не увидит канал.
const preloadNode = P.leaves(tree).find((x) => x.rel === M.PRELOAD);
const fd3 = fs.openSync(STAGE, 'r');
const pb = Buffer.alloc(preloadNode.node.size);
fs.readSync(fd3, pb, 0, pb.length, baseOffset + Number(preloadNode.node.offset));
fs.closeSync(fd3);
const preloadText = pb.toString('utf8');
for (const s of ['getServerPlayerNames: handler()', 'appearance: {', 'createEventSubscriber("appearance:guardChanged", callback)']) {
  const ok = preloadText.includes(s);
  console.log((ok ? '  ok   ' : '  ПРОВАЛ ') + 'preload: ' + s);
  if (!ok) process.exit(1);
}

// Интерфейс обязан получить и панель, и слой фона — иначе настройки будут пустыми.
const rendNode = P.leaves(tree).find((x) => x.rel === M.RENDERER);
const fd4 = fs.openSync(STAGE, 'r');
const rb = Buffer.alloc(rendNode.node.size);
fs.readSync(fd4, rb, 0, rb.length, baseOffset + Number(rendNode.node.offset));
fs.closeSync(fd4);
const rendText = rb.toString('utf8');
for (const s of [
  'const LunarAppearancePanel = ({',
  'const LunarWallpaperLayer = ({ background, guard, mediaUrl })',
  'function lunarApplyPalette(colors, theme)',
  'jsxRuntimeExports.jsx(LunarAppearancePanel, {',
  'jsxRuntimeExports.jsx(LunarWallpaperLayer, {',
  'adoptWallpaperEngine(selectedItem.id)',
  'window.api.appearance.downloadWallpaper(id)',
  'const buildFriendsGameTree = (inGame, gamesByUniverseId)',
  'const ru = {',
  'ru: {\n      translation: ru',
  'const initialLanguage = readStoredLanguage();',
  'instance.changeLanguage(next)',
  'children: "Русский"',
  'FGRuxion',
  'by Kyoukogrn',
]) {
  const ok = rendText.includes(s);
  console.log((ok ? '  ok   ' : '  ПРОВАЛ ') + 'renderer: ' + s);
  if (!ok) process.exit(1);
}

if (process.argv[2] === '--install') {
  fs.copyFileSync(STAGE, ASAR);
  const res = P.patchExeResource(headerHash, path.join(ROOT, 'LunarForRoblox.exe'));
  console.log('exe: было', res.old, '-> стало', res.new);
  // Иконка живёт в .rsrc и не пересекается с ELECTRONASAR, поэтому ставится после хеша.
  const iconRun = require('child_process').spawnSync(
    process.execPath,
    [path.join(__dirname, 'patch-icon.js'), path.join(ROOT, 'LunarForRoblox.exe'), ICON, '', '--apply'],
    { stdio: 'inherit' }
  );
  if (iconRun.status !== 0) { console.error('иконка не вписалась'); process.exit(1); }
  console.log('УСТАНОВЛЕНО');
} else {
  console.log('собрано без установки; для установки: node build-install.js --install');
}
