export function formatTime(seconds) {
  const total = Number(seconds);
  if (!Number.isFinite(total) || total < 0) return "[00:00.00]";
  const minutes = Math.floor(total / 60);
  const rest = total - minutes * 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = rest.toFixed(2).padStart(5, "0");
  return `[${mm}:${ss}]`;
}

export function collapse(text) {
  return text.replace(/\s+/g, " ").trim();
}

export function buildLrc(meta, lines) {
  const head = `[ti:${meta.title}]\n[ar:${meta.artist}]\n[al:${meta.album}]\n`;
  const body = lines.map((line) => `${formatTime(line.time)} ${line.text}`).join("\n");
  return body ? `${head}${body}\n` : head;
}

export function decodeBase64Url(encoded) {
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

export function isRid(value) {
  return typeof value === "string" && /^\d{1,12}$/.test(value);
}

export function clampPage(value) {
  const page = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(page, 1e3);
}

export function safeFilename(name) {
  let cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
  if (cleaned.length > 80) cleaned = cleaned.slice(0, 80).trim();
  return cleaned || "music";
}

export function musicFilename(title, artist) {
  const parts = [title.trim(), artist.trim()].filter(Boolean);
  return safeFilename(parts.join(" - "));
}

export function audioExtension(url) {
  const match = url.split("?")[0].match(/\.([a-z0-9]{2,5})$/i);
  const ext = match?.[1]?.toLowerCase();
  return ext && ["mp3", "m4a", "flac", "wav", "ogg", "aac", "ape"].includes(ext) ? `.${ext}` : ".mp3";
}

export function contentDisposition(filename) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const safeAscii = ascii.slice(0, 100);
  return `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}