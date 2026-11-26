export interface HighlightSegment {
  text: string;
  match: boolean;
}

export function normalizeVietnamese(str: string): string {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

export function highlightKeywordSegments(
  text: string,
  query: string,
): HighlightSegment[] {
  const normQuery = normalizeVietnamese(query);
  if (!normQuery || !text) {
    return [{ text, match: false }];
  }

  // Map each normalized character back to its original character index in `text`
  const normChars: string[] = [];
  const origIndices: number[] = [];

  for (let i = 0; i < text.length; i += 1) {
    const decomposed = text[i]
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d");

    for (let j = 0; j < decomposed.length; j += 1) {
      normChars.push(decomposed[j]);
      origIndices.push(i);
    }
  }

  const normText = normChars.join("");
  const ranges: Array<[number, number]> = [];
  let searchFrom = 0;

  while (searchFrom < normText.length) {
    const idx = normText.indexOf(normQuery, searchFrom);
    if (idx === -1) {
      break;
    }
    const startOrig = origIndices[idx];
    const endNormIdx = idx + normQuery.length - 1;
    const endOrig = (origIndices[endNormIdx] ?? startOrig) + 1;
    ranges.push([startOrig, endOrig]);
    searchFrom = idx + normQuery.length;
  }

  if (ranges.length === 0) {
    return [{ text, match: false }];
  }

  const segments: HighlightSegment[] = [];
  let cursor = 0;

  for (const [start, end] of ranges) {
    if (start > cursor) {
      segments.push({ text: text.slice(cursor, start), match: false });
    }
    if (end > start) {
      segments.push({ text: text.slice(start, end), match: true });
    }
    cursor = Math.max(cursor, end);
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), match: false });
  }

  return segments;
}
