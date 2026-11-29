'use strict';
// Правка H: цвета приложения, свой фон и обои Wallpaper Engine в Appearance.
// Ограничение 4K + авто-отключение фона при перегрузке с уведомлением.
// Всё вставляется в бандлы Lunar; исходники не трогаются.

const L = (arr) => arr.join('\n');

// ───────────────────────── main: настройки ─────────────────────────
const H_SETTING_CLASSES = L([
  'const LUNAR_APPEARANCE_ACCENTS = ["emerald", "sky", "redstone", "gold", "purple", "custom"];',
  'const LUNAR_APPEARANCE_BG_SOURCES = ["none", "image", "wallpaper"];',
  'const LUNAR_APPEARANCE_MAX_W = 2560;',
  'const LUNAR_APPEARANCE_MAX_H = 1440;',
  'const LUNAR_APPEARANCE_DEFAULT_COLORS = {',
  '  accent: "emerald",',
  '  accentHex: "#00ff65",',
  '  surfaceHex: "#13141a",',
  '  strength: 100',
  '};',
  'const LUNAR_APPEARANCE_DEFAULT_BACKGROUND = {',
  '  source: "none",',
  '  path: "",',
  '  title: "",',
  '  kind: "",',
  '  width: 0,',
  '  height: 0,',
  '  opacity: 55,',
  '  blur: 0,',
  '  dim: 55,',
  '  fit: "cover",',
  '  guard: true',
  '};',
  'const lunarHexColor = (value) => {',
  '  if (typeof value !== "string") return null;',
  '  const v = value.trim().toLowerCase();',
  '  if (/^#[0-9a-f]{6}$/.test(v)) return v;',
  '  if (/^#[0-9a-f]{3}$/.test(v)) {',
  '    return "#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];',
  '  }',
  '  return null;',
  '};',
  'const lunarClampPercent = (value, fallback) => {',
  '  const n = Number(value);',
  '  if (!Number.isFinite(n)) return fallback;',
  '  return Math.max(0, Math.min(100, Math.round(n)));',
  '};',
  'class AppearanceColorsSetting extends Setting {',
  '  constructor(store) {',
  '    super(store, "appearance-colors");',
  '  }',
  '  getPath() {',
  '    return "settings.appearance-colors";',
  '  }',
  '  transformSet(value) {',
  '    if (!value || typeof value !== "object") return null;',
  '    const base = this.getDefaultValue();',
  '    const accent = LUNAR_APPEARANCE_ACCENTS.includes(value.accent) ? value.accent : base.accent;',
  '    return {',
  '      accent,',
  '      accentHex: lunarHexColor(value.accentHex) ?? base.accentHex,',
  '      surfaceHex: lunarHexColor(value.surfaceHex) ?? base.surfaceHex,',
  '      strength: lunarClampPercent(value.strength, base.strength)',
  '    };',
  '  }',
  '}',
  'class AppearanceBackgroundSetting extends Setting {',
  '  constructor(store) {',
  '    super(store, "appearance-background");',
  '  }',
  '  getPath() {',
  '    return "settings.appearance-background";',
  '  }',
  '  transformSet(value) {',
  '    if (!value || typeof value !== "object") return null;',
  '    const base = this.getDefaultValue();',
  '    const source = LUNAR_APPEARANCE_BG_SOURCES.includes(value.source) ? value.source : base.source;',
  '    const width = Number.isFinite(Number(value.width)) ? Math.max(0, Math.round(Number(value.width))) : 0;',
  '    const height = Number.isFinite(Number(value.height)) ? Math.max(0, Math.round(Number(value.height))) : 0;',
  '    return {',
  '      source,',
  '      path: typeof value.path === "string" ? value.path.slice(0, 1024) : "",',
  '      title: typeof value.title === "string" ? value.title.slice(0, 200) : "",',
  '      kind: typeof value.kind === "string" ? value.kind.slice(0, 32) : "",',
  '      width,',
  '      height,',
  '      opacity: lunarClampPercent(value.opacity, base.opacity),',
  '      blur: lunarClampPercent(value.blur, base.blur),',
  '      dim: lunarClampPercent(value.dim, base.dim),',
  '      fit: value.fit === "contain" ? "contain" : "cover",',
  '      guard: typeof value.guard === "boolean" ? value.guard : base.guard',
  '    };',
  '  }',
  '}',
  ''
]);

const H_DEFAULTS_FIND = L([
  '  "second-screen-placement": { ...SECOND_SCREEN_PLACEMENT_DEFAULTS }',
  '};'
]);
const H_DEFAULTS_REPL = L([
  '  "second-screen-placement": { ...SECOND_SCREEN_PLACEMENT_DEFAULTS },',
  '  "appearance-colors": { ...LUNAR_APPEARANCE_DEFAULT_COLORS },',
  '  "appearance-background": { ...LUNAR_APPEARANCE_DEFAULT_BACKGROUND }',
  '};'
]);

const H_STORE_FIND = L([
  '      theme: new ThemeSetting(this.store)',
  '    };'
]);
const H_STORE_REPL = L([
  '      theme: new ThemeSetting(this.store),',
  '      "appearance-colors": new AppearanceColorsSetting(this.store),',
  '      "appearance-background": new AppearanceBackgroundSetting(this.store)',
  '    };'
]);

module.exports = {
  L,
  H_SETTING_CLASSES,
  H_DEFAULTS_FIND,
  H_DEFAULTS_REPL,
  H_STORE_FIND,
  H_STORE_REPL,
  H_SETTING_ANCHOR: 'class ThemeSetting extends Setting {'
};