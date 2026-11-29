'use strict';
// Ребрендинг: «Lunar for Roblox» / «Lunar» → «FGRuxion», исполнитель Kyoukogrn.
// Применяется к ОБОИМ бандлам (main + renderer) как финальный шаг.
// Внутренние символы (LunarApiClient, LunarTermsService, LUNAR_SITE_URL,
// LUNAR_PROTOCOL_SCHEME, реестровые ключи, соцссылки LunarClient) НЕ трогаем —
// они функциональные: смена ломает API/протокол/настройки.

// Глобальные литеральные замены (split/join — без требования уникальности).
const RULES = [
  ['Lunar for Roblox', 'FGRuxion'],
  ['"name": "Lunar"', '"name": "FGRuxion"'],
  ['"Lunar store highlights"', '"FGRuxion store highlights"'],
  ['"Show Lunar"', '"Show FGRuxion"'],
  ['"Lunar Mission Control"', '"FGRuxion Mission Control"'],
  ['"Lunar Macro"', '"FGRuxion Macro"'],
  ['"This is not a valid Lunar macro export."', '"This is not a valid FGRuxion macro export."'],
  ['CAPTURES_DEFAULT_FOLDER_NAME = "Lunar"', 'CAPTURES_DEFAULT_FOLDER_NAME = "FGRuxion"'],
  // Исполнитель Kyoukogrn — подпись в About под названием приложения.
  ['"versionLabel":"Version {{version}}"', '"versionLabel":"Version {{version}} · by Kyoukogrn"'],
];

function applyBrand(src) {
  let out = src;
  for (const [from, to] of RULES) {
    if (out.includes(from)) {
      out = out.split(from).join(to);
    }
  }
  return out;
}

module.exports = { applyBrand, RULES };
