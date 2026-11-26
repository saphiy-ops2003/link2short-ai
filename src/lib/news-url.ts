export function normalizeNewsUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return "";
  }
  const withoutHash = trimmed.split("#")[0] ?? trimmed;
  const withoutQuery = withoutHash.split("?")[0] ?? withoutHash;
  return withoutQuery
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

export function hideNewsUrlInStorage(url: string): string[] {
  const normalized = normalizeNewsUrl(url);
  if (!normalized || typeof window === "undefined") {
    return [];
  }
  const current = readHiddenNewsUrls();
  if (current.includes(normalized)) {
    return current;
  }
  const next = [...current, normalized].slice(-200);
  try {
    window.localStorage.setItem("link2short_hidden_news_urls", JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function readHiddenNewsUrls(): string[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem("link2short_hidden_news_urls");
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === "string" && item.length > 0);
  } catch {
    return [];
  }
}
