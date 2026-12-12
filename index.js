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
  let cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
  // 防止文件名过长导致下载失败
  if (cleaned.length > 80) {
    cleaned = cleaned.slice(0, 80).trim();
  }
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
  const safeAscii = ascii.slice(0, 100); // 防止请求头过长
  return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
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
      throw new UpstreamError(`上游页面返回 HTTP ${response.status}`, 502);
    }
    return await response.text();
  } catch (error) {
    if (error instanceof UpstreamError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new UpstreamError(`请求上游失败：${reason}`, 504);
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
<title>音乐</title>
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
    padding: 32px 16px 80px; /* 底部预留悬浮条空间 */
    font: 15px/1.6 "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
    color: var(--text);
    background: radial-gradient(1200px 600px at 50% -10%, #1b2750 0%, var(--bg) 55%) fixed;
  }
  main { width: min(880px, 100%); margin: 0 auto; }
  h1 { margin: 0 0 18px; font-size: 26px; letter-spacing: .5px; }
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
  button:disabled { opacity: .4; cursor: not-allowed; filter: none; }
  .btn.ghost { background: transparent; border-color: var(--line); color: var(--text); }
  .status { min-height: 22px; margin: 14px 2px 6px; color: var(--dim); font-size: 13px; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  
  /* 修复超长歌名撑破布局的问题 */
  .result {
    display: flex; justify-content: space-between; align-items: center; gap: 12px;
    padding: 12px 14px; border: 1px solid var(--line); border-radius: 10px;
    background: var(--card); cursor: pointer; min-width: 0;
  }
  .result:hover { border-color: var(--brand); }
  .result .info { 
    flex: 1; min-width: 0; display: flex; align-items: baseline; overflow: hidden; white-space: nowrap; 
  }
  .result .info b { 
    font-weight: 600; margin-right: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 60%; 
  }
  .result .info .artist { 
    color: var(--dim); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40%; 
  }
  .result .right { display: flex; align-items: center; gap: 10px; flex: none; }
  .result .right .album { 
    max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dim); font-size: 13px;
  }
  
  .copy {
    flex: none; padding: 4px 10px; font-size: 12px; border-radius: 8px;
    border: 1px solid var(--line); background: transparent; color: var(--dim);
  }
  .copy:hover { color: var(--text); border-color: var(--brand); filter: none; }
  .dim { color: var(--dim); font-size: 13px; }
  
  /* 翻页悬浮条 */
  .pager {
    position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
    display: flex; align-items: center; gap: 12px;
    background: rgba(20, 27, 47, 0.85); backdrop-filter: blur(8px);
    padding: 8px 16px; border: 1px solid var(--line); border-radius: 20px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4); z-index: 100;
  }
  .pager button { padding: 6px 14px; font-size: 13px; }
  
  section { margin-top: 28px; padding: 18px; border: 1px solid var(--line); border-radius: 14px; background: var(--card); }
  .track { display: flex; gap: 16px; align-items: flex-start; }
  #cover { width: 120px; height: 120px; border-radius: 12px; object-fit: cover; background: #1d2440; flex: none; }
  .meta { min-width: 0; }
  .meta h2 { margin: 0 0 4px; font-size: 20px; }
  .meta p { margin: 0 0 4px; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .actions .btn, .actions button { padding: 8px 14px; font-size: 13px; }
  audio { width: 100%; margin: 16px 0 8px; }
  .lyrics {
    max-height: 46vh; overflow: auto; margin: 0; padding: 12px 14px;
    border-radius: 10px; background: #0e1428; color: #cbd6ea;
    font: 13px/1.8 ui-monospace, Consolas, "Courier New", monospace; white-space: pre-wrap; word-break: break-word;
  }
  a { color: var(--brand); }
</style>
</head>
<body>
<main>
  <h1>音乐</h1>

  <form id="search-form" autocomplete="off">
    <input id="q" placeholder="搜索歌曲或歌手" required>
    <button type="submit">搜索</button>
  </form>

  <div id="status" class="status"></div>
  <ul id="results"></ul>

  <!-- 翻页固定在底部 -->
  <nav id="pager" class="pager" hidden>
    <button type="button" id="prev" class="btn ghost">上一页</button>
    <span id="pageinfo" class="dim"></span>
    <button type="button" id="next" class="btn ghost">下一页</button>
  </nav>

  <section id="player" hidden>
    <div class="track">
      <img id="cover" alt="封面" referrerpolicy="no-referrer">
      <div class="meta">
        <h2 id="title">—</h2>
        <p id="artist" class="dim"></p>
        <p id="album" class="dim"></p>
        <div class="actions">
          <a id="dl-mp3" class="btn" href="#">下载音频</a>
          <a id="direct-mp3" class="btn ghost" href="#" target="_blank" rel="noreferrer noopener">直链</a>
          <a id="dl-lrc" class="btn ghost" href="#">下载歌词</a>
          <button type="button" id="copy-name" class="btn ghost">复制歌名</button>
          <button type="button" id="copy-lrc" class="btn ghost">复制歌词</button>
        </div>
      </div>
    </div>
    <audio id="audio" controls preload="none"></audio>
    <pre id="lyrics" class="lyrics"></pre>
  </section>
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
  var pagerEl = document.getElementById('pager');
  var prevBtn = document.getElementById('prev');
  var nextBtn = document.getElementById('next');
  var pageInfo = document.getElementById('pageinfo');
  var copyNameBtn = document.getElementById('copy-name');
  var copyLrcBtn = document.getElementById('copy-lrc');

  var currentTrack = null;
  var keyword = '';
  var page = 1;
  var totalPages = 0;

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function setStatus(text) { statusEl.textContent = text || ''; }

  function flash(btn, text) {
    if (btn.__timer) clearTimeout(btn.__timer);
    if (!btn.__label) btn.__label = btn.textContent;
    btn.textContent = text;
    btn.__timer = setTimeout(function () { btn.textContent = btn.__label; }, 1200);
  }

  function copyText(text) {
    return new Promise(function (resolve) {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(function () { resolve(true); }, function () { resolve(false); });
        return;
      }
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        resolve(ok);
      } catch (err) {
        resolve(false);
      }
    });
  }

  function updatePager() {
    if (!totalPages || totalPages <= 1) { pagerEl.hidden = true; return; }
    pagerEl.hidden = false;
    pageInfo.textContent = page + ' / ' + totalPages;
    prevBtn.disabled = page <= 1;
    nextBtn.disabled = page >= totalPages;
  }

  async function doSearch(q, p) {
    keyword = q;
    page = Math.max(1, Number(p) || 1);
    history.replaceState(null, '', '?q=' + encodeURIComponent(keyword) + (page > 1 ? '&page=' + page : ''));
    setStatus('搜索中…');
    resultsEl.innerHTML = '';
    pagerEl.hidden = true;
    try {
      var res = await fetch('/api/search?q=' + encodeURIComponent(q) + '&page=' + page);
      var data = await res.json();
      if (!res.ok) throw new Error(data.error ? data.error.message : '搜索失败');
      totalPages = Number(data.totalPages) || 0;
      if (!data.results || !data.results.length) {
        setStatus('没有找到结果');
        updatePager();
        return;
      }
      setStatus('共 ' + data.count + ' 首');
      
      // 调整了 HTML 结构，使截断生效
      resultsEl.innerHTML = data.results.map(function (item) {
        var label = [item.title, item.artist].filter(Boolean).join(' - ');
        return '<li class="result" data-rid="' + esc(item.rid) + '">' +
          '<span class="info"><b>' + esc(item.title) + '</b><span class="artist">' + esc(item.artist) + '</span></span>' +
          '<span class="right">' +
            '<span class="album">' + esc(item.album) + '</span>' +
            '<button type="button" class="copy" data-copy="' + esc(label) + '">复制</button>' +
          '</span></li>';
      }).join('');
      updatePager();
    } catch (err) {
      setStatus('出错：' + err.message);
    }
  }

  async function loadTrack(rid) {
    playerEl.hidden = false;
    lyricsEl.textContent = '加载中…';
    try {
      var res = await fetch('/api/song/' + rid);
      var track = await res.json();
      if (!res.ok) throw new Error(track.error ? track.error.message : '加载失败');
      currentTrack = track;
      document.getElementById('cover').src = track.cover || '';
      document.getElementById('title').textContent = track.title || '未知歌曲';
      document.getElementById('artist').textContent = track.artist || '';
      document.getElementById('album').textContent = track.album || '';
      lyricsEl.textContent = track.lrc || '暂无歌词';
      document.getElementById('dl-lrc').href = '/api/lyrics/' + rid + '?download=1';
      document.getElementById('dl-mp3').href = '/api/download/' + rid;
      document.getElementById('direct-mp3').href = track.audioUrl || '/api/audio/' + rid;
      audioEl.src = track.audioUrl || '/api/audio/' + rid;
      playerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) {
      lyricsEl.textContent = '出错了：' + err.message;
    }
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var q = input.value.trim();
    if (!q) return;
    doSearch(q, 1);
  });

  resultsEl.addEventListener('click', function (event) {
    var copyBtn = event.target.closest('.copy');
    if (copyBtn) {
      event.stopPropagation();
      copyText(copyBtn.getAttribute('data-copy') || '').then(function (ok) {
        copyBtn.textContent = ok ? '已复制' : '失败';
        setTimeout(function () { copyBtn.textContent = '复制'; }, 1200);
      });
      return;
    }
    var row = event.target.closest('.result');
    if (!row) return;
    loadTrack(row.getAttribute('data-rid'));
  });

  prevBtn.addEventListener('click', function () {
    if (page > 1) doSearch(keyword, page - 1);
  });

  nextBtn.addEventListener('click', function () {
    if (totalPages && page < totalPages) doSearch(keyword, page + 1);
  });

  copyNameBtn.addEventListener('click', function () {
    if (!currentTrack) return;
    var name = [currentTrack.title, currentTrack.artist].filter(Boolean).join(' - ') || '未命名';
    copyText(name).then(function (ok) { flash(copyNameBtn, ok ? '已复制' : '失败'); });
  });

  copyLrcBtn.addEventListener('click', function () {
    if (!currentTrack) return;
    copyText(currentTrack.lrc || '').then(function (ok) { flash(copyLrcBtn, ok ? '已复制' : '失败'); });
  });

  var params = new URLSearchParams(location.search);
  var preset = params.get('q');
  if (preset) {
    input.value = preset;
    doSearch(preset, parseInt(params.get('page'), 10) || 1);
  }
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
  "GET /api/search?q=晴天&page=1",
  "GET /api/song/228908",
  "GET /api/lyrics/228908[?download=1]",
  "GET /api/audio/228908",
  "GET /api/download/228908[?filename=自定义名字]"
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
  if (!query) return fail(400, "缺少查询参数 q，例如 /api/search?q=晴天");
  if (query.length > 100) return fail(400, "查询关键词太长了（最多 100 个字符）");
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
  if (!track.audioUrl) return fail(404, "这首歌曲没有可用的音频地址");
  return new Response(null, {
    status: 302,
    headers: {
      location: track.audioUrl,
      "cache-control": "no-store",
      "access-control-allow-origin": "*"
    }
  });
}
__name(handleAudio, "handleAudio");
async function handleDownload(request, url, rid) {
  const track = await getTrack(rid, url.searchParams.get("nocache") === "1");
  if (!track.audioUrl) return fail(404, "这首歌曲没有可用的音频地址");
  const extension = audioExtension(track.audioUrl);
  const override = url.searchParams.get("filename")?.trim().replace(/\.[a-z0-9]{2,5}$/i, "");
  let display = (override ? safeFilename(override) : musicFilename(track.title, track.artist)) + extension;
  
  // 进一步防止过长导致请求头超限报错
  if (display.length > 100) {
    display = display.slice(0, 95) + extension;
  }
  
  const upstreamHeaders = {
    "user-agent": BROWSER_HEADERS["user-agent"],
    referer: `${BASE_URL}/`,
    accept: "*/*"
  };
  const range = request.headers.get("range");
  if (range) upstreamHeaders.range = range;
  const upstream = await fetch(track.audioUrl, { headers: upstreamHeaders, redirect: "follow" });
  if (!upstream.ok && upstream.status !== 206) {
    return fail(502, `音频源返回 HTTP ${upstream.status}`, { audioUrl: track.audioUrl });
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
      return fail(405, "只支持 GET 请求", { allow: "GET, OPTIONS" });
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
        if (!isRid(song[1])) return fail(400, "rid 必须是数字，例如 /api/song/228908");
        return await handleSong(url, song[1]);
      }
      const lyrics = path.match(/^\/api\/lyrics\/([^/]+)$/);
      if (lyrics) {
        if (!isRid(lyrics[1])) return fail(400, "rid 必须是数字，例如 /api/lyrics/228908");
        return await handleLyrics(url, lyrics[1]);
      }
      const audio = path.match(/^\/api\/audio\/([^/]+)$/);
      if (audio) {
        if (!isRid(audio[1])) return fail(400, "rid 必须是数字，例如 /api/audio/228908");
        return await handleAudio(url, audio[1]);
      }
      const download = path.match(/^\/api\/download\/([^/]+)$/);
      if (download) {
        if (!isRid(download[1])) return fail(400, "rid 必须是数字，例如 /api/download/228908");
        return await handleDownload(request, url, download[1]);
      }
      return fail(404, `没有这个路由：${path}`, { routes: API_ROUTES });
    } catch (error) {
      if (error instanceof UpstreamError) return fail(error.status, error.message);
      const message = error instanceof Error ? error.message : String(error);
      return fail(500, `内部错误：${message}`);
    }
  }
};
__name(index_default, "index_default");

export {
  index_default as default
};
