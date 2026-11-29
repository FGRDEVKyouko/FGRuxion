'use strict';
// Патчи главного процесса Lunar: пагинация друзей и «друзья на сервере».
// Все правки идут по точным строкам из распакованного бандла; если строка не
// найдена, патч бросает ошибку, чтобы не собрать молча нерабочий архив.
const fs = require('fs');
const P = require('./patch.js');
const A = require('./asar.js');
const HM = require('./patch-h-main.js');
const HR = require('./patch-h-render.js');
const HI = require('./patch-i18n.js');
const HP = require('./patch-h-pkg.js');
const PB = require('./patch-brand.js');

const ASAR_LIVE = require('path').join(__dirname, '..', 'app', 'resources', 'app.asar');
const MAIN = 'out/main/index.js';
const RENDERER = 'out/renderer/assets/index-Hd8rcnh0.js';
const INDEX_HTML = 'out/renderer/index.html';

// ── правка A: друзья постранично ────────────────────────────────────────────
// Roblox отдаёт одним массивом не более 200 друзей; дальше список просто
// обрезан, поэтому часть друзей не видна ни в списке, ни в «играют сейчас».
const FRIENDS_OLD = `  async getFriends(userId) {
    const response = await rozod.fetchApi(
      friendsv1.getUsersUseridFriends,
      { userId },
      { throwOnError: true }
    );
    return response.data ?? [];
  }`;

const FRIENDS_NEW = `  /** Все друзья пользователя постранично; при отказе нового эндпоинта — старый список. */
  async getFriends(userId) {
    return await lunarCollectFriends(
      userId,
      async (ids) => {
        const details = await Promise.all(
          batchItems(ids, LUNAR_USERS_BATCH_SIZE).map((chunk) => rozod.fetchApi(
            usersv1.postUsers,
            { body: { userIds: chunk, excludeBannedUsers: true } },
            { throwOnError: false }
          ))
        );
        const byId = /* @__PURE__ */ new Map();
        for (const chunkResponse of details) {
          if (!chunkResponse || rozod.isAnyErrorResponse(chunkResponse)) {
            continue;
          }
          for (const user of chunkResponse.data ?? []) {
            if (user && typeof user.id === "number") {
              byId.set(user.id, user);
            }
          }
        }
        return byId;
      },
      this.logger
    );
  }`;

const CONSTS_ANCHOR = `const PRESENCE_TYPE_OFFLINE = 0;`;
const CONSTS_NEW = `const PRESENCE_TYPE_OFFLINE = 0;
const LUNAR_FRIENDS_PAGE_SIZE = 50;
const LUNAR_FRIENDS_MAX_PAGES = 40;
const LUNAR_USERS_BATCH_SIZE = 100;
const LUNAR_FRIENDS_CACHE_TTL_MS = 45 * 1e3;`;

// ── правка A2: список друзей в интерфейсе тоже постранично ──────────────────
// FriendsService кормит вкладку «Друзья» и поллер; он читал ту же одностраничную
// выборку, поэтому люди за пределами первых 200 не появлялись вообще.
const FS_ANCHOR = `  async getFriends(userId) {
    try {
      const response = await rozod.fetchApi(
        friendsv1.getUsersUseridFriends,`;

const FS_NEW = `  /** Все друзья пользователя постранично, с коротким кэшем на повторные вызовы. */
  async getFriends(userId) {
    const cached = this.lunarFriendsCache?.get(userId);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.friends;
    }
    try {
      const friends = await lunarCollectFriends(
        userId,
        async (ids) => await this.fetchUserDetails(ids),
        this.logger
      );
      if (friends.length === 0) {
        return friends;
      }
      if (!this.lunarFriendsCache) {
        this.lunarFriendsCache = /* @__PURE__ */ new Map();
      }
      this.lunarFriendsCache.set(userId, {
        friends,
        expiresAt: Date.now() + LUNAR_FRIENDS_CACHE_TTL_MS
      });
      return friends;
    } catch (error) {
      this.logger.error(\`Failed to get friends for user \${userId}\`, error);
      return [];
    }
  }
  /** Устаревший одностраничный вариант; оставлен как есть, но больше не вызывается. */
  async getFriendsLegacy(userId) {
    try {
      const response = await rozod.fetchApi(
        friendsv1.getUsersUseridFriends,`;

// ── правка B: кто из друзей на конкретном сервере ───────────────────────────
// Список серверов показывает только безымянные превью-аватарки: Roblox отдаёт
// лишь токены части игроков. Дописываем id тех, кого удалось опознать, и имена.
const SERVERS_OLD = `  async getGameServers(placeId, options) {
    if (options.source === "private") {`;

const SERVERS_NEW = `  async getGameServers(placeId, options) {
    const page = await this.fetchGameServers(placeId, options);
    await this.annotateServersWithFriends(page.data, placeId);
    return page;
  }
  /** Исходный запрос списка серверов, без обогащения. */
  async fetchGameServers(placeId, options) {
    if (options.source === "private") {`;

// Хвост метода: оба возврата шли через normalizeServerPage — их не трогаем,
// они остаются внутри fetchGameServers. Дальше добавляем сам метод обогащения.
const ANNOTATE_ANCHOR = `  /**
   * Normalizes a Roblox server page response into app server page shape.`;

const ANNOTATE_NEW = `  /**
   * Отмечает в списке серверов тех, кто из друзей пользователя там играет.
   *
   * Roblox отдаёт в превью сервера либо токены без имён, либо первые несколько
   * игроков, поэтому совпадение ищем по двум признакам: точный id сервера из
   * присутствия друга и пересечение опознанных id игроков.
   *
   * @param servers Нормализованные серверы одной страницы.
   * @param placeId Идентификатор места, к которому относится запрос.
   */
  async annotateServersWithFriends(servers, placeId) {
    if (!Array.isArray(servers) || servers.length === 0) {
      return;
    }
    let userId;
    try {
      userId = this.authService.getCurrentUserId();
    } catch (error) {
      userId = null;
    }
    if (!userId) {
      return;
    }
    let playing;
    try {
      playing = await this.getFriendsPlaying(userId);
    } catch (error) {
      playing = null;
    }
    if (!Array.isArray(playing) || playing.length === 0) {
      return;
    }
    const relevant = (playing ?? []).filter(
      (entry) => entry?.presence && (entry.presence.rootPlaceId === placeId || entry.presence.placeId === placeId)
    );
    if (relevant.length === 0) {
      return;
    }
    const byJobId = /* @__PURE__ */ new Map();
    for (const entry of relevant) {
      const jobId = entry.presence.gameId;
      if (typeof jobId === "string" && jobId !== "") {
        if (!byJobId.has(jobId)) {
          byJobId.set(jobId, []);
        }
        byJobId.get(jobId).push(entry);
      }
    }
    const friendIds = /* @__PURE__ */ new Set(
      relevant.map((entry) => entry.friend.id).filter((id2) => typeof id2 === "number")
    );
    let knownIds = /* @__PURE__ */ new Map();
    if (friendIds.size > 0) {
      try {
        const thumbnails = await this.authService.getAvatarHeadshots({
          userIds: [...friendIds],
          size: "150x150",
          includeProfileFrame: false
        });
        knownIds = thumbnails ?? new Map();
      } catch (error) {
        this.logger.warn("Failed to load friend avatars for server list", error);
        knownIds = new Map();
      }
    }
    for (const server of servers) {
      const matched = [];
      const seen = /* @__PURE__ */ new Set();
      for (const entry of byJobId.get(server.id) ?? []) {
        const id2 = entry.friend.id;
        if (seen.has(id2)) {
          continue;
        }
        seen.add(id2);
        matched.push(friendOnServer(entry, knownIds.get(id2)));
      }
      for (const player of server.previewPlayers ?? []) {
        const id2 = Number(player?.id);
        if (!Number.isFinite(id2) || !friendIds.has(id2) || seen.has(id2)) {
          continue;
        }
        seen.add(id2);
        matched.push(friendOnServerById(id2, player, knownIds.get(id2)));
      }
      if (matched.length > 0) {
        server.friendsHere = matched;
      }
    }
  }
  /**
   * Normalizes a Roblox server page response into app server page shape.`;

// Вспомогательные функции кладём рядом с прочими хелперами запуска.
// ── общий постраничный сборщик ──────────────────────────────────────────────
// Эндпоинт friends/find у Roblox помечен экспериментальным и может отказать
// («Invalid parameters»). Поэтому: сначала пробуем его с допустимым набором
// параметров, а при отказе честно возвращаемся к одностраничному списку —
// лучше 200 друзей, чем пустой список.
const PAGED_ANCHOR = `function batchItems(items2, batchSize) {`;
const PAGED_NEW = `/**
 * Собирает все страницы друзей, при отказе нового эндпоинта отдаёт старый список.
 *
 * @param userId Чей список друзей нужен.
 * @param onNames Как добрать имена по набору id (может вернуть пустую карту).
 * @param logger Куда сообщить о причинах отката.
 * @returns Массив друзей в привычной форме.
 */
async function lunarCollectFriends(userId, onNames, logger) {
  const seen = /* @__PURE__ */ new Set();
  const ids = [];
  const verified = /* @__PURE__ */ new Map();
  let cursor;
  let paged = true;
  for (let page = 0; page < LUNAR_FRIENDS_MAX_PAGES; page++) {
    const params = { userId, userSort: 2, findFriendsType: 0, limit: LUNAR_FRIENDS_PAGE_SIZE };
    if (cursor) {
      params.cursor = cursor;
    }
    let response;
    try {
      response = await rozod.fetchApi(
        friendsv1.getUsersUseridFriendsFind,
        params,
        { throwOnError: true }
      );
    } catch (error) {
      if (page === 0) {
        logger?.warn?.("friends/find rejected, falling back to single-page list", error);
        paged = false;
        break;
      }
      logger?.warn?.("friends/find stopped mid-list", error);
      break;
    }
    if (!response || rozod.isAnyErrorResponse(response)) {
      if (page === 0) {
        paged = false;
        break;
      }
      break;
    }
    const items = response.PageItems ?? response.pageItems ?? [];
    for (const item of items) {
      const id2 = Number(item?.id);
      if (!Number.isFinite(id2) || id2 <= 0 || seen.has(id2)) {
        continue;
      }
      seen.add(id2);
      ids.push(id2);
      verified.set(id2, item?.hasVerifiedBadge === true);
    }
    const next = response.NextCursor ?? response.nextCursor;
    const more = response.HasMore ?? response.hasMore;
    if (more === false || typeof next !== "string" || next === "" || next === cursor) {
      break;
    }
    cursor = next;
  }
  if (!paged) {
    const legacy = await rozod.fetchApi(
      friendsv1.getUsersUseridFriends,
      { userId },
      { throwOnError: true }
    );
    return legacy?.data ?? [];
  }
  const names = ids.length > 0 ? await onNames(ids) : /* @__PURE__ */ new Map();
  return ids.map((id2) => {
    const details = names?.get(id2);
    const name = details?.name || "";
    return {
      id: id2,
      name,
      displayName: details?.displayName || name,
      hasVerifiedBadge: details?.hasVerifiedBadge ?? verified.get(id2) ?? false,
      isOnline: false,
      isDeleted: false,
      description: "",
      created: "",
      externalAppDisplayName: void 0,
      presenceType: 0,
      friendFrequentScore: 0,
      friendFrequentRank: 0
    };
  });
}
function batchItems(items2, batchSize) {`;

const HELPERS_ANCHOR = `function buildPlaceLauncherUrl(options) {`;
const HELPERS_NEW = `function friendOnServer(entry, avatarUrl) {
  return {
    id: entry.friend.id ?? null,
    name: entry.friend.name ?? "",
    displayName: entry.friend.displayName ?? entry.friend.name ?? "",
    avatarUrl: typeof avatarUrl === "string" ? avatarUrl : void 0
  };
}
function friendOnServerById(id2, player, avatarUrl) {
  return {
    id: id2,
    name: player?.name ?? "",
    displayName: player?.displayName ?? player?.name ?? "",
    avatarUrl: typeof avatarUrl === "string" ? avatarUrl : void 0
  };
}
function buildPlaceLauncherUrl(options) {`;

// ── правка C (renderer): сначала «зайти к другу», потом конкретный сервер ───
// При клике на друга в списке Lunar всегда отправлял запрос в конкретный
// сервер (RequestGameJob). Если друг успел сменить сервер, или он закрытый,
// или полный, запуск падал, хотя Roblox умеет сам доводить до игрока
// (RequestFollowUser).
const LAUNCH_OLD = `const buildLaunchOptions = (target, placeId) => {
  if (target.gameInstanceId) {
    return {
      type: "gameJob",
      placeId,
      gameInstanceId: target.gameInstanceId
    };
  }`;

const LAUNCH_NEW = `const buildLaunchOptions = (target, placeId) => {
  if (target.followUserId && target.gameInstanceId) {
    return {
      type: "followUser",
      placeId,
      userId: target.followUserId
    };
  }
  if (target.gameInstanceId) {
    return {
      type: "gameJob",
      placeId,
      gameInstanceId: target.gameInstanceId
    };
  }`;

// ── правка D (renderer): строка «Друзья здесь» в карточке сервера ───────────
const PREVIEW_OLD = `const ServerBrowserPlayerPreview = ({
  serverId,
  previewPlayers,
  previewPlayerTokens,
  playerAvatars,
  playerTokenAvatars
}) => {`;

const PREVIEW_NEW = `const ServerBrowserFriendsHere = ({ friends }) => {
  if (!Array.isArray(friends) || friends.length === 0) {
    return null;
  }
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-1 flex flex-wrap items-center gap-1.5", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-[11px] font-semibold uppercase tracking-wide text-emerald-green-11", children: "Friends here" }),
    friends.map((friend, friendIndex) => /* @__PURE__ */ jsxRuntimeExports.jsxs(
      Avatar,
      { className: "h-5 w-5 border border-space-2", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx(AvatarImage, { src: friend.avatarUrl }),
        /* @__PURE__ */ jsxRuntimeExports.jsx(
          AvatarFallback,
          { className: "bg-space-3 text-[9px] text-space-11", children: getPlayerInitial(friend.displayName || friend.name || "?") }
        )
      ] },
      friend.id ?? ("f-" + friendIndex)
    )),
    /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate text-xs text-space-11", children: friends.map((friend) => friend.displayName || friend.name).filter(Boolean).join(", ") })
  ] });
};
const ServerBrowserPlayerPreview = ({
  serverId,
  previewPlayers,
  previewPlayerTokens,
  playerAvatars,
  playerTokenAvatars,
  friendsHere
}) => {
  const hasFriendsHere = Array.isArray(friendsHere) && friendsHere.length > 0;`;

// Если на сервере есть друзья — показываем их, даже когда превью пустое.
const PREVIEW_EARLY_RETURN = `  const shownPreviewCount = hasTokenPreview ? shownPreviewPlayerTokens.length : shownPreviewPlayers.length;
  if (shownPreviewCount === 0) {
    return null;
  }`;

const PREVIEW_EARLY_RETURN_NEW = `  const shownPreviewCount = hasTokenPreview ? shownPreviewPlayerTokens.length : shownPreviewPlayers.length;
  if (shownPreviewCount === 0) {
    if (hasFriendsHere) {
      return /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-1", children: /* @__PURE__ */ jsxRuntimeExports.jsx(ServerBrowserFriendsHere, { friends: friendsHere }) });
    }
    return null;
  }
  if (!hasTokenPreview && hasFriendsHere) {
    const knownIds = new Set(friendsHere.map((friend) => friend.id));
    const others = shownPreviewPlayers.filter((player) => !knownIds.has(Number(player.id)));
    if (others.length === 0) {
      return /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "mt-1", children: /* @__PURE__ */ jsxRuntimeExports.jsx(ServerBrowserFriendsHere, { friends: friendsHere }) });
    }
  }`;

// Сам блок встраиваем в конец превью: он возвращает один контейнер.
const PREVIEW_RETURN_OLD = `  const remainingPlayers = totalPreviewCount - shownPreviewCount;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-1 flex items-center gap-1.5", children: [`;
const PREVIEW_RETURN_NEW = `  const remainingPlayers = totalPreviewCount - shownPreviewCount;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-1", children: [
    hasFriendsHere ? /* @__PURE__ */ jsxRuntimeExports.jsx(ServerBrowserFriendsHere, { friends: friendsHere }) : null,
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-1 flex items-center gap-1.5", children: [`;
const PREVIEW_RETURN_TAIL = `    remainingPlayers > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "font-mono text-space-11 text-xs", children: [
      "+",
      remainingPlayers
    ] })
  ] });
};`;
const PREVIEW_RETURN_TAIL_NEW = `    remainingPlayers > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "font-mono text-space-11 text-xs", children: [
      "+",
      remainingPlayers
    ] })
  ] })
  ] });
};`;

// ── правка F: ники игроков в превью сервера ─────────────────────────────────
// Roblox часто отдаёт только playerTokens — по ним нельзя узнать имя. Но когда
// в ответе есть players[] с id, имена известны: добираем недостающие пакетом
// users/v1 и показываем подписи. Раньше превью были безымянными аватарками.
const NAMES_HELPER_ANCHOR = `const ServerBrowserFriendsHere = ({ friends }) => {`;
const NAMES_HELPER_NEW = `const lunarPlayerNameCache = /* @__PURE__ */ new Map();
const ServerBrowserPlayerNames = ({ serverId, players, friendsHere }) => {
  const ids = reactExports.useMemo(() => {
    const known = new Set((friendsHere ?? []).map((friend) => Number(friend.id)));
    const missing = [];
    for (const player of players ?? []) {
      const id2 = Number(player?.id);
      if (!Number.isFinite(id2) || id2 <= 0 || known.has(id2)) {
        continue;
      }
      const label = (player.displayName || player.name || "").trim();
      if (label === "" || label === "Player") {
        missing.push(id2);
      }
    }
    return [...new Set(missing)];
  }, [players, friendsHere]);
  const [, forceNames] = reactExports.useState(0);
  reactExports.useEffect(() => {
    if (ids.length === 0) {
      return;
    }
    const missing = ids.filter((id2) => !lunarPlayerNameCache.has(id2));
    if (missing.length === 0) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const resolved = await window.api.games.getServerPlayerNames(missing);
        if (cancelled || !resolved) {
          return;
        }
        for (const id2 of missing) {
          const entry = resolved[id2];
          lunarPlayerNameCache.set(id2, entry?.displayName || entry?.name || "");
        }
        forceNames((n) => n + 1);
      } catch (error) {
        for (const id2 of missing) {
          lunarPlayerNameCache.set(id2, "");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ids.join(",")]);
  const labels = [];
  const seen = /* @__PURE__ */ new Set();
  for (const friend of friendsHere ?? []) {
    const label = friend.displayName || friend.name;
    if (label && !seen.has(label)) {
      seen.add(label);
      labels.push({ key: "f-" + friend.id, label, friend: true });
    }
  }
  for (const player of players ?? []) {
    const id2 = Number(player?.id);
    const raw = (player.displayName || player.name || "").trim();
    const label = raw !== "" && raw !== "Player" ? raw : lunarPlayerNameCache.get(id2) ?? "";
    if (label && !seen.has(label)) {
      seen.add(label);
      labels.push({ key: "p-" + id2, label, friend: false });
    }
  }
  if (labels.length === 0) {
    return null;
  }
  const shown = labels.slice(0, MAX_SERVER_PREVIEW_PLAYERS);
  const rest = labels.length - shown.length;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5", children: [
    shown.map((entry) => /* @__PURE__ */ jsxRuntimeExports.jsx(
      "span",
      {
        className: entry.friend ? "text-[11px] font-medium text-emerald-green-11" : "text-[11px] text-space-11",
        children: entry.label
      },
      serverId + "-" + entry.key
    )),
    rest > 0 ? /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "font-mono text-[11px] text-space-11", children: ["+", rest] }) : null
  ] });
};
const ServerBrowserFriendsHere = ({ friends }) => {`;

// Пакетный запрос имён в главном процессе: один POST users/v1 на весь список,
// а не по три тяжёлых запроса на каждого игрока из интерфейса.
const NAMES_IPC_ANCHOR = `  async getServers(_event, placeId, options) {`;
const NAMES_IPC_NEW = `  async getServerPlayerNames(_event, userIds) {
    return await this.gamesService.getServerPlayerNames(userIds);
  }
  async getServers(_event, placeId, options) {`;
const NAMES_IPC_DECOR_ANCHOR = `__decorateClass$1$([
  IpcHandler("games:getServers")
], GamesController.prototype, "getServers", 1);`;
const NAMES_IPC_DECOR_NEW = `__decorateClass$1$([
  IpcHandler("games:getServerPlayerNames")
], GamesController.prototype, "getServerPlayerNames", 1);
__decorateClass$1$([
  IpcHandler("games:getServers")
], GamesController.prototype, "getServers", 1);`;

// Реализация в GamesService: батчи по 100 и кэш на процесс.
const NAMES_SERVICE_ANCHOR = `  async annotateServersWithFriends(servers, placeId) {`;
const NAMES_SERVICE_NEW = `  /**
    * Имена и отображаемые имена игроков по их id — одним пакетом.
    *
    * Превью сервера часто приходит без имён (только токены), а интерфейс не умеет
    * запрашивать их пачкой. Здесь один POST на сто id и кэш, чтобы список
    * серверов не дёргал сеть при каждой перерисовке.
    *
    * @param userIds Идентификаторы игроков из превью серверов.
    * @returns Карта id → {name, displayName}.
    */
  async getServerPlayerNames(userIds) {
    const wanted = [...new Set((userIds ?? []).map((id2) => Number(id2)).filter((id2) => Number.isFinite(id2) && id2 > 0))].slice(0, 400);
    if (wanted.length === 0) {
      return {};
    }
    if (!this.lunarPlayerNames) {
      this.lunarPlayerNames = /* @__PURE__ */ new Map();
    }
    const cache = this.lunarPlayerNames;
    const out = {};
    const missing = [];
    for (const id2 of wanted) {
      const hit = cache.get(id2);
      if (hit !== void 0) {
        if (hit.expiresAt > Date.now()) {
          out[id2] = hit.value;
          continue;
        }
        cache.delete(id2);
      }
      missing.push(id2);
    }
    for (const chunk of batchItems(missing, 100)) {
      try {
        const response = await rozod.fetchApi(
          usersv1.postUsers,
          { body: { userIds: chunk, excludeBannedUsers: true } },
          { throwOnError: false }
        );
        if (!response || rozod.isAnyErrorResponse(response)) {
          continue;
        }
        for (const user of response.data ?? []) {
          if (!user || typeof user.id !== "number") {
            continue;
          }
          const value = {
            name: user.name ?? "",
            displayName: user.displayName ?? user.name ?? ""
          };
          out[user.id] = value;
          cache.set(user.id, { value, expiresAt: Date.now() + 30 * 60 * 1e3 });
        }
      } catch (error) {
        this.logger.warn("Failed to resolve server player names", error);
      }
    }
    return out;
  }
  async annotateServersWithFriends(servers, placeId) {`;

// Мост в интерфейсе: добавляем метод в схему preload.
const PRELOAD_NAMES_ANCHOR = `    /** Get paginated servers for a place */
    getServers: handler(),`;
const PRELOAD_NAMES_NEW = `    /** Resolve player names for server previews in one batch */
    getServerPlayerNames: handler(),
    /** Get paginated servers for a place */
    getServers: handler(),`;

// Вставляем подписи под аватарками превью.
const NAMES_RENDER_OLD = `    remainingPlayers > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "font-mono text-space-11 text-xs", children: [
      "+",
      remainingPlayers
    ] })
  ] })
  ] });
};`;
const NAMES_RENDER_NEW = `    remainingPlayers > 0 && /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "font-mono text-space-11 text-xs", children: [
      "+",
      remainingPlayers
    ] })
  ] }),
    /* @__PURE__ */ jsxRuntimeExports.jsx(ServerBrowserPlayerNames, { serverId, players: shownPreviewPlayers, friendsHere })
  ] });
};`;

// Передаём поле в компонент из карточки сервера.
const ITEM_OLD = `        /* @__PURE__ */ jsxRuntimeExports.jsx(
          ServerBrowserPlayerPreview,
          {
            playerAvatars,
            playerTokenAvatars,
            previewPlayers: server.previewPlayers ?? [],
            previewPlayerTokens: server.previewPlayerTokens ?? [],
            serverId: server.id
          }
        )`;
const ITEM_NEW = `        /* @__PURE__ */ jsxRuntimeExports.jsx(
          ServerBrowserPlayerPreview,
          {
            playerAvatars,
            playerTokenAvatars,
            previewPlayers: server.previewPlayers ?? [],
            previewPlayerTokens: server.previewPlayerTokens ?? [],
            friendsHere: server.friendsHere ?? [],
            serverId: server.id
          }
        )`;

// ── правка E: опрос присутствия каждый тик ──────────────────────────────────
// Друг, которого кэш считал офлайн, опрашивался только каждый шестой тик.
// При живом сокете интервал Presence = 5 минут, то есть до получаса он
// числился «не в игре», хотя давно зашёл.
const TICK_OLD = `const OFFLINE_TICK_RATIO = 6;`;
const TICK_NEW = `const OFFLINE_TICK_RATIO = 1;`;

// ── правка G (renderer): панель друзей справа — игра → сервер → друзья ──────
// Раньше панель показывала плоский список: у каждого друга имя и название игры,
// а зелёная кнопка открывала диалог выбора сервера. Теперь друзья, играющие в
// одну игру, собраны под её заголовком; те, кто на одном сервере — отдельной
// веткой; кнопка запускает игру и доводит до друга (quickLaunch → followUser).
const G_PANEL_HOOK_OLD = `  const { overlay, socialContext, chatContext } = useAppContext();
  const navigate = useNavigate();`;
const G_PANEL_HOOK_NEW = `  const { overlay, socialContext, chatContext } = useAppContext();
  const { quickLaunch, launchingUniverseId } = useQuickLaunch();
  const navigate = useNavigate();`;

const G_ORDERED_OLD = `  const ordered = reactExports.useMemo(
    () => [
      ...groups.inGame,
      ...groups.inStudio,
      ...groups.online,
      ...groups.offline
    ],
    [groups]
  );`;
const G_ORDERED_NEW = `  const ordered = reactExports.useMemo(
    () => [
      ...groups.inStudio,
      ...groups.online,
      ...groups.offline
    ],
    [groups]
  );
  const gameTree = reactExports.useMemo(
    () => buildFriendsGameTree(groups.inGame, gamesByUniverseId),
    [groups, gamesByUniverseId]
  );
  const joinFriendNow = (target) => {
    if (!target) {
      return;
    }
    quickLaunch(target).catch(() => overlay.openGameLaunch(target));
  };`;

const G_TOTAL_OLD = `  const totalFriends = ordered.length;`;
const G_TOTAL_NEW = `  const totalFriends = ordered.length + groups.inGame.length;`;

// Плоский список остаётся для всех, кто не в игре; играющие уходят в дерево.
const G_MAP_OLD = `          )) : ordered.map((entry) => {`;
const G_MAP_NEW = `          )) : /* @__PURE__ */ jsxRuntimeExports.jsxs(jsxRuntimeExports.Fragment, { children: [
          gameTree.map((group) => /* @__PURE__ */ jsxRuntimeExports.jsx(
            HomeFriendGameGroup,
            {
              group,
              avatars,
              launchingUniverseId,
              onJoin: joinFriendNow,
              onOpenProfile: (userId) => handleOpenProfile(userId),
              onRemove: (userId, displayName) => setPendingRemoval({ displayName, userId })
            },
            group.key
          )),
          ordered.map((entry) => {`;

const G_MAP_TAIL_OLD = `          }),
          !showSkeletons && totalFriends === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsx(AddFriendRow, {}) : null`;
const G_MAP_TAIL_NEW = `          })
          ] }),
          !showSkeletons && totalFriends === 0 ? /* @__PURE__ */ jsxRuntimeExports.jsx(AddFriendRow, {}) : null`;

// Дерево: игра → серверы → друзья. Вставляем перед панелью.
const G_TREE_ANCHOR = `const HomeFriendsPanel = ({`;
const G_TREE_NEW = `const buildFriendsGameTree = (inGame, gamesByUniverseId) => {
  const byUniverse = /* @__PURE__ */ new Map();
  for (const entry of inGame) {
    const universeId = entry.presence?.universeId ?? null;
    const key = universeId != null ? "u-" + universeId : "p-" + (entry.presence?.placeId ?? entry.presence?.lastLocation ?? entry.friend.id);
    if (!byUniverse.has(key)) {
      const game = universeId != null ? gamesByUniverseId?.[universeId] : void 0;
      byUniverse.set(key, {
        key,
        universeId,
        name: game?.name || entry.presence?.lastLocation?.trim() || "Unknown game",
        thumbnailUrl: game?.thumbnailUrl ?? null,
        entries: []
      });
    }
    byUniverse.get(key).entries.push(entry);
  }
  const groups = [...byUniverse.values()];
  groups.sort((a2, b) => b.entries.length - a2.entries.length || a2.name.localeCompare(b.name));
  for (const group of groups) {
    const byJob = /* @__PURE__ */ new Map();
    for (const entry of group.entries) {
      const jobId = entry.presence?.gameId;
      const jobKey = typeof jobId === "string" && jobId !== "" ? jobId : "solo-" + entry.friend.id;
      if (!byJob.has(jobKey)) {
        byJob.set(jobKey, { key: group.key + "|" + jobKey, jobId: typeof jobId === "string" && jobId !== "" ? jobId : null, entries: [] });
      }
      byJob.get(jobKey).entries.push(entry);
    }
    group.servers = [...byJob.values()].sort((a2, b) => b.entries.length - a2.entries.length);
    group.joinTarget = friendJoinTarget(group.entries[0], group.name);
  }
  return groups;
};
const friendJoinTarget = (entry, gameName) => {
  const presence = entry?.presence;
  const rootPlaceId = presence?.rootPlaceId ?? presence?.placeId ?? null;
  const universeId = presence?.universeId ?? null;
  if (rootPlaceId == null || universeId == null) {
    return null;
  }
  return {
    universeId: String(universeId),
    placeId: rootPlaceId,
    name: gameName ?? presence?.lastLocation ?? "Game",
    gameInstanceId: presence?.gameId ?? void 0,
    followUserId: entry.friend.id
  };
};
const HomeFriendMiniRow = ({ entry, avatarUrl, onJoin, onOpenProfile, busy }) => {
  const target = friendJoinTarget(entry, entry.presence?.lastLocation);
  const location = entry.presence?.lastLocation?.trim();
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "group flex items-center gap-2 rounded-md px-2 py-1 transition-colors hover:bg-space-2", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs(
      "button",
      {
        className: "flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left",
        onClick: () => onOpenProfile(entry.friend.id),
        type: "button",
        children: [
          /* @__PURE__ */ jsxRuntimeExports.jsxs(Avatar, { className: "size-6 shrink-0 rounded-md", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx(AvatarImage, { alt: entry.friend.displayName, src: avatarUrl }),
            /* @__PURE__ */ jsxRuntimeExports.jsx(AvatarFallback, { className: "rounded-md text-[9px] text-space-11", children: getInitials$1(entry.friend.displayName || entry.friend.name) })
          ] }),
          /* @__PURE__ */ jsxRuntimeExports.jsxs("span", { className: "min-w-0 flex-1", children: [
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "block truncate font-medium text-xs text-space-12", title: entry.friend.displayName, children: entry.friend.displayName }),
            /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "block truncate text-[10px] text-space-10", title: "@" + entry.friend.name, children: "@" + entry.friend.name }),
            location ? /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "block truncate text-[10px] text-space-9", title: location, children: location }) : null
          ] })
        ]
      }
    ),
    target ? /* @__PURE__ */ jsxRuntimeExports.jsx(
      "button",
      {
        "aria-label": "Join " + entry.friend.displayName,
        className: cn$1(
          "flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full bg-emerald-green-9 text-success-foreground transition-opacity",
          busy ? "opacity-40" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        ),
        disabled: busy,
        onClick: () => onJoin(target),
        type: "button",
        children: /* @__PURE__ */ jsxRuntimeExports.jsx(PiPlayBigStroke, { className: "size-3" })
      }
    ) : null
  ] });
};
const HomeFriendGameGroup = ({ group, avatars, launchingUniverseId, onJoin, onOpenProfile }) => {
  const busy = launchingUniverseId != null && group.universeId != null && launchingUniverseId === group.universeId;
  const multi = group.entries.length > 1;
  return /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "mt-1 rounded-md border border-space-a3 bg-space-a2 px-2 py-1.5", children: [
    /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-2", children: [
      group.thumbnailUrl ? /* @__PURE__ */ jsxRuntimeExports.jsx("img", { alt: "", className: "size-6 shrink-0 rounded", src: group.thumbnailUrl }) : /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "size-6 shrink-0 rounded bg-space-3" }),
      /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "min-w-0 flex-1", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "truncate font-semibold text-xs text-space-12", title: group.entries.map((entry) => entry.friend.displayName).join(", "), children: group.entries.map((entry) => entry.friend.displayName).join(", ") }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("div", { className: "truncate text-[10px] text-space-10", title: group.name, children: group.name })
      ] }),
      group.joinTarget ? /* @__PURE__ */ jsxRuntimeExports.jsx(
        "button",
        {
          "aria-label": "Join " + group.name,
          className: "flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full bg-emerald-green-9 text-success-foreground shadow-[0_0_10px_var(--color-emerald-green-a5)] transition-opacity hover:opacity-90",
          disabled: busy,
          onClick: () => onJoin(group.joinTarget),
          type: "button",
          children: /* @__PURE__ */ jsxRuntimeExports.jsx(PiPlayBigStroke, { className: "size-3" })
        }
      ) : null
    ] }),
    group.servers.map((server) => /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: cn$1("mt-1", multi ? "border-space-a3 border-l pl-2 ml-2" : ""), children: [
      multi && server.jobId ? /* @__PURE__ */ jsxRuntimeExports.jsxs("div", { className: "flex items-center gap-1.5 py-0.5", children: [
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "text-[10px] font-semibold uppercase tracking-wide text-emerald-green-11", children: server.entries.length > 1 ? "Same server" : "Server" }),
        /* @__PURE__ */ jsxRuntimeExports.jsx("span", { className: "truncate font-mono text-[10px] text-space-9", title: server.jobId, children: server.jobId.slice(0, 8) })
      ] }) : null,
      server.entries.map((entry) => /* @__PURE__ */ jsxRuntimeExports.jsx(
        HomeFriendMiniRow,
        {
          entry,
          avatarUrl: avatars[entry.friend.id],
          busy,
          onJoin,
          onOpenProfile
        },
        entry.friend.id
      ))
    ] }, server.key))
  ] });
};
const HomeFriendsPanel = ({`;

function replaceOnce(src, find, replacement, label) {
  const first = src.indexOf(find);
  if (first < 0) {
    throw new Error('патч «' + label + '»: исходный фрагмент не найден');
  }
  if (src.indexOf(find, first + 1) >= 0) {
    throw new Error('патч «' + label + '»: фрагмент встречается больше одного раза');
  }
  return src.slice(0, first) + replacement + src.slice(first + find.length);
}

function patchMain(src) {
  let out = src;
  if (out.includes(TICK_OLD)) {
    out = replaceOnce(out, TICK_OLD, TICK_NEW, 'E: опрос присутствия каждый тик');
  } else if (!out.includes(TICK_NEW)) {
    throw new Error('патч «E»: OFFLINE_TICK_RATIO не найден ни в одном виде');
  }
  out = replaceOnce(out, PAGED_ANCHOR, PAGED_NEW, 'A0: общий постраничный сборщик');
  out = replaceOnce(out, FRIENDS_OLD, FRIENDS_NEW, 'A: пагинация друзей');
  out = replaceOnce(out, CONSTS_ANCHOR, CONSTS_NEW, 'A: константы пагинации');
  out = replaceOnce(out, FS_ANCHOR, FS_NEW, 'A2: список друзей постранично');
  out = replaceOnce(out, SERVERS_OLD, SERVERS_NEW, 'B: обёртка списка серверов');
  out = replaceOnce(out, ANNOTATE_ANCHOR, ANNOTATE_NEW, 'B: метод обогащения');
  out = replaceOnce(out, HELPERS_ANCHOR, HELPERS_NEW, 'B: вспомогательные функции');
  out = replaceOnce(out, NAMES_SERVICE_ANCHOR, NAMES_SERVICE_NEW, 'F: пакет имён в сервисе');
  out = replaceOnce(out, NAMES_IPC_ANCHOR, NAMES_IPC_NEW, 'F: метод контроллера');
  out = replaceOnce(out, NAMES_IPC_DECOR_ANCHOR, NAMES_IPC_DECOR_NEW, 'F: канал games:getServerPlayerNames');
  // ── правка H: цвета, фон, Wallpaper Engine ──
  const H_CLASSES_FINAL = replaceOnce(HM.H_CLASSES, HP.H_ITEMS_FIND, HP.H_PKG_HELPERS + HP.H_FOLDER_HELPERS + HP.H_ITEMS_REPL, 'H: сцены .pkg + папка + локальный WE (items)');
  let H_SERVICE_FINAL = replaceOnce(HM.H_SERVICE, HP.H_ADOPT_FIND, HP.H_ADOPT_REPL, 'H: adoptWallpaperEngine для сцен');
  H_SERVICE_FINAL = replaceOnce(H_SERVICE_FINAL, HP.H_FOLDER_SVC_FIND, HP.H_FOLDER_SVC_REPL, 'H: сервис папки обоев');
  H_SERVICE_FINAL = replaceOnce(H_SERVICE_FINAL, HP.H_FOLDER_CTRL_FIND, HP.H_FOLDER_CTRL_REPL, 'H: контроллер папки обоев');
  H_SERVICE_FINAL = replaceOnce(H_SERVICE_FINAL, HP.H_FOLDER_DECOR_FIND, HP.H_FOLDER_DECOR_REPL, 'H: декораторы папки обоев');
  H_SERVICE_FINAL = replaceOnce(H_SERVICE_FINAL, HP.H_FOLDER_PREVIEW_FIND, HP.H_FOLDER_PREVIEW_REPL, 'H: превью папки обоев');
  out = replaceOnce(out, HM.H_CLASS_ANCHOR, H_CLASSES_FINAL + HM.H_CLASS_ANCHOR, 'H: классы настроек оформления');
  out = replaceOnce(out, HM.H_DEFAULTS_FIND, HM.H_DEFAULTS_REPL, 'H: дефолты оформления');
  out = replaceOnce(out, HM.H_STORE_FIND, HM.H_STORE_REPL, 'H: настройки в SettingsStore');
  out = replaceOnce(out, HM.H_SERVICE_ANCHOR, H_SERVICE_FINAL + HM.H_SERVICE_ANCHOR, 'H: сервис и контроллер оформления');
  out = replaceOnce(out, HM.H_TYPES_FIND, HM.H_TYPES_REPL, 'H: TYPES');
  out = replaceOnce(out, HM.H_BIND_FIND, HM.H_BIND_REPL, 'H: регистрация в контейнере');
  out = replaceOnce(out, HM.H_SCHEMES_FIND, HM.H_SCHEMES_REPL, 'H: привилегированная схема');
  out = replaceOnce(out, HM.H_REGISTER_FIND, HM.H_REGISTER_REPL, 'H: обработчик протокола');
  out = PB.applyBrand(out);
  return out;
}

const PRELOAD = 'out/preload/index.js';
function patchPreload(src) {
  let out = replaceOnce(src, PRELOAD_NAMES_ANCHOR, PRELOAD_NAMES_NEW, 'F: мост preload');
  out = replaceOnce(out, HM.H_PRELOAD_FIND, HM.H_PRELOAD_REPL, 'H: мост оформления');
  out = replaceOnce(out, HP.H_FOLDER_PRELOAD_FIND, HP.H_FOLDER_PRELOAD_REPL, 'H: мост папки обоев');
  out = replaceOnce(out, HM.H_PRELOAD_EVENTS_FIND, HM.H_PRELOAD_EVENTS_REPL, 'H: подписка сторожа');
  return out;
}

function patchIndexHtml(src) {
  return PB.applyBrand(src);
}

function patchRenderer(src) {
  let out = src;
  out = replaceOnce(out, LAUNCH_OLD, LAUNCH_NEW, 'C: приоритет followUser');
  out = replaceOnce(out, PREVIEW_OLD, PREVIEW_NEW, 'D: компонент «друзья здесь»');
  out = replaceOnce(out, PREVIEW_EARLY_RETURN, PREVIEW_EARLY_RETURN_NEW, 'D: пустое превью');
  out = replaceOnce(out, PREVIEW_RETURN_OLD, PREVIEW_RETURN_NEW, 'D: обёртка превью');
  out = replaceOnce(out, PREVIEW_RETURN_TAIL, PREVIEW_RETURN_TAIL_NEW, 'D: хвост превью');
  out = replaceOnce(out, ITEM_OLD, ITEM_NEW, 'D: передача поля в карточку');
  out = replaceOnce(out, NAMES_HELPER_ANCHOR, NAMES_HELPER_NEW, 'F: ники игроков');
  out = replaceOnce(out, NAMES_RENDER_OLD, NAMES_RENDER_NEW, 'F: подписи под аватарками');
  out = replaceOnce(out, G_PANEL_HOOK_OLD, G_PANEL_HOOK_NEW, 'G: quickLaunch в панели');
  out = replaceOnce(out, G_ORDERED_OLD, G_ORDERED_NEW, 'G: дерево игр');
  out = replaceOnce(out, G_TOTAL_OLD, G_TOTAL_NEW, 'G: счётчик с учётом играющих');
  out = replaceOnce(out, G_TREE_ANCHOR, G_TREE_NEW, 'G: компоненты дерева');
  out = replaceOnce(out, G_MAP_OLD, G_MAP_NEW, 'G: рендер дерева');
  out = replaceOnce(out, G_MAP_TAIL_OLD, G_MAP_TAIL_NEW, 'G: закрытие фрагмента');
  // ── правка H: слой фона и панель оформления ──
  out = replaceOnce(out, HR.H_COMPONENTS_ANCHOR, HR.H_COMPONENTS + HR.H_COMPONENTS_ANCHOR, 'H: компоненты оформления');
  out = replaceOnce(out, HR.H_APPEARANCE_TAIL_FIND, HR.H_APPEARANCE_TAIL_REPL, 'H: панель в Appearance');
  out = replaceOnce(out, HR.H_PALETTE_EFFECT_FIND, HR.H_PALETTE_EFFECT_REPL, 'H: применение палитры');
  out = replaceOnce(out, HR.H_LAYER_STATE_FIND, HR.H_LAYER_STATE_REPL, 'H: состояние слоя фона');
  out = replaceOnce(out, HR.H_LAYER_FIND, HR.H_LAYER_REPL, 'H: слой фона в разметке');
  // ── правка I: русский перевод и переключатель языка ──
  out = replaceOnce(out, HI.I_RU_FIND, HI.I_RU_REPL, 'I: каталог ru');
  out = replaceOnce(out, HI.I_EN_APPEAR_FIND, HI.I_EN_APPEAR_REPL, 'I: en appearance');
  out = replaceOnce(out, HI.I_INIT_FIND, HI.I_INIT_REPL, 'I: resources.ru и lunarApplyLanguage');
  out = replaceOnce(out, HI.I_ABOUT_HOOK_FIND, HI.I_ABOUT_HOOK_REPL, 'I: i18n в About');
  out = replaceOnce(out, HI.I_ABOUT_GROUP_FIND, HI.I_ABOUT_GROUP_REPL, 'I: переключатель языка в About');
  out = PB.applyBrand(out);
  return out;
}

module.exports = { patchMain, patchRenderer, patchPreload, patchIndexHtml, replaceOnce, MAIN, RENDERER, PRELOAD, INDEX_HTML, ASAR_LIVE };

if (require.main === module) {
  // Прогон на распакованной копии: проверка, что все фрагменты находятся.
  const base = require('path').join(__dirname, '..', 'app') + require('path').sep;
  const main = fs.readFileSync(base + MAIN, 'utf8');
  const renderer = fs.readFileSync(base + RENDERER, 'utf8');
  const preload = fs.readFileSync(base + PRELOAD, 'utf8');
  const m = patchMain(main);
  const r = patchRenderer(renderer);
  const p = patchPreload(preload);
  const html = fs.readFileSync(base + INDEX_HTML, 'utf8');
  const h = patchIndexHtml(html);
  console.log('html:', html.length, '->', h.length);
  console.log('renderer:', renderer.length, '->', r.length);
  console.log('preload:', preload.length, '->', p.length);
  const checks = [
    ['A getFriendsFind', m.includes('getUsersUseridFriendsFind')],
    ['A0 сборщик', m.includes('async function lunarCollectFriends(')],
    ['A0 откат на старый список', m.includes('paged = false;')],
    ['A0 лимит 50', m.includes('LUNAR_FRIENDS_PAGE_SIZE = 50')],
    ['A0 findFriendsType', m.includes('findFriendsType: 0')],
    ['E tick=1', m.includes('const OFFLINE_TICK_RATIO = 1;')],
    ['A константы', m.includes('LUNAR_FRIENDS_MAX_PAGES = 40')],
    ['A2 FriendsService', m.includes('this.lunarFriendsCache')],
    ['A2 legacy остался', m.includes('async getFriendsLegacy(userId)')],
    ['B annotate', m.includes('async annotateServersWithFriends(')],
    ['B fetchGameServers', m.includes('async fetchGameServers(placeId, options)')],
    ['B friendsHere', m.includes('server.friendsHere = matched')],
    ['B headshots объект', m.includes('userIds: [...friendIds]')],
    ['C followUser first', r.indexOf('if (target.followUserId && target.gameInstanceId)') < r.indexOf('if (target.gameInstanceId) {')],
    ['D компонент', r.includes('const ServerBrowserFriendsHere = ({ friends })')],
    ['D friendsHere prop', r.includes('friendsHere: server.friendsHere ?? []')],
    ['F сервис имён', m.includes('async getServerPlayerNames(userIds)')],
    ['F канал', m.includes('IpcHandler("games:getServerPlayerNames")')],
    ['F мост preload', p.includes('getServerPlayerNames: handler()')],
    ['F компонент имён', r.includes('const ServerBrowserPlayerNames = ({')],
    ['F вызов моста', r.includes('window.api.games.getServerPlayerNames(missing)')],
    ['F подписи', r.includes('jsx(ServerBrowserPlayerNames, { serverId, players: shownPreviewPlayers, friendsHere })')],
    ['G quickLaunch в панели', r.includes('const { quickLaunch, launchingUniverseId } = useQuickLaunch();')],
    ['G дерево игр', r.includes('const buildFriendsGameTree = (inGame, gamesByUniverseId)')],
    ['G ветка сервера', r.includes('"Same server"')],
    ['G мини-строка друга', r.includes('const HomeFriendMiniRow = ({ entry, avatarUrl, onJoin, onOpenProfile, busy })')],
    ['G группа игры', r.includes('const HomeFriendGameGroup = ({ group, avatars, launchingUniverseId, onJoin, onOpenProfile })')],
    ['G запуск по клику', r.includes('quickLaunch(target).catch(() => overlay.openGameLaunch(target))')],
    ['G дерево в разметке', r.includes('jsxRuntimeExports.jsx(\n            HomeFriendGameGroup,')],
    ['G плоский список без inGame', !r.includes('      ...groups.inGame,\n      ...groups.inStudio,')],
    ['H классы настроек', m.includes('class AppearanceColorsSetting extends Setting')],
    ['H лимит 4K', m.includes('LUNAR_MAX_WALL_WIDTH = 2560')],
    ['H сервис', m.includes('class LunarAppearanceService')],
    ['H сторож нагрузки', m.includes('LUNAR_GUARD_CPU_LIMIT = 82')],
    ['H тост об отключении', m.includes('Обои отключены: высокая нагрузка')],
    ['H канал getState', m.includes('IpcHandler("appearance:getState")')],
    ['H схема', m.includes('const LUNAR_WALLPAPER_SCHEME = "lunar-wallpaper"')],
    ['H схема привилегирована', m.includes('  LUNAR_WALLPAPER_SCHEME\n];')],
    ['H bind', m.includes('container2.bind(TYPES.LunarAppearanceService)')],
    ['H дефолты', m.includes('"appearance-colors": {') && m.includes('"appearance-background": {')],
    ['H store', m.includes('"appearance-background": new AppearanceBackgroundSetting(this.store)')],
    ['H мост preload', p.includes('appearance: {')],
    ['H мост onGuardChanged', p.includes('createEventSubscriber("appearance:guardChanged", callback)')],
    ['H панель', r.includes('const LunarAppearancePanel = ({')],
    ['H слой фона', r.includes('const LunarWallpaperLayer = ({ background, guard, mediaUrl })')],
    ['H палитра', r.includes('function lunarApplyPalette(colors, theme)')],
    ['H прозрачность оболочек', r.includes('function lunarApplyShellAlpha(active, opacity)')],
    ['H панель подключена', r.includes('jsxRuntimeExports.jsx(LunarAppearancePanel, {')],
    ['H слой в разметке', r.includes('jsxRuntimeExports.jsx(LunarWallpaperLayer, {')],
    ['H палитра применяется', r.includes('lunarApplyPalette(settings2["appearance-colors"], settings2.theme)')],
    ['H выбор WE', r.includes('adoptWallpaperEngine(selectedItem.id)')],
    ['H скачивание обоев', r.includes('window.api.appearance.downloadWallpaper(id)')],
    ['H карточка выбранных', r.includes('const [selected, setSelected] = reactExports.useState')],
    ['I каталог ru объявлен', r.includes('const ru = {')],
    ['I resources.ru подключён', r.includes('ru: {\n      translation: ru')],
    ['I язык из localStorage', r.includes('const initialLanguage = readStoredLanguage();')],
    ['I переключение языка', r.includes('instance.changeLanguage(next)')],
    ['I кнопки English/Русский', r.includes('children: "Русский"')],
    ['I i18n в About', r.includes('const { t: t2, i18n } = useTranslation();')],
    ['I EN appearance', r.includes('appearance: {"wallpaperInstall":"Use"')],
    ['BRAND FGRuxion в main', m.includes('FGRuxion')],
    ['BRAND Kyoukogrn в main', m.includes('by Kyoukogrn')],
    ['BRAND Lunar for Roblox нет в main', !m.includes('Lunar for Roblox')],
    ['BRAND FGRuxion в renderer', r.includes('FGRuxion')],
    ['BRAND Kyoukogrn в renderer', r.includes('by Kyoukogrn')],
    ['BRAND Lunar for Roblox нет в renderer', !r.includes('Lunar for Roblox')],
    ['BRAND Lunar Macro нет', !m.includes('Lunar Macro')],
    ['BRAND Lunar Mission Control нет', !m.includes('Lunar Mission Control')],
    ['BRAND титул html', !h.includes('Lunar for Roblox') && h.includes('FGRuxion')],
  ];
  for (const [name, ok] of checks) {
    console.log((ok ? '  ok   ' : '  ПРОВАЛ ') + name);
  }
  if (checks.some((c) => !c[1])) {
    process.exit(1);
  }
}
