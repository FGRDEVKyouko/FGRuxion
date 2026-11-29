// Патчим FriendsService: если пакетный profiles-эндпоинт вернул пустые имена,
// добираем их по одному через users:GET /v1/users/:id (проверенный рабочий путь).
const fs = require('fs');
const path = require('path');

const TARGET = path.join(__dirname, 'patched', 'out', 'main', 'index.js');

const FIND = `      const map = /* @__PURE__ */ new Map();
      if (response.profileDetails) {
        for (const profile of response.profileDetails) {
          map.set(profile.userId, {
            name: profile.names?.username || "",
            displayName: profile.names?.combinedName || ""
          });
        }
      }
      return map;
    } catch (error) {
      this.logger.error(
        "Failed to fetch user details via profiles API",
        error
      );
      return /* @__PURE__ */ new Map();
    }`;

const REPL = `      const map = /* @__PURE__ */ new Map();
      if (response.profileDetails) {
        for (const profile of response.profileDetails) {
          map.set(profile.userId, {
            name: profile.names?.username || "",
            displayName: profile.names?.combinedName || ""
          });
        }
      }
      const unnamed = userIds.filter((id2) => {
        const hit = map.get(id2);
        return !hit || !hit.name;
      });
      if (unnamed.length > 0) {
        const rescued = await lunarUsersFallback(unnamed);
        for (const [id2, value] of rescued) {
          map.set(id2, { name: value.name, displayName: value.displayName });
        }
      }
      return map;
    } catch (error) {
      this.logger.error(
        "Failed to fetch user details via profiles API",
        error
      );
      const rescued = await lunarUsersFallback(userIds);
      return new Map(rescued);
    }`;

const HELPER = `const lunarUserNameCache = /* @__PURE__ */ new Map();
async function lunarUsersFallback(ids) {
  const out = /* @__PURE__ */ new Map();
  const list = Array.isArray(ids) ? ids.filter((id2) => Number.isFinite(id2) && id2 > 0) : [];
  const missing = [];
  for (const id2 of list) {
    const hit = lunarUserNameCache.get(id2);
    if (hit) {
      out.set(id2, hit);
    } else {
      missing.push(id2);
    }
  }
  for (const chunk of batchItems(missing, 6)) {
    const settled = await Promise.all(
      chunk.map((id2) => rozod.fetchApi(usersv1.getUsersUserid, { userId: id2 }, { throwOnError: false }).catch(() => null))
    );
    for (const raw of settled) {
      if (!raw || rozod.isAnyErrorResponse(raw) || !raw.name) {
        continue;
      }
      const id2 = Number(raw.id);
      if (!Number.isFinite(id2) || id2 <= 0) {
        continue;
      }
      const value = { name: String(raw.name), displayName: String(raw.displayName || raw.name) };
      lunarUserNameCache.set(id2, value);
      out.set(id2, value);
    }
  }
  return out;
}
`;

function main() {
  const src = fs.readFileSync(TARGET, 'utf8');
  if (src.includes('lunarUsersFallback')) {
    console.log('уже пропатчено');
    return;
  }
  if (!src.includes(FIND)) {
    console.log('ПРОВАЛ: анкор не найден');
    process.exit(1);
  }
  let out = src.replace(FIND, REPL);
  out = out.replace('const LUNAR_MAX_WALL_WIDTH', `${HELPER}\nconst LUNAR_MAX_WALL_WIDTH`);
  if (!out.includes('lunarUsersFallback(unnamed)') || !out.includes('async function lunarUsersFallback')) {
    console.log('ПРОВАЛ: замена не применилась');
    process.exit(1);
  }
  fs.writeFileSync(TARGET, out, 'utf8');
  console.log('ok: имена добираются через users-эндпоинт');
}

main();
