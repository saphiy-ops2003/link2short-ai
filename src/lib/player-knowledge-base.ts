import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { publicRoot } from "@/lib/jobs";
import type {
  DeepAnalysisReport,
  PlayerProfileRecord,
  Scene,
  SocialCopy,
} from "@/types/video";

export interface UpsertPlayerMetadataInput {
  basename: string;
  title: string;
  createdAt: string;
  keyAngle?: string;
  deepAnalysis?: DeepAnalysisReport | null;
  scenes?: Array<Pick<Scene, "narration" | "overlayCard">>;
  socialCopy?: SocialCopy;
}

const GENERIC_CAPITALIZED_PHRASES = new Set([
  "viet nam",
  "dt viet nam",
  "doi tuyen viet nam",
  "u23 viet nam",
  "u22 viet nam",
  "u19 viet nam",
  "u17 viet nam",
  "v-league",
  "v league",
  "world cup",
  "asean cup",
  "aff cup",
  "sea games",
  "asian cup",
  "champions league",
  "europa league",
  "premier league",
  "ngoai hang anh",
  "hong bien san co",
  "tin nong",
  "viet kieu",
  "phan 1",
  "phan 2",
]);

function playerProfilesPath(): string {
  return path.join(publicRoot(), "data", "player-profiles.json");
}

export function stripVietnameseAccents(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

export function normalizePlayerSlug(name: string): string {
  return stripVietnameseAccents(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function readPlayerProfiles(): Promise<PlayerProfileRecord[]> {
  const filePath = playerProfilesPath();
  if (!existsSync(filePath)) {
    return [];
  }
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PlayerProfileRecord[]) : [];
  } catch {
    return [];
  }
}

export async function writePlayerProfiles(
  profiles: PlayerProfileRecord[],
): Promise<void> {
  const filePath = playerProfilesPath();
  await mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tempPath, JSON.stringify(profiles, null, 2), "utf8");
  await rename(tempPath, filePath);
}

function buildAliases(displayName: string): string[] {
  const clean = displayName.trim();
  const ascii = stripVietnameseAccents(clean);
  const parts = ascii.split(/[\s-]+/).filter((p) => p.length >= 3);
  const aliases = new Set<string>([clean, ascii]);
  if (parts.length >= 2) {
    aliases.add(parts.slice(-2).join(" "));
  }
  return Array.from(aliases);
}

function extractPlayerNamesFromInput(input: UpsertPlayerMetadataInput): string[] {
  const found = new Set<string>();

  for (const scene of input.scenes ?? []) {
    const card = scene.overlayCard;
    if (card?.type === "player-profile") {
      const candidate = (card.headline || card.value || "").trim();
      if (candidate.length >= 4 && candidate.length <= 50) {
        found.add(candidate);
      }
    }
  }

  const textPool = [
    input.title,
    ...(input.deepAnalysis?.verifiedFacts ?? []),
    input.deepAnalysis?.coreAngle ?? "",
  ]
    .filter(Boolean)
    .join(" \n ");

  const matches = textPool.match(
    /(?:\p{Lu}[\p{L}\p{N}-]+(?:\s+\p{Lu}[\p{L}\p{N}-]+){1,3})/gu,
  );
  for (const raw of matches ?? []) {
    const clean = raw.trim();
    const norm = stripVietnameseAccents(clean).toLowerCase();
    if (norm.length < 6 || GENERIC_CAPITALIZED_PHRASES.has(norm)) {
      continue;
    }
    if (/^(HLV|CLB|FIFA|VFF|AFC|VAR)\b/i.test(clean)) {
      continue;
    }
    if (clean.split(/\s+/).length >= 2) {
      found.add(clean);
    }
  }

  return Array.from(found).slice(0, 3);
}

function extractPlayerAttributes(text: string, deepAnalysis?: DeepAnalysisReport | null) {
  const birthYearMatch =
    text.match(/(?:sinh\s*năm|năm\s*sinh|SN)\s*:?\s*(198\d|199\d|200\d|2010)/i) ??
    text.match(/\b(199\d|200[0-8])\b/);
  const originMatch = text.match(
    /(Việt\s*-\s*(?:Pháp|Bỉ|Nga|Séc|Đức|Mỹ|Úc|Anh|Hà Lan|Ba Lan|Slovakia|Brazil))/i,
  );
  const positionMatch = text.match(
    /\b(thủ môn|trung vệ|hậu vệ cánh|hậu vệ|tiền vệ phòng ngự|tiền vệ công|tiền vệ|tiền đạo cắm|tiền đạo|chạy cánh)\b/i,
  );
  const clubMatch = text.match(
    /(?:CLB|khoác áo|thi đấu cho|cập bến|gia nhập)\s+([\p{Lu}][\p{L}\p{N}\s-]{2,28})/u,
  );

  return {
    birthYear: birthYearMatch?.[1],
    origin: originMatch?.[1]?.replace(/\s+/g, " ").trim(),
    position: positionMatch?.[1]?.toLowerCase(),
    currentClub: clubMatch?.[1]?.trim(),
    legalStatus: deepAnalysis?.vietKieuLegalStatus?.trim() || undefined,
  };
}

function mergeIntoProfileList(
  profiles: PlayerProfileRecord[],
  input: UpsertPlayerMetadataInput,
): boolean {
  const names = extractPlayerNamesFromInput(input);
  if (names.length === 0) {
    return false;
  }

  const combinedText = [
    input.title,
    input.deepAnalysis?.coreAngle ?? "",
    input.deepAnalysis?.tacticalFit ?? "",
    input.deepAnalysis?.vietKieuLegalStatus ?? "",
    ...(input.deepAnalysis?.verifiedFacts ?? []),
    ...(input.scenes ?? []).map((s) => s.narration),
  ].join(" ");

  const attrs = extractPlayerAttributes(combinedText, input.deepAnalysis);
  const keyAngle =
    input.keyAngle?.trim() ||
    input.deepAnalysis?.coreAngle?.trim() ||
    input.socialCopy?.caption?.slice(0, 140) ||
    input.title;

  let changed = false;
  const nowIso = new Date().toISOString();

  for (const name of names) {
    const slug = normalizePlayerSlug(name);
    if (!slug || slug.length < 4) {
      continue;
    }

    const existingIdx = profiles.findIndex(
      (p) =>
        p.id === slug ||
        p.aliases.some((alias) => normalizePlayerSlug(alias) === slug),
    );

    const appearance = {
      basename: input.basename,
      title: input.title,
      createdAt: input.createdAt,
      keyAngle,
    };

    if (existingIdx >= 0) {
      const existing = profiles[existingIdx];
      const hasAppearance = existing.appearances.some(
        (a) => a.basename === input.basename,
      );
      const nextAliases = Array.from(
        new Set([...existing.aliases, ...buildAliases(name)]),
      );

      profiles[existingIdx] = {
        ...existing,
        aliases: nextAliases,
        birthYear: attrs.birthYear ?? existing.birthYear,
        origin: attrs.origin ?? existing.origin,
        position: attrs.position ?? existing.position,
        currentClub: attrs.currentClub ?? existing.currentClub,
        legalStatus: attrs.legalStatus ?? existing.legalStatus,
        appearances: hasAppearance
          ? existing.appearances
          : [appearance, ...existing.appearances].slice(0, 20),
        updatedAt: nowIso,
      };
      changed = true;
    } else {
      profiles.push({
        id: slug,
        displayName: name,
        aliases: buildAliases(name),
        ...(attrs.birthYear ? { birthYear: attrs.birthYear } : {}),
        ...(attrs.origin ? { origin: attrs.origin } : {}),
        ...(attrs.position ? { position: attrs.position } : {}),
        ...(attrs.currentClub ? { currentClub: attrs.currentClub } : {}),
        ...(attrs.legalStatus ? { legalStatus: attrs.legalStatus } : {}),
        appearances: [appearance],
        updatedAt: nowIso,
      });
      changed = true;
    }
  }

  return changed;
}

/**
 * Tự động trích xuất và cập nhật hồ sơ cầu thủ từ metadata video vừa xuất.
 */
export async function upsertPlayerFromMetadata(
  input: UpsertPlayerMetadataInput,
): Promise<PlayerProfileRecord[]> {
  const profiles = await readPlayerProfiles();
  const changed = mergeIntoProfileList(profiles, input);
  if (changed) {
    await writePlayerProfiles(profiles);
  }
  return profiles;
}

/**
 * Đồng bộ ngược toàn bộ kho `public/output/*.json` để dựng sẵn hồ sơ các cầu thủ kênh từng làm video.
 */
export async function syncPlayerKnowledgeFromOutputs(): Promise<{
  syncedFiles: number;
  profiles: PlayerProfileRecord[];
}> {
  const outputDir = path.join(publicRoot(), "output");
  if (!existsSync(outputDir)) {
    const existing = await readPlayerProfiles();
    return { syncedFiles: 0, profiles: existing };
  }

  const entries = await readdir(outputDir, { withFileTypes: true });
  const jsonFiles = entries
    .filter((e) => e.isFile() && e.name.endsWith(".json") && !e.name.endsWith(".tmp"))
    .map((e) => e.name);

  const profiles = await readPlayerProfiles();
  let syncedFiles = 0;
  let changedAny = false;

  for (const fileName of jsonFiles) {
    try {
      const raw = await readFile(path.join(outputDir, fileName), "utf8");
      const meta = JSON.parse(raw) as {
        jobId?: string;
        title?: string;
        createdAt?: number | string;
        socialCopy?: SocialCopy;
        deepAnalysis?: DeepAnalysisReport | null;
      };
      const basename = fileName.replace(/\.json$/i, "");
      const title = typeof meta.title === "string" ? meta.title.trim() : "";
      if (!title) {
        continue;
      }
      const createdAt =
        typeof meta.createdAt === "number"
          ? new Date(meta.createdAt).toISOString()
          : typeof meta.createdAt === "string"
            ? meta.createdAt
            : new Date().toISOString();

      const updated = mergeIntoProfileList(profiles, {
        basename,
        title,
        createdAt,
        deepAnalysis: meta.deepAnalysis,
        socialCopy: meta.socialCopy,
      });
      if (updated) {
        changedAny = true;
      }
      syncedFiles += 1;
    } catch {
      // skip malformed metadata file
    }
  }

  if (changedAny) {
    await writePlayerProfiles(profiles);
  }

  return { syncedFiles, profiles };
}

/**
 * Tra cứu lịch sử video cũ về các cầu thủ xuất hiện trong bài báo mới.
 */
export async function lookupRelevantPlayerHistory(articleText: string): Promise<{
  matchedPlayers: PlayerProfileRecord[];
  historySummaryPrompt: string;
}> {
  const profiles = await readPlayerProfiles();
  if (profiles.length === 0 || !articleText.trim()) {
    return { matchedPlayers: [], historySummaryPrompt: "" };
  }

  const normalizedArticle = stripVietnameseAccents(articleText)
    .toLowerCase()
    .replace(/\s+/g, " ");

  const matchedPlayers = profiles.filter((player) => {
    const candidates = [player.displayName, ...player.aliases]
      .map((name) => stripVietnameseAccents(name).toLowerCase().trim())
      .filter((name) => name.length >= 5);
    return candidates.some((candidate) => normalizedArticle.includes(candidate));
  });

  if (matchedPlayers.length === 0) {
    return { matchedPlayers: [], historySummaryPrompt: "" };
  }

  const lines = matchedPlayers.slice(0, 3).map((player) => {
    const bioParts = [
      player.birthYear ? `Sinh năm: ${player.birthYear}` : null,
      player.origin ? `Xuất thân: ${player.origin}` : null,
      player.position ? `Vị trí: ${player.position}` : null,
      player.currentClub ? `CLB: ${player.currentClub}` : null,
      player.legalStatus ? `Pháp lý: ${player.legalStatus}` : null,
    ].filter(Boolean);

    const recentVideos = player.appearances
      .slice(0, 3)
      .map((app) => {
        const dateLabel = app.createdAt.slice(0, 10);
        return `  + [${dateLabel}] "${app.title}" (Góc cũ: ${app.keyAngle})`;
      })
      .join("\n");

    return [
      `- Cầu thủ: ${player.displayName}${bioParts.length > 0 ? ` (${bioParts.join(" · ")})` : ""}`,
      recentVideos ? `  Các video kênh đã đăng:\n${recentVideos}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  });

  const historySummaryPrompt = [
    "LỊCH SỬ CẦU THỦ TỪ KHO VIDEO ĐÃ XUẤT:",
    "Kênh đã từng đưa tin về cầu thủ này trước đây. Hãy tận dụng dữ liệu lịch sử để tạo sự nối tiếp mạch lạc (nhắc lại diễn biến trước đó nếu phù hợp), giữ nhất quán năm sinh/CLB và tránh lặp lại y hệt phần giới thiệu sơ khai.",
    ...lines,
  ].join("\n");

  return { matchedPlayers, historySummaryPrompt };
}

export async function updatePlayerProfileManual(
  updated: PlayerProfileRecord,
): Promise<PlayerProfileRecord[]> {
  const profiles = await readPlayerProfiles();
  const idx = profiles.findIndex((p) => p.id === updated.id);
  const nextRecord: PlayerProfileRecord = {
    ...updated,
    aliases: Array.from(
      new Set([...updated.aliases, ...buildAliases(updated.displayName)]),
    ),
    updatedAt: new Date().toISOString(),
  };
  if (idx >= 0) {
    profiles[idx] = nextRecord;
  } else {
    profiles.push(nextRecord);
  }
  await writePlayerProfiles(profiles);
  return profiles;
}
