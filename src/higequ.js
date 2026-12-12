import { collapse, decodeBase64Url, buildLrc } from "./util.js";

export const BASE_URL = "https://higequ.com";
const SEARCH_URL = `${BASE_URL}/s/`;
const PLAYER_URL = `${BASE_URL}/player/`;

export const BROWSER_HEADERS = {
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
  "accept-language": "zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7",
  "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 Edg/157.0.0.0",
  referer: BASE_URL
};

export class UpstreamError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = "UpstreamError";
    this.status = status;
  }
}

export async function fetchHtml(url, referer, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { ...BROWSER_HEADERS, referer },
      redirect: "follow",
      signal: controller.signal
    });
    if (!response.ok) throw new UpstreamError(`上游返回 HTTP ${response.status}`, 502);
    return await response.text();
  } catch (error) {
    if (error instanceof UpstreamError) throw error;
    throw new UpstreamError(`请求上游失败：${error.message}`, 504);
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

export async function parseTrackMeta(rid, html) {
  let cover = null;
  const lyrics = [];
  let current = null;
  let buffer = "";

  const rewriter = new HTMLRewriter()
    .on('meta[property="og:image"]', {
      element(el) { cover = el.getAttribute("content"); }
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

  const titleMatch = html.match(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"/i);
  const title = titleMatch ? collapse(titleMatch[1]).replace(/MP3.*$/i, "").replace(/[\s\-—_|]+$/, "").trim() : "";

  const encoded = html.match(/encodedUrl\s*=\s*["']([^"']+)["']/i)?.[1] ?? null;
  const audioUrl = encoded ? decodeBase64Url(encoded) : null;
  const meta = { title, artist: "", album: "" };

  return {
    rid, title: meta.title, artist: meta.artist, album: meta.album, cover, audioUrl,
    playerUrl: `${PLAYER_URL}${rid}/`, lyrics, lrc: buildLrc(meta, lyrics)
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
