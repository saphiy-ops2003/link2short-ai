export function articleHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "bài báo";
  }
}

export function parseArticleUrl(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

export function createSceneImage(prompt: string, seed: number): string {
  const hue = Math.abs(hashText(prompt) + seed * 47) % 360;
  const hueTwo = (hue + 36) % 360;
  const lines = wrapWords(prompt, 34)
    .slice(0, 3)
    .map(
      (line, index) =>
        `<tspan x="64" dy="${index === 0 ? 0 : 34}">${escapeXml(line)}</tspan>`,
    )
    .join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280" viewBox="0 0 720 1280">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="hsl(${hue} 62% 28%)"/>
        <stop offset="55%" stop-color="hsl(${hueTwo} 48% 12%)"/>
        <stop offset="100%" stop-color="#020617"/>
      </linearGradient>
    </defs>
    <rect width="720" height="1280" fill="url(#bg)"/>
    <circle cx="520" cy="280" r="180" fill="hsl(${hue} 80% 60%)" opacity="0.35"/>
    <circle cx="180" cy="860" r="220" fill="hsl(${hueTwo} 70% 42%)" opacity="0.28"/>
    <rect x="64" y="96" width="150" height="36" rx="18" fill="#020617" opacity="0.55"/>
    <text x="139" y="120" text-anchor="middle" fill="#e4e4e7" font-family="Segoe UI, sans-serif" font-size="16">9:16</text>
    <text x="64" y="1080" fill="#f4f4f5" font-family="Segoe UI, sans-serif" font-size="28" font-weight="600">Scene ${seed}</text>
    <text x="64" y="1130" fill="#d4d4d8" font-family="Segoe UI, sans-serif" font-size="22">${lines}</text>
  </svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function hashText(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash);
}

function wrapWords(value: string, maxChars: number): string[] {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
