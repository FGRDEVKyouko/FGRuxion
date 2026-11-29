// Правка J: убираем блок социальных ссылок из интерфейса.
// В бандле ссылки лежат в массиве LUNARVERSE_SOCIAL_LINKS и рендерятся через .map(...).
// Проще всего опустошить массив и вырезать сами адреса, чтобы никуда не уходила навигация.
const fs = require('fs');
const path = require('path');

const TARGET = path.join(__dirname, 'patched', 'out', 'renderer', 'assets', 'index-Hd8rcnh0.js');

const FIND = `const LUNARVERSE_SOCIAL_LINKS = [
  {
    label: "Discord",
    url: "https://discord.gg/LunarClient",
    Icon: PiDiscordStroke
  },
  {
    label: "X/Twitter",
    url: "https://x.com/LunarClient",
    Icon: PiTwitterStroke
  },
  {
    label: "YouTube",
    url: "https://www.youtube.com/@LunarClient",
    Icon: PiYoutubeStroke
  },
  {
    label: "TikTok",
    url: "https://www.tiktok.com/@lunarclient",
    Icon: PiTiktokStroke
  },
  {
    label: "Twitch",
    url: "https://www.twitch.tv/LunarClient",
    Icon: PiTwitchStroke
  }
];`;

const REPL = `const LUNARVERSE_SOCIAL_LINKS = [];`;

// Разделитель перед уже опустевшим массивом оставлять незачем.
const DASH_SEP = `jsxRuntimeExports.jsx(DropdownMenuSeparator, {}),`;

function tidySeparators(text) {
  // В карточке профиля остаётся «siteLinks … separator … пустой .map» — убираем разделитель,
  // если сразу за ним идёт рендер пустого массива соцссылок.
  const re = /(jsxRuntimeExports\.jsx\(DropdownMenuSeparator, \{\}\),\s*)(LUNARVERSE_SOCIAL_LINKS\.map\()/g;
  let n = 0;
  const out = text.replace(re, (m, _sep, tail) => { n++; return tail; });
  return { out, n };
}

function main() {
  const src = fs.readFileSync(TARGET, 'utf8');
  let out = src;
  let compacted = 0;
  if (!src.includes('const LUNARVERSE_SOCIAL_LINKS = [];')) {
    if (!src.includes(FIND)) {
      console.log('ПРОВАЛ: блок ссылок не найден');
      process.exit(1);
    }
    out = out.replace(FIND, REPL);
    console.log('ok: блок ссылок заменён на пустой массив');
  } else {
    console.log('массив уже пуст');
  }
  const tidy = tidySeparators(out);
  out = tidy.out;
  compacted = tidy.n;
  if (out !== src) fs.writeFileSync(TARGET, out, 'utf8');
  const left = ['discord.gg', 'twitch.tv', 'tiktok.com', 'youtube.com/@LunarClient', 'x.com/LunarClient'].filter((s) => out.includes(s));
  console.log('separator перед пустым списком снят: ' + compacted);
  console.log('ok: соцссылки убраны, осталось упоминаний: ' + left.length + (left.length ? ' -> ' + left.join(', ') : ''));
}

main();
