import type { WordTiming } from "@/types/video";

export const TTS_DICTIONARY_STORAGE_KEY = "link2short_tts_dictionary";

export const DEFAULT_SPORTS_DICTIONARY: Record<string, string> = {
  // Giải đấu & Thuật ngữ
  "V-League": "Vi Lích",
  "V.League": "Vi Lích",
  FIFA: "Phi-pha",
  AFC: "A-ép-xê",
  AFF: "A-ép-ép",
  VAR: "Va",
  C1: "Xê Một",
  Euro: "Ơ-rô",
  "World Cup": "Uôn Cúp",
  HLV: "Huấn luyện viên",

  // CLB Việt Nam
  CAHN: "Công an Hà Nội",
  SLNA: "Sông Lam Nghệ An",
  HAGL: "Hoàng Anh Gia Lai",
  "SHB Đà Nẵng": "Ét-hát-bê Đà Nẵng",

  // Cầu thủ Việt kiều & Quốc tế
  Aymeric: "Ay-mê-rích",
  "Faurand-Tournaire": "Phô-răng Tua-ne",
  "Chung Nguyen Do": "Chung Nguyên Đô",
  "Brandon Ly": "Bren-đơn Ly",
  "Bryan Ly": "Brai-ần Ly",
  "Lenn Minh": "Len Minh",
  "Viktor Lê": "Vích-to Lê",
  "Patrik Lê Giang": "Pa-trích Lê Giang",
  "Filip Nguyễn": "Phi-líp Nguyễn",
  "Jason Pendant": "Giây-sơn Pen-đần",
  "Adriano Schmidt": "A-đri-a-nô Xmít",
  "Zan Nguyen": "Dan Nguyễn",
};

export interface NormalizedSegment {
  original: string;
  spoken: string;
  replaced: boolean;
  origStart: number;
  origEnd: number;
  spokenStart: number;
  spokenEnd: number;
}

export interface NormalizedTtsResult {
  originalText: string;
  spokenText: string;
  segments: NormalizedSegment[];
}

export interface ElevenLabsAlignmentData {
  characters?: string[];
  character_start_times_seconds?: number[];
  character_end_times_seconds?: number[];
}

export function mergePronunciationDictionaries(
  customDict?: Record<string, string>,
): Record<string, string> {
  const merged: Record<string, string> = { ...DEFAULT_SPORTS_DICTIONARY };
  if (!customDict) {
    return merged;
  }

  for (const [rawKey, rawValue] of Object.entries(customDict)) {
    const key = rawKey.trim();
    const value = rawValue.trim();
    if (key && value) {
      merged[key] = value;
    }
  }
  return merged;
}

export function normalizeTextWithSegments(
  text: string,
  customDict?: Record<string, string>,
): NormalizedTtsResult {
  const originalText = text.trim();
  if (!originalText) {
    return { originalText: "", spokenText: "", segments: [] };
  }

  const dict = mergePronunciationDictionaries(customDict);
  const entries = Object.entries(dict).filter(([k, v]) => k.trim() && v.trim());
  if (entries.length === 0) {
    return {
      originalText,
      spokenText: originalText,
      segments: [
        {
          original: originalText,
          spoken: originalText,
          replaced: false,
          origStart: 0,
          origEnd: originalText.length,
          spokenStart: 0,
          spokenEnd: originalText.length,
        },
      ],
    };
  }

  const lookup = new Map<string, string>();
  const sortedKeys = entries
    .map(([k, v]) => {
      const cleanKey = k.trim();
      lookup.set(cleanKey.toLowerCase(), v.trim());
      return cleanKey;
    })
    .sort((a, b) => b.length - a.length);

  const pattern = sortedKeys.map(escapeRegExp).join("|");
  const regex = new RegExp(`(?<![\\p{L}\\p{N}_])(${pattern})(?![\\p{L}\\p{N}_])`, "giu");

  const segments: NormalizedSegment[] = [];
  let lastIndex = 0;
  let spokenCursor = 0;

  for (const match of originalText.matchAll(regex)) {
    const matchIndex = match.index ?? 0;
    const matchedText = match[0];

    if (matchIndex > lastIndex) {
      const plain = originalText.slice(lastIndex, matchIndex);
      segments.push({
        original: plain,
        spoken: plain,
        replaced: false,
        origStart: lastIndex,
        origEnd: matchIndex,
        spokenStart: spokenCursor,
        spokenEnd: spokenCursor + plain.length,
      });
      spokenCursor += plain.length;
    }

    const replacement = lookup.get(matchedText.toLowerCase()) ?? matchedText;
    segments.push({
      original: matchedText,
      spoken: replacement,
      replaced: true,
      origStart: matchIndex,
      origEnd: matchIndex + matchedText.length,
      spokenStart: spokenCursor,
      spokenEnd: spokenCursor + replacement.length,
    });
    spokenCursor += replacement.length;
    lastIndex = matchIndex + matchedText.length;
  }

  if (lastIndex < originalText.length) {
    const tail = originalText.slice(lastIndex);
    segments.push({
      original: tail,
      spoken: tail,
      replaced: false,
      origStart: lastIndex,
      origEnd: originalText.length,
      spokenStart: spokenCursor,
      spokenEnd: spokenCursor + tail.length,
    });
  }

  const spokenText = segments.map((seg) => seg.spoken).join("");
  return { originalText, spokenText, segments };
}

export function normalizeTextForTts(
  text: string,
  customDict?: Record<string, string>,
): string {
  return normalizeTextWithSegments(text, customDict).spokenText;
}

/**
 * Ánh xạ mốc thời gian từ chuỗi đã phiên âm (ElevenLabs) về đúng danh sách từ gốc
 * để phụ đề hiển thị giữ nguyên chính tả chuẩn (V-League, CAHN, Aymeric...) và khớp nhịp đọc.
 */
export function mapAlignmentToOriginalWords(
  normalized: NormalizedTtsResult,
  alignment: ElevenLabsAlignmentData | null | undefined,
): WordTiming[] {
  const chars = alignment?.characters;
  const starts = alignment?.character_start_times_seconds;
  const ends = alignment?.character_end_times_seconds;
  if (!Array.isArray(chars) || !Array.isArray(starts) || !Array.isArray(ends)) {
    return [];
  }

  const alignLen = Math.min(chars.length, starts.length, ends.length);
  if (alignLen === 0 || !normalized.originalText) {
    return [];
  }

  // Tách từng từ gốc kèm vị trí ký tự [origStart, origEnd)
  const origTokens: Array<{ word: string; start: number; end: number }> = [];
  for (const match of normalized.originalText.matchAll(/\S+/g)) {
    const idx = match.index ?? 0;
    origTokens.push({
      word: match[0],
      start: idx,
      end: idx + match[0].length,
    });
  }
  if (origTokens.length === 0) {
    return [];
  }

  const spokenLen = Math.max(1, normalized.spokenText.length);
  const scale = alignLen / spokenLen;

  const findTimeForSpokenSpan = (
    spokenStart: number,
    spokenEnd: number,
  ): { startSec: number; endSec: number } | null => {
    const idxStart = Math.max(0, Math.min(alignLen - 1, Math.floor(spokenStart * scale)));
    const idxEnd = Math.max(
      idxStart + 1,
      Math.min(alignLen, Math.ceil(spokenEnd * scale)),
    );

    let minStart = Number.POSITIVE_INFINITY;
    let maxEnd = Number.NEGATIVE_INFINITY;

    for (let i = idxStart; i < idxEnd; i += 1) {
      const ch = chars[i] ?? "";
      if (/^\s*$/.test(ch)) {
        continue;
      }
      const s = Number(starts[i]);
      const e = Number(ends[i]);
      if (Number.isFinite(s) && s < minStart) {
        minStart = s;
      }
      if (Number.isFinite(e) && e > maxEnd) {
        maxEnd = e;
      }
    }

    if (!Number.isFinite(minStart) || !Number.isFinite(maxEnd)) {
      const fallbackStart = Number(starts[idxStart]);
      const fallbackEnd = Number(ends[idxEnd - 1]);
      if (Number.isFinite(fallbackStart) && Number.isFinite(fallbackEnd)) {
        return {
          startSec: fallbackStart,
          endSec: Math.max(fallbackStart, fallbackEnd),
        };
      }
      return null;
    }

    return { startSec: minStart, endSec: Math.max(minStart, maxEnd) };
  };

  // Ánh xạ mỗi từ gốc sang khoảng ký tự trên spokenText.
  // Nếu một cụm từ thay thế có nhiều từ gốc (vd: "SHB Đà Nẵng"), chia đều theo tỷ lệ ký tự.
  const rawTimings: Array<{ word: string; startSec: number; endSec: number } | null> =
    new Array(origTokens.length).fill(null);

  // Gom nhóm các từ gốc nằm trong cùng một segment được thay thế có >1 từ
  const replacedGroupMap = new Map<number, number[]>();
  for (let i = 0; i < origTokens.length; i += 1) {
    const token = origTokens[i];
    const segIdx = normalized.segments.findIndex(
      (seg) => seg.replaced && token.start >= seg.origStart && token.end <= seg.origEnd,
    );
    if (segIdx !== -1) {
      const group = replacedGroupMap.get(segIdx) ?? [];
      group.push(i);
      replacedGroupMap.set(segIdx, group);
    }
  }

  for (let i = 0; i < origTokens.length; i += 1) {
    if (rawTimings[i] !== null) {
      continue;
    }

    const token = origTokens[i];
    const segIdx = normalized.segments.findIndex(
      (seg) => seg.replaced && token.start >= seg.origStart && token.end <= seg.origEnd,
    );

    if (segIdx !== -1) {
      const group = replacedGroupMap.get(segIdx) ?? [i];
      if (group.length > 1) {
        const seg = normalized.segments[segIdx];
        const spanTime = findTimeForSpokenSpan(seg.spokenStart, seg.spokenEnd);
        if (spanTime) {
          const totalChars = group.reduce(
            (sum, tokenIndex) => sum + Math.max(1, origTokens[tokenIndex].word.length),
            0,
          );
          let cursorSec = spanTime.startSec;
          const totalDuration = Math.max(0.02, spanTime.endSec - spanTime.startSec);

          for (let g = 0; g < group.length; g += 1) {
            const tokenIndex = group[g];
            const weight = Math.max(1, origTokens[tokenIndex].word.length) / totalChars;
            const nextEnd =
              g === group.length - 1
                ? spanTime.endSec
                : cursorSec + totalDuration * weight;
            rawTimings[tokenIndex] = {
              word: origTokens[tokenIndex].word,
              startSec: cursorSec,
              endSec: Math.max(cursorSec, nextEnd),
            };
            cursorSec = nextEnd;
          }
          continue;
        }
      }
    }

    const spokenStart = mapOrigOffsetToSpoken(normalized.segments, token.start, "start");
    const spokenEnd = mapOrigOffsetToSpoken(normalized.segments, token.end, "end");
    const spanTime = findTimeForSpokenSpan(spokenStart, spokenEnd);
    if (spanTime) {
      rawTimings[i] = {
        word: token.word,
        startSec: spanTime.startSec,
        endSec: spanTime.endSec,
      };
    }
  }

  // Điền các mốc bị thiếu (nếu có) bằng nội suy tuyến tính từ từ lân cận
  const totalAudioEnd = findLastValidEnd(ends, alignLen);
  const result: WordTiming[] = [];
  for (let i = 0; i < origTokens.length; i += 1) {
    const existing = rawTimings[i];
    if (existing) {
      result.push(existing);
      continue;
    }

    const prevEnd = result[i - 1]?.endSec ?? 0;
    let nextStart = totalAudioEnd;
    for (let j = i + 1; j < origTokens.length; j += 1) {
      const candidate = rawTimings[j];
      if (candidate) {
        nextStart = candidate.startSec;
        break;
      }
    }
    const safeEnd = Math.max(prevEnd, nextStart);
    result.push({
      word: origTokens[i].word,
      startSec: prevEnd,
      endSec: safeEnd,
    });
  }

  return result;
}

function mapOrigOffsetToSpoken(
  segments: NormalizedSegment[],
  offset: number,
  edge: "start" | "end",
): number {
  for (const seg of segments) {
    if (offset >= seg.origStart && offset <= seg.origEnd) {
      if (!seg.replaced) {
        return seg.spokenStart + (offset - seg.origStart);
      }
      return edge === "start" ? seg.spokenStart : seg.spokenEnd;
    }
  }
  const last = segments[segments.length - 1];
  return last ? last.spokenEnd : 0;
}

function findLastValidEnd(ends: number[], alignLen: number): number {
  for (let i = alignLen - 1; i >= 0; i -= 1) {
    const val = Number(ends[i]);
    if (Number.isFinite(val) && val >= 0) {
      return val;
    }
  }
  return 0;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Chuẩn hóa dấu câu và thêm nhịp ngắt nghỉ tự nhiên cho cả ElevenLabs lẫn F5-TTS-Vietnamese.
 */
export function enhanceNaturalSpeechCadence(text: string): string {
  return text
    .trim()
    .replace(/\s+[–—-]\s+/g, ", ")
    .replace(/([,.:?!])(?=[\p{L}"“‘])/gu, "$1 ")
    .replace(/\s{2,}/g, " ")
    .trim();
}
