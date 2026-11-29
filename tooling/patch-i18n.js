// Правка I: русский перевод (resources.ru) + переключатель языка в About.
// Экспортирует FIND/REPL-пары для patch-main.js и умеет собирать каталог ru.
const fs = require("fs");
const path = require("path");

const DIR = __dirname;

function buildRu() {
  const names = fs
    .readdirSync(DIR)
    .filter((f) => f.startsWith("ru-") && f.endsWith(".json"))
    .map((f) => f.slice(3, -5))
    .sort();
  const ru = {};
  for (const ns of names) ru[ns] = JSON.parse(fs.readFileSync(path.join(DIR, "ru-" + ns + ".json"), "utf8"));
  return { ru, names };
}

const { ru, names } = buildRu();
const RU_JSON = JSON.stringify(ru);

// ── 1. объявление const ru и чтение сохранённого языка, перед const en = {
const I_RU_FIND = "const en = {";
const I_RU_REPL =
  "const LANGUAGE_KEY = \"lunar-language\";\n" +
  "const readStoredLanguage = () => {\n" +
  "  try {\n" +
  "    const raw = window.localStorage.getItem(LANGUAGE_KEY);\n" +
  "    return raw === \"ru\" || raw === \"en\" ? raw : \"ru\";\n" +
  "  } catch (e) {\n" +
  "    return \"ru\";\n" +
  "  }\n" +
  "};\n" +
  "const initialLanguage = readStoredLanguage();\n" +
  "const ru = " + RU_JSON + ";\n" +
  I_RU_FIND;

// ── 2. resources.ru + lng из настройки + функция переключения
const I_INIT_FIND = [
  "instance.use(initReactI18next).init({",
  "  fallbackLng: \"en\",",
  "  interpolation: {",
  "    // React already escapes rendered strings.",
  "    escapeValue: false",
  "  },",
  "  lng: \"en\",",
  "  resources: {",
  "    en: {",
  "      translation: en",
  "    }",
  "  },",
  "  returnNull: false",
  "});"
].join("\n");

const I_INIT_REPL = [
  "instance.use(initReactI18next).init({",
  "  fallbackLng: \"en\",",
  "  interpolation: {",
  "    // React already escapes rendered strings.",
  "    escapeValue: false",
  "  },",
  "  lng: initialLanguage,",
  "  resources: {",
  "    en: {",
  "      translation: en",
  "    },",
  "    ru: {",
  "      translation: ru",
  "    }",
  "  },",
  "  returnNull: false",
  "});",
  "try {",
  "  document.documentElement.lang = initialLanguage;",
  "} catch (e) {}",
  "const lunarApplyLanguage = (lang) => {",
  "  const next = lang === \"ru\" ? \"ru\" : \"en\";",
  "  try {",
  "    window.localStorage.setItem(LANGUAGE_KEY, next);",
  "  } catch (e) {}",
  "  instance.changeLanguage(next);",
  "  try {",
  "    document.documentElement.lang = next;",
  "  } catch (e) {}",
  "};"
].join("\n");

// ── 3. переключатель языка в About: берём i18n из useTranslation
const I_ABOUT_HOOK_FIND = "  const { t: t2 } = useTranslation();\n  const activeChannel = launcherUpdaterState?.channel || \"\";";
const I_ABOUT_HOOK_REPL = "  const { t: t2, i18n } = useTranslation();\n  const activeChannel = launcherUpdaterState?.channel || \"\";";

// ── 4. сама секция «Язык / Language» — вставляется сразу перед блоком Launcher Updates
const I_ABOUT_GROUP_FIND = "    /* @__PURE__ */ jsxRuntimeExports.jsx(Separator, { className: \"settings-page-only bg-space-a3\" }),\n" +
  "    /* @__PURE__ */ jsxRuntimeExports.jsxs(SettingsGroup, { title: t2(\"settings.about.updatesGroup\"), children: [";

const I_ABOUT_GROUP_REPL = "    /* @__PURE__ */ jsxRuntimeExports.jsx(Separator, { className: \"settings-page-only bg-space-a3\" }),\n" +
  "    /* @__PURE__ */ jsxRuntimeExports.jsxs(SettingsGroup, { title: \"Язык · Language\", children: [\n" +
  "      /* @__PURE__ */ jsxRuntimeExports.jsx(\n" +
  "        SettingsItem,\n" +
  "        {\n" +
  "          description: \"Язык интерфейса приложения.\",\n" +
  "          title: \"Язык интерфейса\",\n" +
  "          children: /* @__PURE__ */ jsxRuntimeExports.jsxs(\"div\", { className: \"flex items-center gap-2\", children: [\n" +
  "            /* @__PURE__ */ jsxRuntimeExports.jsx(\n" +
  "              Button,\n" +
  "              {\n" +
  "                className: \"h-8\",\n" +
  "                onClick: () => lunarApplyLanguage(\"en\"),\n" +
  "                size: \"sm\",\n" +
  "                variant: i18n.language === \"ru\" ? \"neutral\" : \"primary\",\n" +
  "                children: \"English\"\n" +
  "              }\n" +
  "            ),\n" +
  "            /* @__PURE__ */ jsxRuntimeExports.jsx(\n" +
  "              Button,\n" +
  "              {\n" +
  "                className: \"h-8\",\n" +
  "                onClick: () => lunarApplyLanguage(\"ru\"),\n" +
  "                size: \"sm\",\n" +
  "                variant: i18n.language === \"ru\" ? \"primary\" : \"neutral\",\n" +
  "                children: \"Русский\"\n" +
  "              }\n" +
  "            )\n" +
  "          ] })\n" +
  "        }\n" +
  "      )\n" +
  "    ] }),\n" +
  I_ABOUT_GROUP_FIND;


// ── 5. неймспейс appearance и для английского каталога
const APPEARANCE_EN = {"wallpaperInstall":"Use","wallpaperFavourite":"Save to favourites","wallpaperUnfavourite":"Remove from favourites","wallpaperDownload":"Download","wallpaperDownloading":"Downloading…","wallpaperApplied":"Wallpaper applied:","wallpaperSavedTo":"Saved to:","wallpaperDownloadFailed":"Could not download the wallpaper."};
const I_EN_APPEAR_FIND = "const en = {\n  account,";
const I_EN_APPEAR_REPL =
  "const en = {\n  appearance: " + JSON.stringify(APPEARANCE_EN) + ",\n  account,";

module.exports = {
  RU_JSON,
  RU_NAMES: names,
  I_RU_FIND,
  I_RU_REPL,
  I_INIT_FIND,
  I_INIT_REPL,
  I_ABOUT_HOOK_FIND,
  I_ABOUT_HOOK_REPL,
  I_ABOUT_GROUP_FIND,
  I_ABOUT_GROUP_REPL,
  I_EN_APPEAR_FIND,
  I_EN_APPEAR_REPL
};

if (require.main === module) {
  console.log("ru namespaces:", names.length, "\nru json chars:", RU_JSON.length);
  console.log("missing expected:", ["toast", "games", "instances", "marketplace", "settings", "trades"].filter((n) => !names.includes(n)));
}
