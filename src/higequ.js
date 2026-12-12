import { collapse, decodeBase64Url, buildLrc } from "./util.js";

export const BASE_URL = "https://higequ.com";
const SEARCH_URL = `${BASE_URL}/s/`;
const PLAYER_URL = `${BASE_URL}/player/`;

export const BROWSER_HEADERS = {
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

export class UpstreamError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = "UpstreamError";
    this.status = status;
  }
}

export async function fetchHtml(url, referer, timeoutMs = 2e4) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { ...BROWSER_HEADERS, referer },
      redirect: "follow",
      signal: controller.signal
    });
    if (!response.ok) throw new UpstreamError(`上游页面返回 HTTP ${response.status}`, 502);
    return await response.text();
  } catch (error) {
    if (error instanceof UpstreamError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new UpstreamError(`请求上游失败：${reason}`, 504);
  } finally {
    clearTimeout(timer);
  }
}

export async function parseSearchPage(html) {
  const results = [];
  let totalPages = 0;
  let current = null;
  let buffer = "";

  const rewriter = new HTMLRewriter()
    .on("div.result-item", {
      element(el) {
        current = { rid: el.getAttribute("data-rid") ?? "", title: "", artist: "", album: "" };
        el.onEndTag(() => {
          if (current && current.rid) results.push(current);
          current = null;
        });
      }
    })
    .on("div.result-item .result-title", {
      element(el) { buffer = ""; el.onEndTag(() => { if (current) current.title = collapse(buffer); }); },
      text(chunk) { buffer += chunk.text; }
    })
    .on("div.result-item .result-artist", {
      element(el) { buffer = ""; el.onEndTag(() => { if (current) current.artist = collapse(buffer); }); },
      text(chunk) { buffer += chunk.text; }
    })
    .on("div.result-item .result-album", {
      element(el) { buffer = ""; el.onEndTag(() => { if (current) current.album = collapse(buffer); }); },
      text(chunk) { buffer += chunk.text; }
    })
    .on("#total-pages", {
      element(el) { buffer = ""; el.onEndTag(() => {
        const parsed = Number.parseInt(collapse(buffer), 10);
        if (Number.isFinite(parsed)) totalPages = parsed;
      }); },
      text(chunk) { buffer += chunk.text; }
    });

  await rewriter.transform(new Response(html)).text();
  return { results, totalPages };
}

/* ---------- 原始成功版本的 JSON-LD 解析（恢复回来） ---------- */

// 放在 higequ.js 顶部
function pickName(value) {
  if (!value) return undefined;
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const name = pickName(item);
      if (name) return name;
    }
    return undefined;
  }
  return typeof value.name === "string" ? value.name : undefined;
}

function readJsonLd(html) {
  const match = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return {};
  try {
    const data = JSON.parse(match[1]);
    const root = data;
    const graph = Array.isArray(root?.["@graph"]) ? root["@graph"] : [];
    const candidates = graph.length ? graph : root ? [root] : [];
    const recording = candidates.find((node) => node?.["@type"] === "MusicRecording");
    if (!recording) return {};
    return {
      title: typeof recording["name"] === "string" ? recording["name"] : undefined,
      // 用 pickName 兼容数组和对象的情况
      artist: pickName(recording["byArtist"]),
      album: pickName(recording["inAlbum"])
    };
  } catch {
    return {};
  }
}

function decodeHtmlEntities(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function readJsonLd(html) {
  const match = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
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
      title: typeof recording["name"] === "string" ? recording["name"] : undefined,
      artist: typeof byArtist?.["name"] === "string" ? byArtist["name"] : undefined,
      album: typeof inAlbum?.["name"] === "string" ? inAlbum["name"] : undefined
    };
  } catch {
    return {};
  }
}

function titleFromOgTitle(html) {
  const match = html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i);
  if (!match) return null;
  const title = collapse(decodeHtmlEntities(match[1]))
    .replace(/MP3.*$/i, "")
    .replace(/[\s\-—_|]+$/, "")
    .trim();
  return title || null;
}

export async function parseTrackMeta(rid, html) {
  let cover = null;
  const lyrics = [];
  let current = null;
  let buffer = "";

  const rewriter = new HTMLRewriter()
    .on('meta[property="og:image"]', {
      element(el) {
        const content = el.getAttribute("content");
        if (content) cover = decodeHtmlEntities(content);
      }
    })
    .on("div.lyric-line", {
      element(el) {
        const rawTime = Number(el.getAttribute("data-time") ?? "0");
        current = { time: Number.isFinite(rawTime) ? rawTime : 0, text: "" };
        buffer = "";
        el.onEndTag(() => {
          if (!current) return;
          current.text = collapse(buffer);
          lyrics.push(current);
          current = null;
        });
      },
      text(chunk) { buffer += chunk.text; }
    });

  await rewriter.transform(new Response(html)).text();

  // ← 关键：恢复用 JSON-LD 取 artist / album
  const jsonLd = readJsonLd(html);
  const meta = {
    title: jsonLd.title ?? titleFromOgTitle(html) ?? "",
    artist: jsonLd.artist ?? "",
    album: jsonLd.album ?? ""
  };

  const encoded = html.match(/encodedUrl\s*=\s*["']([^"']+)["']/i)?.[1] ?? null;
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

export async function searchTracks(keyword, page = 1) {
  const encoded = encodeURIComponent(keyword);
  const path = page > 1 ? `${encoded}/${page}/` : `${encoded}/`;
  const html = await fetchHtml(`${SEARCH_URL}${path}`, BASE_URL);
  return parseSearchPage(html);
}

export async function fetchTrack(rid) {
  const playerUrl = `${PLAYER_URL}${rid}/`;
  const html = await fetchHtml(playerUrl, BASE_URL);
  return parseTrackMeta(rid, html);
}
