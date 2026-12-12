import PAGE from "./page.html";
import { BASE_URL, UpstreamError, searchTracks, fetchTrack, BROWSER_HEADERS } from "./higequ.js";
import { isRid, clampPage, safeFilename, musicFilename, audioExtension, contentDisposition, buildLrc } from "./util.js";

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "range, content-type",
  "access-control-expose-headers": "content-range, content-length, accept-ranges, content-disposition"
};

const SEARCH_TTL_MS = 5 * 60000;
const SONG_TTL_MS = 10 * 60000;
const memoStore = new Map();

// 🌟 全局缓存：存搜索结果里的歌手和专辑，用于给播放页补全
const trackMetaCache = new Map();

function memoize(key, ttlMs, load) {
  const now = Date.now();
  const hit = memoStore.get(key);
  if (hit && hit.expiresAt > now) return hit.value;
  const value = load();
  memoStore.set(key, { expiresAt: now + ttlMs, value });
  value.catch(() => { if (memoStore.get(key)?.value === value) memoStore.delete(key); });
  if (memoStore.size > 256) {
    for (const [entryKey, entry] of memoStore) { if (entry.expiresAt <= now) memoStore.delete(entryKey); }
  }
  return value;
}

function json(data, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("access-control-allow-origin", "*");
  return new Response(JSON.stringify(data, null, 2), { ...init, headers });
}

function fail(status, message, details) {
  return json({ error: { status, message, ...(details === void 0 ? {} : { details }) } }, { status, headers: { "cache-control": "no-store" } });
}

function getTrack(rid, noCache) {
  return noCache ? fetchTrack(rid) : memoize(`song:${rid}`, SONG_TTL_MS, () => fetchTrack(rid));
}

async function handleSearch(url) {
  const query = (url.searchParams.get("q") ?? url.searchParams.get("keyword") ?? "").trim();
  if (!query) return fail(400, "缺少查询参数 q，例如 /api/search?q=晴天");
  if (query.length > 100) return fail(400, "查询关键词太长了");
  const page = clampPage(url.searchParams.get("page"));
  const data = await memoize(`search:${query}:${page}`, SEARCH_TTL_MS, () => searchTracks(query, page));

  // 🌟 存入全局缓存，清理 "专辑：" 前缀
  for (const item of data.results) {
    if (item.rid) {
      let cleanAlbum = item.album || "";
      cleanAlbum = cleanAlbum.replace(/^专辑[:：]\s*/, "").trim();
      trackMetaCache.set(item.rid, { artist: item.artist, album: cleanAlbum });
    }
  }

  return json({ query, page, totalPages: data.totalPages, count: data.results.length, results: data.results }, { headers: { "cache-control": "public, max-age=300" } });
}

async function handleSong(url, rid) {
  const noCache = url.searchParams.get("nocache") === "1";
  const track = await getTrack(rid, noCache);
  
  // 🌟 如果播放页解析不到，用缓存补全
  const cachedMeta = trackMetaCache.get(rid);
  if (cachedMeta) {
    let updated = false;
    if (!track.artist && cachedMeta.artist) { track.artist = cachedMeta.artist; updated = true; }
    if (!track.album && cachedMeta.album) { track.album = cachedMeta.album; updated = true; }
    
    // 重新生成包含 [al:专辑] 的歌词
    if (updated && track.lyrics && track.lyrics.length > 0) {
      track.lrc = buildLrc(track, track.lyrics);
    }
  }

  return json(track, { headers: { "cache-control": noCache ? "no-store" : "public, max-age=600" } });
}

async function handleLyrics(url, rid) {
  // 复用 handleSong 的补全逻辑，保证下载的歌词里也有专辑
  const noCache = url.searchParams.get("nocache") === "1";
  const track = await getTrack(rid, noCache);
  const cachedMeta = trackMetaCache.get(rid);
  if (cachedMeta) {
    let updated = false;
    if (!track.artist && cachedMeta.artist) { track.artist = cachedMeta.artist; updated = true; }
    if (!track.album && cachedMeta.album) { track.album = cachedMeta.album; updated = true; }
    if (updated && track.lyrics && track.lyrics.length > 0) {
      track.lrc = buildLrc(track, track.lyrics);
    }
  }

  const download = url.searchParams.get("download") === "1";
  const headers = new Headers({ "content-type": "text/plain; charset=utf-8", "access-control-allow-origin": "*", "cache-control": download ? "no-store" : "public, max-age=600" });
  if (download) headers.set("content-disposition", contentDisposition(`${musicFilename(track.title, track.artist) || `lyrics-${rid}`}.lrc`));
  return new Response(track.lrc, { headers });
}

async function handleAudio(url, rid) {
  const track = await getTrack(rid, url.searchParams.get("nocache") === "1");
  if (!track.audioUrl) return fail(404, "没有可用的音频地址");
  return new Response(null, { status: 302, headers: { location: track.audioUrl, "cache-control": "no-store", "access-control-allow-origin": "*" } });
}

async function handleDownload(request, url, rid) {
  const noCache = url.searchParams.get("nocache") === "1";
  const track = await getTrack(rid, noCache);
  
  // 🌟 同样补全信息，保证下载的文件名完整
  const cachedMeta = trackMetaCache.get(rid);
  if (cachedMeta) {
    if (!track.artist && cachedMeta.artist) track.artist = cachedMeta.artist;
    if (!track.album && cachedMeta.album) track.album = cachedMeta.album;
  }

  if (!track.audioUrl) return fail(404, "没有可用的音频地址");
  
  const extension = audioExtension(track.audioUrl);
  const override = url.searchParams.get("filename")?.trim().replace(/\.[a-z0-9]{2,5}$/i, "");
  let display = (override ? safeFilename(override) : musicFilename(track.title, track.artist)) + extension;
  if (display.length > 100) display = display.slice(0, 95) + extension;

  const upstreamHeaders = { "user-agent": BROWSER_HEADERS["user-agent"], referer: `${BASE_URL}/`, accept: "*/*" };
  const range = request.headers.get("range");
  if (range) upstreamHeaders.range = range;

  const upstream = await fetch(track.audioUrl, { headers: upstreamHeaders, redirect: "follow" });
  if (!upstream.ok && upstream.status !== 206) return fail(502, `音频源返回 HTTP ${upstream.status}`);

  const headers = new Headers();
  for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!headers.has("content-type")) headers.set("content-type", "audio/mpeg");
  headers.set("content-disposition", contentDisposition(display));
  headers.set("cache-control", "no-store");
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-expose-headers", "content-disposition, content-range, content-length");
  return new Response(upstream.body, { status: upstream.status, headers });
}

export default {
  async fetch(request, _env, _ctx) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (request.method !== "GET") return fail(405, "只支持 GET 请求");

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    try {
      if (path === "/" || path === "/index.html") {
        return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=300" } });
      }
      if (path === "/api/search") return await handleSearch(url);

      const song = path.match(/^\/api\/song\/([^/]+)$/);
      if (song && isRid(song[1])) return await handleSong(url, song[1]);

      const lyrics = path.match(/^\/api\/lyrics\/([^/]+)$/);
      if (lyrics && isRid(lyrics[1])) return await handleLyrics(url, lyrics[1]);

      const audio = path.match(/^\/api\/audio\/([^/]+)$/);
      if (audio && isRid(audio[1])) return await handleAudio(url, audio[1]);

      const download = path.match(/^\/api\/download\/([^/]+)$/);
      if (download && isRid(download[1])) return await handleDownload(request, url, download[1]);

      return fail(404, `没有这个路由：${path}`);
    } catch (error) {
      if (error instanceof UpstreamError) return fail(error.status, error.message);
      return fail(500, `内部错误：${error.message}`);
    }
  }
};
