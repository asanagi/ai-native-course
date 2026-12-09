// src/web_fetch.js
const MAX_WEB_CHARS = 8000;

export function isBlockedHost(hostname) {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h === "0.0.0.0" || h === "::1" || h === "[::1]") {
    return true;
  }
  if (/^(127\.|10\.|192\.168\.|169\.254\.)/.test(h)) return true;
  const m172 = h.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

export function htmlToText(html) {
  const cleaned = html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
  return cleaned.length > MAX_WEB_CHARS
    ? cleaned.slice(0, MAX_WEB_CHARS) + "\n...(truncated)"
    : cleaned;
}

export async function fetchWebPage(rawUrl, { timeoutMs = 10000 } = {}) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }
  if (isBlockedHost(parsed.hostname)) {
    throw new Error(`Blocked local or private host: ${parsed.hostname}`);
  }

  const res = await fetch(parsed, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "User-Agent": "local-agent/1.0" },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${parsed.href}`);
  }
  const contentType = res.headers.get("content-type") || "";
  const rawBody = await res.text();
  const text = contentType.includes("html")
    ? htmlToText(rawBody)
    : rawBody.slice(0, MAX_WEB_CHARS);

  return {
    url: res.url || parsed.href,
    status: res.status,
    contentType,
    text,
  };
}
