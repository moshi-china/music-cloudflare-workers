var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/util.ts
function formatTime(seconds) {
  const total = Number(seconds);
  if (!Number.isFinite(total) || total < 0) return "[00:00.00]";
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = rest.toFixed(2).padStart(5, "0");
  return `[${mm}:${ss}]`;
}
__name(formatTime, "formatTime");
function collapse(text) {
  return text.replace(/\s+/g, " ").trim();
}
__name(collapse, "collapse");
function buildLrc(meta, lines) {
  const head = `[ti:${meta.title}]
[ar:${meta.artist}]
[al:${meta.album}]
`;
  const body = lines.map((line) => `${formatTime(line.time)} ${line.text}`).join("\n");
  return body ? `${head}${body}
` : head;
}
__name(buildLrc, "buildLrc");
function decodeBase64Url(encoded) {
  try {
    const normalized = encoded.trim().replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(normalized);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const url = new TextDecoder().decode(bytes);
    return /^https?:\/\/\S+$/.test(url) ? url : null;
  } catch {
    return null;
  }
}
__name(decodeBase64Url, "decodeBase64Url");
function isRid(value) {
  return typeof value === "string" && /^\d{1,12}$/.test(value);
}
__name(isRid, "isRid");
function clampPage(value) {
  const page = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(page, 1e3);
}
__name(clampPage, "clampPage");
function safeFilename(name) {
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
  return cleaned || "music";
}
__name(safeFilename, "safeFilename");
function musicFilename(title, artist) {
  const parts = [title.trim(), artist.trim()].filter(Boolean);
  return safeFilename(parts.join(" - "));
}
__name(musicFilename, "musicFilename");
function audioExtension(url) {
  const match = url.split("?")[0].match(/\.([a-z0-9]{2,5})$/i);
  const ext = match?.[1]?.toLowerCase();
  return ext && ["mp3", "m4a", "flac", "wav", "ogg", "aac", "ape"].includes(ext) ? `.${ext}` : ".mp3";
}
__name(audioExtension, "audioExtension");
function contentDisposition(filename) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
__name(contentDisposition, "contentDisposition");

// src/higequ.ts
var BASE_URL = "https://higequ.com";
var SEARCH_URL = `${BASE_URL}/s/`;
var PLAYER_URL = `${BASE_URL}/player/`;
var BROWSER_HEADERS = {
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",
  "accept-language": "zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7",
  "cache-control": "max-age=0",
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 Edg/157.0.0.0",
  "sec-ch-ua": '"Not-A.Brand";v="99", "Microsoft Edge";v="157", "Chromium";v="157"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "document",
  "sec-fetch-mode": "navigate",
  "sec-fetch-site": "same-origin",
  "sec-fetch-user": "?1",
  "upgrade-insecure-requests": "1",
  dnt: "1"
};
var UpstreamError = class extends Error {
  static {
    __name(this, "UpstreamError");
  }
  status;
  constructor(message, status = 502) {
    super(message);
    this.name = "UpstreamError";
    this.status = status;
  }
};
async function fetchHtml(url, referer, timeoutMs = 2e4) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { ...BROWSER_HEADERS, referer },
      redirect: "follow",
      signal: controller.signal
    });
    if (!response.ok) {
      throw new UpstreamError(`\u4E0A\u6E38\u9875\u9762\u8FD4\u56DE HTTP ${response.status}`, 502);
    }
    return await response.text();
  } catch (error) {
    if (error instanceof UpstreamError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new UpstreamError(`\u8BF7\u6C42\u4E0A\u6E38\u5931\u8D25\uFF1A${reason}`, 504);
  } finally {
    clearTimeout(timer);
  }
}
__name(fetchHtml, "fetchHtml");
async function parseSearchPage(html2) {
  const results = [];
  let totalPages = 0;
  let current = null;
  let buffer = "";
  const rewriter = new HTMLRewriter().on("div.result-item", {
    element(element) {
      current = {
        rid: element.getAttribute("data-rid") ?? "",
        title: "",
        artist: "",
        album: ""
      };
      element.onEndTag(() => {
        if (current && current.rid) results.push(current);
        current = null;
      });
    }
  }).on("div.result-item .result-title", {
    element(element) {
      buffer = "";
      element.onEndTag(() => {
        if (current) current.title = collapse(buffer);
      });
    },
    text(chunk) {
      buffer += chunk.text;
    }
  }).on("div.result-item .result-artist", {
    element(element) {
      buffer = "";
      element.onEndTag(() => {
        if (current) current.artist = collapse(buffer);
      });
    },
    text(chunk) {
      buffer += chunk.text;
    }
  }).on("div.result-item .result-album", {
    element(element) {
      buffer = "";
      element.onEndTag(() => {
        if (current) current.album = collapse(buffer);
      });
    },
    text(chunk) {
      buffer += chunk.text;
    }
  }).on("#total-pages", {
    element(element) {
      buffer = "";
      element.onEndTag(() => {
        const parsed = Number.parseInt(collapse(buffer), 10);
        if (Number.isFinite(parsed)) totalPages = parsed;
      });
    },
    text(chunk) {
      buffer += chunk.text;
    }
  });
  await rewriter.transform(new Response(html2)).text();
  return { results, totalPages };
}
__name(parseSearchPage, "parseSearchPage");
function readJsonLd(html2) {
  const match = html2.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return {};
  try {
    const data = JSON.parse(match[1]);
    const root = data;
    const graph = Array.isArray(root?.["@graph"]) ? root["@graph"] : [];
    const candidates = graph.length ? graph : root ? [root] : [];
    const recording = candidates.find((node) => node?.["@type"] === "MusicRecording");
    if (!recording) return {};
    const byArtist = recording["byArtist"];
    const inAlbum = recording["inAlbum"];
    return {
      title: typeof recording["name"] === "string" ? recording["name"] : void 0,
      artist: typeof byArtist?.["name"] === "string" ? byArtist["name"] : void 0,
      album: typeof inAlbum?.["name"] === "string" ? inAlbum["name"] : void 0
    };
  } catch {
    return {};
  }
}
__name(readJsonLd, "readJsonLd");
function titleFromOgTitle(html2) {
  const match = html2.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i);
  if (!match) return null;
  const title = collapse(decodeHtmlEntities(match[1])).replace(/MP3.*$/i, "").replace(/[\s\-—_|]+$/, "").trim();
  return title || null;
}
__name(titleFromOgTitle, "titleFromOgTitle");
function decodeHtmlEntities(text) {
  return text.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
__name(decodeHtmlEntities, "decodeHtmlEntities");
async function parseTrackMeta(rid, html2) {
  let cover = null;
  const lyrics = [];
  let current = null;
  let buffer = "";
  const rewriter = new HTMLRewriter().on('meta[property="og:image"]', {
    element(element) {
      const content = element.getAttribute("content");
      if (content) cover = decodeHtmlEntities(content);
    }
  }).on("div.lyric-line", {
    element(element) {
      const rawTime = Number(element.getAttribute("data-time") ?? "0");
      current = { time: Number.isFinite(rawTime) ? rawTime : 0, text: "" };
      buffer = "";
      element.onEndTag(() => {
        if (!current) return;
        current.text = collapse(buffer);
        lyrics.push(current);
        current = null;
      });
    },
    text(chunk) {
      buffer += chunk.text;
    }
  });
  await rewriter.transform(new Response(html2)).text();
  const jsonLd = readJsonLd(html2);
  const meta = {
    title: jsonLd.title ?? titleFromOgTitle(html2) ?? "",
    artist: jsonLd.artist ?? "",
    album: jsonLd.album ?? ""
  };
  const encoded = html2.match(/encodedUrl\s*=\s*["']([^"']+)["']/i)?.[1] ?? null;
  const audioUrl = encoded ? decodeBase64Url(encoded) : null;
  return {
    rid,
    title: meta.title,
    artist: meta.artist,
    album: meta.album,
    cover,
    audioUrl,
    playerUrl: `${PLAYER_URL}${rid}/`,
    lyrics,
    lrc: buildLrc(meta, lyrics)
  };
}
__name(parseTrackMeta, "parseTrackMeta");
async function searchTracks(keyword, page = 1) {
  const encoded = encodeURIComponent(keyword);
  const path = page > 1 ? `${encoded}/${page}/` : `${encoded}/`;
  const html2 = await fetchHtml(`${SEARCH_URL}${path}`, BASE_URL);
  return parseSearchPage(html2);
}
__name(searchTracks, "searchTracks");
async function fetchTrack(rid) {
  const playerUrl = `${PLAYER_URL}${rid}/`;
  const html2 = await fetchHtml(playerUrl, BASE_URL);
  return parseTrackMeta(rid, html2);
}
__name(fetchTrack, "fetchTrack");

// src/page.ts
var PAGE = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hi\u6B4C\u66F2 \xB7 Cloudflare Worker</title>
<style>
  :root {
    color-scheme: dark;
    --bg: #0b1020;
    --card: #141b2f;
    --line: #253052;
    --text: #e8edf7;
    --dim: #94a3bd;
    --brand: #5b8cff;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    padding: 32px 16px 64px;
    font: 15px/1.6 "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
    color: var(--text);
    background: radial-gradient(1200px 600px at 50% -10%, #1b2750 0%, var(--bg) 55%) fixed;
  }
  main { width: min(880px, 100%); margin: 0 auto; }
  h1 { margin: 0 0 4px; font-size: 28px; letter-spacing: .5px; }
  .sub { margin: 0 0 24px; color: var(--dim); font-size: 13px; }
  form { display: flex; gap: 8px; }
  input {
    flex: 1; min-width: 0; padding: 12px 14px; border-radius: 10px;
    border: 1px solid var(--line); background: var(--card); color: var(--text); font-size: 15px;
  }
  input:focus { outline: 2px solid var(--brand); outline-offset: 1px; }
  button, .btn {
    padding: 12px 18px; border-radius: 10px; border: 1px solid transparent;
    background: var(--brand); color: #fff; font-size: 15px; cursor: pointer;
    text-decoration: none; display: inline-block; white-space: nowrap;
  }
  button:hover, .btn:hover { filter: brightness(1.1); }
  .btn.ghost { background: transparent; border-color: var(--line); color: var(--text); }
  .status { min-height: 22px; margin: 14px 2px 6px; color: var(--dim); font-size: 13px; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .result {
    display: flex; justify-content: space-between; align-items: center; gap: 12px;
    padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px;
    background: var(--card); cursor: pointer;
  }
  .result:hover { border-color: var(--brand); }
  .result b { font-weight: 600; margin-right: 10px; }
  .dim { color: var(--dim); font-size: 13px; }
  section { margin-top: 28px; padding: 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
  .track { display: flex; gap: 16px; align-items: flex-start; }
  #cover { width: 120px; height: 120px; border-radius: 12px; object-fit: cover; background: #1d2440; flex: none; }
  .meta { min-width: 0; }
  .meta h2 { margin: 0 0 4px; font-size: 20px; }
  .meta p { margin: 0 0 4px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .actions .btn { padding: 8px 14px; font-size: 13px; }
  .hint { margin: 10px 0 0; font-size: 12px; }
  audio { width: 100%; margin: 16px 0 8px; }
  .lyrics {
    max-height: 46vh; overflow: auto; margin: 0; padding: 12px 14px;
    border-radius: 10px; background: #0e1428; color: #cbd6ea;
    font: 13px/1.8 ui-monospace, Consolas, "Courier New", monospace; white-space: pre-wrap; word-break: break-word;
  }
  footer { margin-top: 28px; color: var(--dim); font-size: 12px; text-align: center; }
  a { color: var(--brand); }
</style>
</head>
<body>
<main>
  <h1>Hi\u6B4C\u66F2</h1>
  <p class="sub">Cloudflare Workers \u7248 \xB7 \u641C\u7D22 / \u6B4C\u8BCD / \u8BD5\u542C / \u4E0B\u8F7D \xB7 \u6570\u636E\u6765\u6E90 higequ.com</p>

  <form id="search-form" autocomplete="off">
    <input id="q" placeholder="\u8F93\u5165\u6B4C\u540D\u6216\u6B4C\u624B\uFF0C\u4F8B\u5982\uFF1A\u6674\u5929" required>
    <button type="submit">\u641C\u7D22</button>
  </form>

  <div id="status" class="status"></div>
  <ul id="results"></ul>

  <section id="player" hidden>
    <div class="track">
      <img id="cover" alt="\u4E13\u8F91\u5C01\u9762" referrerpolicy="no-referrer">
      <div class="meta">
        <h2 id="title">\u2014</h2>
        <p id="artist" class="dim"></p>
        <p id="album" class="dim"></p>
        <div class="actions">
          <a id="dl-mp3" class="btn" href="#">\u4E0B\u8F7D\u97F3\u9891\uFF08\u6539\u540D\uFF09</a>
          <a id="direct-mp3" class="btn ghost" href="#" target="_blank" rel="noreferrer noopener">\u76F4\u94FE\uFF08\u6700\u5FEB\uFF09</a>
          <a id="dl-lrc" class="btn ghost" href="#">\u4E0B\u8F7D\u6B4C\u8BCD .lrc</a>
          <a id="open-json" class="btn ghost" href="#" target="_blank" rel="noreferrer">JSON</a>
        </div>
        <p class="dim hint">\u8BD5\u542C\u76F4\u8FDE CDN\uFF1B\u4E0B\u8F7D\u7ECF Worker \u6539\u540D\uFF08\u591A\u4E00\u8DF3\uFF09\uFF0C\u8FFD\u6C42\u901F\u5EA6\u5C31\u7528\u300C\u76F4\u94FE\u300D\u3002</p>
      </div>
    </div>
    <audio id="audio" controls preload="none"></audio>
    <pre id="lyrics" class="lyrics"></pre>
  </section>

  <footer>
    \u63A5\u53E3\uFF1A/api/search \xB7 /api/song/:rid \xB7 /api/lyrics/:rid \xB7 /api/audio/:rid
  </footer>
</main>

<script>
(function () {
  var form = document.getElementById('search-form');
  var input = document.getElementById('q');
  var statusEl = document.getElementById('status');
  var resultsEl = document.getElementById('results');
  var playerEl = document.getElementById('player');
  var lyricsEl = document.getElementById('lyrics');
  var audioEl = document.getElementById('audio');

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function setStatus(text) { statusEl.textContent = text || ''; }

  async function doSearch(keyword, page) {
    setStatus('\u641C\u7D22\u4E2D\u2026');
    resultsEl.innerHTML = '';
    try {
      var res = await fetch('/api/search?q=' + encodeURIComponent(keyword) + '&page=' + (page || 1));
      var data = await res.json();
      if (!res.ok) throw new Error(data.error ? data.error.message : '\u641C\u7D22\u5931\u8D25');
      if (!data.results || !data.results.length) { setStatus('\u6CA1\u6709\u627E\u5230\u7ED3\u679C'); return; }
      setStatus('\u5171 ' + data.totalPages + ' \u9875 \xB7 \u672C\u9875 ' + data.results.length + ' \u9996');
      resultsEl.innerHTML = data.results.map(function (item) {
        return '<li class="result" data-rid="' + esc(item.rid) + '">' +
          '<span><b>' + esc(item.title) + '</b><span class="dim">' + esc(item.artist) + '</span></span>' +
          '<span class="dim">' + esc(item.album) + '</span></li>';
      }).join('');
    } catch (err) {
      setStatus('\u51FA\u9519\u4E86\uFF1A' + err.message);
    }
  }

  async function loadTrack(rid) {
    playerEl.hidden = false;
    lyricsEl.textContent = '\u52A0\u8F7D\u4E2D\u2026';
    try {
      var res = await fetch('/api/song/' + rid);
      var track = await res.json();
      if (!res.ok) throw new Error(track.error ? track.error.message : '\u52A0\u8F7D\u5931\u8D25');
      document.getElementById('cover').src = track.cover || '';
      document.getElementById('title').textContent = track.title || '\u672A\u77E5\u6B4C\u66F2';
      document.getElementById('artist').textContent = track.artist || '';
      document.getElementById('album').textContent = track.album || '';
      lyricsEl.textContent = track.lrc || '\u6682\u65E0\u6B4C\u8BCD';
      document.getElementById('dl-lrc').href = '/api/lyrics/' + rid + '?download=1';
      // \u4E0B\u8F7D\u8D70\u6539\u540D\u63A5\u53E3\uFF1AWorker \u6D41\u5F0F\u900F\u4F20\u5E76\u8BBE\u7F6E\u300C\u6B4C\u540D - \u6B4C\u624B.mp3\u300D
      document.getElementById('dl-mp3').href = '/api/download/' + rid;
      // \u4E0D\u60F3\u591A\u4E00\u8DF3\u5C31\u76F4\u63A5\u7528 CDN \u76F4\u94FE\uFF08\u6587\u4EF6\u540D\u7531 CDN \u51B3\u5B9A\uFF09
      document.getElementById('direct-mp3').href = track.audioUrl || '/api/audio/' + rid;
      document.getElementById('open-json').href = '/api/song/' + rid;
      // \u64AD\u653E\u76F4\u63A5\u628A audio \u6307\u5411 CDN \u76F4\u94FE\uFF0C\u7701\u6389\u4E00\u6B21 302 \u5F80\u8FD4\uFF1BRange \u7531 CDN \u539F\u751F\u652F\u6301
      audioEl.src = track.audioUrl || '/api/audio/' + rid;
      playerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      lyricsEl.textContent = '\u51FA\u9519\u4E86\uFF1A' + err.message;
    }
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var keyword = input.value.trim();
    if (!keyword) return;
    history.replaceState(null, '', '?q=' + encodeURIComponent(keyword));
    doSearch(keyword, 1);
  });

  resultsEl.addEventListener('click', function (event) {
    var row = event.target.closest('.result');
    if (!row) return;
    loadTrack(row.getAttribute('data-rid'));
  });

  var preset = new URLSearchParams(location.search).get('q');
  if (preset) { input.value = preset; doSearch(preset, 1); }
})();
<\/script>
</body>
</html>
`;
function indexHtml() {
  return PAGE;
}
__name(indexHtml, "indexHtml");

// src/index.ts
var CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "range, content-type",
  "access-control-expose-headers": "content-range, content-length, accept-ranges, content-disposition"
};
var API_ROUTES = [
  "GET /api/search?q=\u6674\u5929&page=1",
  "GET /api/song/228908",
  "GET /api/lyrics/228908[?download=1]",
  "GET /api/audio/228908",
  "GET /api/download/228908[?filename=\u81EA\u5B9A\u4E49\u540D\u5B57]"
];
var SEARCH_TTL_MS = 5 * 6e4;
var SONG_TTL_MS = 10 * 6e4;
var memoStore = /* @__PURE__ */ new Map();
function memoize(key, ttlMs, load) {
  const now = Date.now();
  const hit = memoStore.get(key);
  if (hit && hit.expiresAt > now) return hit.value;
  const value = load();
  memoStore.set(key, { expiresAt: now + ttlMs, value });
  value.catch(() => {
    if (memoStore.get(key)?.value === value) memoStore.delete(key);
  });
  if (memoStore.size > 256) {
    for (const [entryKey, entry] of memoStore) {
      if (entry.expiresAt <= now) memoStore.delete(entryKey);
    }
  }
  return value;
}
__name(memoize, "memoize");
function json(data, init = {}) {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("access-control-allow-origin", "*");
  return new Response(JSON.stringify(data, null, 2), { ...init, headers });
}
__name(json, "json");
function fail(status, message, details) {
  return json(
    { error: { status, message, ...details === void 0 ? {} : { details } } },
    { status, headers: { "cache-control": "no-store" } }
  );
}
__name(fail, "fail");
function html(body) {
  return new Response(body, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300",
      "access-control-allow-origin": "*"
    }
  });
}
__name(html, "html");
function getTrack(rid, noCache) {
  return noCache ? fetchTrack(rid) : memoize(`song:${rid}`, SONG_TTL_MS, () => fetchTrack(rid));
}
__name(getTrack, "getTrack");
async function handleSearch(url) {
  const query = (url.searchParams.get("q") ?? url.searchParams.get("keyword") ?? "").trim();
  if (!query) return fail(400, "\u7F3A\u5C11\u67E5\u8BE2\u53C2\u6570 q\uFF0C\u4F8B\u5982 /api/search?q=\u6674\u5929");
  if (query.length > 100) return fail(400, "\u67E5\u8BE2\u5173\u952E\u8BCD\u592A\u957F\u4E86\uFF08\u6700\u591A 100 \u4E2A\u5B57\u7B26\uFF09");
  const page = clampPage(url.searchParams.get("page"));
  const data = await memoize(`search:${query}:${page}`, SEARCH_TTL_MS, () => searchTracks(query, page));
  return json(
    { query, page, totalPages: data.totalPages, count: data.results.length, results: data.results },
    { headers: { "cache-control": "public, max-age=300" } }
  );
}
__name(handleSearch, "handleSearch");
async function handleSong(url, rid) {
  const noCache = url.searchParams.get("nocache") === "1";
  const track = await getTrack(rid, noCache);
  return json(track, { headers: { "cache-control": noCache ? "no-store" : "public, max-age=600" } });
}
__name(handleSong, "handleSong");
async function handleLyrics(url, rid) {
  const track = await getTrack(rid, url.searchParams.get("nocache") === "1");
  const download = url.searchParams.get("download") === "1";
  const headers = new Headers({
    "content-type": "text/plain; charset=utf-8",
    "access-control-allow-origin": "*",
    "cache-control": download ? "no-store" : "public, max-age=600"
  });
  if (download) {
    const filename = `${musicFilename(track.title, track.artist) || `lyrics-${rid}`}.lrc`;
    headers.set("content-disposition", contentDisposition(filename));
  }
  return new Response(track.lrc, { headers });
}
__name(handleLyrics, "handleLyrics");
async function handleAudio(url, rid) {
  const track = await getTrack(rid, url.searchParams.get("nocache") === "1");
  if (!track.audioUrl) return fail(404, "\u8FD9\u9996\u6B4C\u66F2\u6CA1\u6709\u53EF\u7528\u7684\u97F3\u9891\u5730\u5740");
  return new Response(null, {
    status: 302,
    headers: {
      location: track.audioUrl,
      // 直链带时效签名，不能被缓存复用
      "cache-control": "no-store",
      "access-control-allow-origin": "*"
    }
  });
}
__name(handleAudio, "handleAudio");
async function handleDownload(request, url, rid) {
  const track = await getTrack(rid, url.searchParams.get("nocache") === "1");
  if (!track.audioUrl) return fail(404, "\u8FD9\u9996\u6B4C\u66F2\u6CA1\u6709\u53EF\u7528\u7684\u97F3\u9891\u5730\u5740");
  const extension = audioExtension(track.audioUrl);
  const override = url.searchParams.get("filename")?.trim().replace(/\.[a-z0-9]{2,5}$/i, "");
  const display = (override ? safeFilename(override) : musicFilename(track.title, track.artist)) + extension;
  const upstreamHeaders = {
    "user-agent": BROWSER_HEADERS["user-agent"],
    referer: `${BASE_URL}/`,
    accept: "*/*"
  };
  const range = request.headers.get("range");
  if (range) upstreamHeaders.range = range;
  const upstream = await fetch(track.audioUrl, { headers: upstreamHeaders, redirect: "follow" });
  if (!upstream.ok && upstream.status !== 206) {
    return fail(502, `\u97F3\u9891\u6E90\u8FD4\u56DE HTTP ${upstream.status}`, { audioUrl: track.audioUrl });
  }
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
__name(handleDownload, "handleDownload");
var index_default = {
  async fetch(request, _env, _ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "GET") {
      return fail(405, "\u53EA\u652F\u6301 GET \u8BF7\u6C42", { allow: "GET, OPTIONS" });
    }
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (path === "/" || path === "/index.html") return html(indexHtml());
      if (path === "/health") {
        return json(
          { ok: true, service: "higequ-music-worker", upstream: BASE_URL, time: (/* @__PURE__ */ new Date()).toISOString() },
          { headers: { "cache-control": "no-store" } }
        );
      }
      if (path === "/api") {
        return json({ service: "higequ-music-worker", routes: API_ROUTES });
      }
      if (path === "/api/search") return await handleSearch(url);
      const song = path.match(/^\/api\/song\/([^/]+)$/);
      if (song) {
        if (!isRid(song[1])) return fail(400, "rid \u5FC5\u987B\u662F\u6570\u5B57\uFF0C\u4F8B\u5982 /api/song/228908");
        return await handleSong(url, song[1]);
      }
      const lyrics = path.match(/^\/api\/lyrics\/([^/]+)$/);
      if (lyrics) {
        if (!isRid(lyrics[1])) return fail(400, "rid \u5FC5\u987B\u662F\u6570\u5B57\uFF0C\u4F8B\u5982 /api/lyrics/228908");
        return await handleLyrics(url, lyrics[1]);
      }
      const audio = path.match(/^\/api\/audio\/([^/]+)$/);
      if (audio) {
        if (!isRid(audio[1])) return fail(400, "rid \u5FC5\u987B\u662F\u6570\u5B57\uFF0C\u4F8B\u5982 /api/audio/228908");
        return await handleAudio(url, audio[1]);
      }
      const download = path.match(/^\/api\/download\/([^/]+)$/);
      if (download) {
        if (!isRid(download[1])) return fail(400, "rid \u5FC5\u987B\u662F\u6570\u5B57\uFF0C\u4F8B\u5982 /api/download/228908");
        return await handleDownload(request, url, download[1]);
      }
      return fail(404, `\u6CA1\u6709\u8FD9\u4E2A\u8DEF\u7531\uFF1A${path}`, { routes: API_ROUTES });
    } catch (error) {
      if (error instanceof UpstreamError) return fail(error.status, error.message);
      const message = error instanceof Error ? error.message : String(error);
      return fail(500, `\u5185\u90E8\u9519\u8BEF\uFF1A${message}`);
    }
  }
};
export {
  index_default as default
};
//# sourceMappingURL=index.js.map
