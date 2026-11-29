'use strict';
// Проверяет, что ВСЕ правки действительно лежат в установленном app.asar,
// а не только в распакованной копии. Читает архив напрямую.
const fs = require('fs');
const crypto = require('crypto');
const ASAR = require('path').join(__dirname, '..', 'app', 'resources', 'app.asar');

function readHeader() {
  const fd = fs.openSync(ASAR, 'r');
  const head = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 16, 0);
  const pickleSize = head.readUInt32LE(4);
  const jsonSize = head.readUInt32LE(12);
  const json = Buffer.alloc(jsonSize);
  fs.readSync(fd, json, 0, jsonSize, 16);
  fs.closeSync(fd);
  return { tree: JSON.parse(json.toString('utf8')), base: 8 + pickleSize };
}

const { tree, base } = readHeader();

function find(rel) {
  let node = tree;
  for (const part of rel.split('/')) {
    node = node.files?.[part];
    if (!node) throw new Error('нет в архиве: ' + rel);
  }
  return node;
}

function read(rel) {
  const it = find(rel);
  const buf = Buffer.alloc(it.size);
  const fd = fs.openSync(ASAR, 'r');
  fs.readSync(fd, buf, 0, it.size, base + Number(it.offset));
  fs.closeSync(fd);
  // per-file integrity должен совпадать
  const want = it.integrity?.hash;
  const got = crypto.createHash('sha256').update(buf).digest('hex');
  return { text: buf.toString('utf8'), size: it.size, integrityOk: !want || want === got };
}

const main = read('out/main/index.js');
const renderer = read('out/renderer/assets/index-Hd8rcnh0.js');
const preload = read('out/preload/index.js');

console.log('main:', main.size, 'байт, integrity:', main.integrityOk ? 'ok' : 'РАСХОЖДЕНИЕ');
console.log('renderer:', renderer.size, 'байт, integrity:', renderer.integrityOk ? 'ok' : 'РАСХОЖДЕНИЕ');
console.log('preload:', preload.size, 'байт, integrity:', preload.integrityOk ? 'ok' : 'РАСХОЖДЕНИЕ');
console.log('');

const checks = [
  ['A0 общий сборщик', main.text, 'async function lunarCollectFriends('],
  ['A0 откат на старый список', main.text, 'falling back to single-page list'],
  ['A0 лимит страницы 50', main.text, 'LUNAR_FRIENDS_PAGE_SIZE = 50'],
  ['A0 явный findFriendsType', main.text, 'findFriendsType: 0'],
  ['A0 userSort задан', main.text, 'userSort: 2'],
  ['A2 кэш друзей', main.text, 'this.lunarFriendsCache'],
  ['B сопоставление с серверами', main.text, 'async annotateServersWithFriends('],
  ['B исходный запрос отделён', main.text, 'async fetchGameServers(placeId, options)'],
  ['B friendsHere пишется', main.text, 'server.friendsHere = matched'],
  ['B аватарки объектом', main.text, 'userIds: [...friendIds]'],
  ['E опрос каждый тик', main.text, 'const OFFLINE_TICK_RATIO = 1;'],
  ['D компонент друзей на сервере', renderer.text, 'const ServerBrowserFriendsHere = ({ friends })'],
  ['D подпись бейджа', renderer.text, 'Friends here'],
  ['D проп из карточки', renderer.text, 'friendsHere: server.friendsHere ?? []'],
  ['C followUser раньше gameJob', renderer.text, 'if (target.followUserId && target.gameInstanceId)'],
  ['F сервис имён', main.text, 'async getServerPlayerNames(userIds)'],
  ['F канал IPC', main.text, 'IpcHandler("games:getServerPlayerNames")'],
  ['F метод контроллера', main.text, 'async getServerPlayerNames(_event, userIds)'],
  ['F мост preload', preload.text, 'getServerPlayerNames: handler()'],
  ['F компонент имён', renderer.text, 'const ServerBrowserPlayerNames = ({'],
  ['F вызов моста', renderer.text, 'window.api.games.getServerPlayerNames(missing)'],
  ['F подписи под аватарками', renderer.text, 'jsx(ServerBrowserPlayerNames, { serverId, players: shownPreviewPlayers, friendsHere })'],
  ['G quickLaunch в панели', renderer.text, 'const { quickLaunch, launchingUniverseId } = useQuickLaunch();'],
  ['G построитель дерева', renderer.text, 'const buildFriendsGameTree = (inGame, gamesByUniverseId)'],
  ['G цель запуска друга', renderer.text, 'const friendJoinTarget = (entry, gameName)'],
  ['G ветка «тот же сервер»', renderer.text, '"Same server"'],
  ['G строка друга', renderer.text, 'const HomeFriendMiniRow = ({'],
  ['G группа игры', renderer.text, 'const HomeFriendGameGroup = ({'],
  ['G запуск вместо диалога', renderer.text, 'quickLaunch(target).catch(() => overlay.openGameLaunch(target))'],
  ['G дерево в разметке', renderer.text, 'HomeFriendGameGroup,'],
  ['H настройка цветов', main.text, 'class AppearanceColorsSetting extends Setting'],
  ['H настройка фона', main.text, 'class AppearanceBackgroundSetting extends Setting'],
  ['H дефолты в списке', main.text, '"appearance-colors": {'],
  ['H store', main.text, '"appearance-background": new AppearanceBackgroundSetting(this.store)'],
  ['H лимит ширины', main.text, 'LUNAR_MAX_WALL_WIDTH = 3840'],
  ['H лимит высоты', main.text, 'LUNAR_MAX_WALL_HEIGHT = 2160'],
  ['H отказ 4K', main.text, 'reason: "too-large"'],
  ['H сервис', main.text, 'class LunarAppearanceService'],
  ['H сканер WE', main.text, 'function lunarWallpaperEngineItems()'],
  ['H workshop id', main.text, '"431960"'],
  ['H порог нагрузки', main.text, 'LUNAR_GUARD_CPU_LIMIT = 82'],
  ['H три страйка', main.text, 'LUNAR_GUARD_STRIKES = 3'],
  ['H тост об отключении', main.text, 'Обои отключены: высокая нагрузка'],
  ['H тост о возврате', main.text, 'Фон снова включён'],
  ['H канал getState', main.text, 'IpcHandler("appearance:getState")'],
  ['H канал выбора файла', main.text, 'IpcHandler("appearance:pickImage")'],
  ['H канал WE', main.text, 'IpcHandler("appearance:adoptWallpaperEngine")'],
  ['H канал возврата', main.text, 'IpcHandler("appearance:resumeBackground")'],
  ['H схема', main.text, 'const LUNAR_WALLPAPER_SCHEME = "lunar-wallpaper"'],
  ['H схема привилегирована', main.text, '  LUNAR_WALLPAPER_SCHEME\n];'],
  ['H обработчик протокола', main.text, 'electron.protocol.handle('],
  ['H bind сервиса', main.text, 'container2.bind(TYPES.LunarAppearanceService)'],
  ['H bind контроллера', main.text, '.to(AppearanceController);'],
  ['H мост preload', preload.text, 'appearance: {'],
  ['H мост событий', preload.text, 'createEventSubscriber("appearance:guardChanged", callback)'],
  ['H подписка вне схемы', preload.text, preload.text.slice(preload.text.indexOf('const IPC_HANDLER_SCHEMA'), preload.text.indexOf('function createApi')).includes('onGuardChanged') ? '__NO__' : 'onGuardChanged: (callback) => createEventSubscriber'],
  ['H отписка в панели', renderer.text, 'const off = window.api.appearance.onGuardChanged(() => refresh());'],
  ['H отписка в слое', renderer.text, 'const off = window.api.appearance.onGuardChanged((payload) => setLunarGuard(payload));'],
  ['H отписка проверяется', renderer.text, 'return typeof off === "function" ? off : void 0;'],
  ['H панель настроек', renderer.text, 'const LunarAppearancePanel = ({'],
  ['H слой фона', renderer.text, 'const LunarWallpaperLayer = ({ background, guard, mediaUrl })'],
  ['H палитра', renderer.text, 'function lunarApplyPalette(colors, theme)'],
  ['H прозрачность оболочек', renderer.text, 'function lunarApplyShellAlpha(active, opacity)'],
  ['H панель подключена', renderer.text, 'jsxRuntimeExports.jsx(LunarAppearancePanel, {'],
  ['H слой в разметке', renderer.text, 'jsxRuntimeExports.jsx(LunarWallpaperLayer, {'],
  ['H применение палитры', renderer.text, 'lunarApplyPalette(settings2["appearance-colors"], settings2.theme)'],
  ['H выбор обоев WE', renderer.text, 'adoptWallpaperEngine(selectedItem.id)'],
  ['H карточка выбранных обоев', renderer.text, 'const [selected, setSelected] = reactExports.useState'],
  ['H скачивание обоев', renderer.text, 'window.api.appearance.downloadWallpaper(id)'],
  ['I каталог ru', renderer.text, 'const ru = {'],
  ['I resources.ru', renderer.text, 'ru: {\n      translation: ru'],
  ['I язык из localStorage', renderer.text, 'const initialLanguage = readStoredLanguage();'],
  ['I переключение языка', renderer.text, 'instance.changeLanguage(next)'],
  ['I кнопки English/Русский', renderer.text, 'children: "Русский"'],
  ['I i18n в About', renderer.text, 'const { t: t2, i18n } = useTranslation();'],
  ['H кнопка возврата фона', renderer.text, 'window.api.appearance.resumeBackground()'],
  ['H ползунок прозрачности', renderer.text, 'Прозрачность панелей'],
  ['H переключатель сторожа', renderer.text, 'Следить за нагрузкой'],
  ['BRAND FGRuxion в main', main.text, 'FGRuxion'],
  ['BRAND Kyoukogrn в main', main.text, 'by Kyoukogrn'],
  ['BRAND Lunar for Roblox нет в main', main.text, main.text.includes('Lunar for Roblox') ? '__NO__' : 'FGRuxion'],
  ['BRAND FGRuxion в renderer', renderer.text, 'FGRuxion'],
  ['BRAND Kyoukogrn в renderer', renderer.text, 'by Kyoukogrn'],
  ['BRAND Lunar for Roblox нет в renderer', renderer.text, renderer.text.includes('Lunar for Roblox') ? '__NO__' : 'FGRuxion'],
];

let bad = 0;
for (const [name, text, needle] of checks) {
  const ok = text.includes(needle);
  if (!ok) bad++;
  console.log((ok ? '  ok   ' : '  НЕТ  ') + name);
}

const i = renderer.text.indexOf('if (target.followUserId && target.gameInstanceId)');
const j = renderer.text.indexOf('if (target.gameInstanceId) {');
const orderOk = i > 0 && i < j;
if (!orderOk) bad++;
console.log((orderOk ? '  ok   ' : '  НЕТ  ') + 'C порядок веток (' + i + ' < ' + j + ')');

// старый ошибочный путь не должен остаться вызываемым
const legacyCalled = /this\.getFriendsLegacy\(/.test(main.text);
if (legacyCalled) bad++;
console.log((legacyCalled ? '  НЕТ  ' : '  ok   ') + 'старый одностраничный метод не вызывается напрямую');

// в панели друзей играющие больше не идут плоским списком
const flatInGame = renderer.text.includes('      ...groups.inGame,\n      ...groups.inStudio,');
if (flatInGame) bad++;
console.log((flatInGame ? '  НЕТ  ' : '  ok   ') + 'G играющие убраны из плоского списка');

console.log('');
console.log(bad === 0 ? 'ВСЕ ПРАВКИ НА МЕСТЕ' : ('ПРОВАЛОВ: ' + bad));
process.exit(bad === 0 ? 0 : 1);
