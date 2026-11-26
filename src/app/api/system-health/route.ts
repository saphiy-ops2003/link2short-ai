import { execSync } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { publicRoot } from "@/lib/jobs";
import { hasActiveRenderJob } from "@/lib/render-queue";
import type {
  ApiServiceHealth,
  ElevenLabsQuotaInfo,
  StorageHealthInfo,
  SystemHealthReport,
} from "@/types/video";

function maskSecret(val: string | undefined): string {
  const clean = val?.trim() ?? "";
  if (!clean) {
    return "Chưa cấu hình";
  }
  if (clean.length <= 8) {
    return "****";
  }
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
}

async function fetchElevenLabsQuota(
  apiKey: string | undefined,
): Promise<ElevenLabsQuotaInfo> {
  const clean = apiKey?.trim();
  if (!clean) {
    return {
      available: false,
      tier: "Chưa cấu hình",
      characterCount: 0,
      characterLimit: 0,
      remainingCharacters: 0,
      estimatedRemainingVideos: 0,
      nextResetDate: null,
      error: "Chưa khai báo ELEVENLABS_API_KEY.",
    };
  }

  try {
    const res = await fetch("https://api.elevenlabs.io/v1/user/subscription", {
      headers: { "xi-api-key": clean },
      signal: AbortSignal.timeout(4500),
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        available: false,
        tier: "Không xác định",
        characterCount: 0,
        characterLimit: 0,
        remainingCharacters: 0,
        estimatedRemainingVideos: 0,
        nextResetDate: null,
        error: `Lỗi HTTP ${res.status} từ ElevenLabs.`,
      };
    }

    const data = (await res.json()) as {
      tier?: string;
      character_count?: number;
      character_limit?: number;
      next_character_count_reset_unix?: number | null;
    };

    const characterCount = Math.max(0, Number(data.character_count ?? 0));
    const characterLimit = Math.max(0, Number(data.character_limit ?? 0));
    const remainingCharacters = Math.max(0, characterLimit - characterCount);
    const estimatedRemainingVideos = Math.floor(remainingCharacters / 750);
    const resetUnix = data.next_character_count_reset_unix;
    const nextResetDate =
      typeof resetUnix === "number" && Number.isFinite(resetUnix) && resetUnix > 0
        ? new Date(resetUnix * 1000).toLocaleString("vi-VN", {
            timeZone: "Asia/Ho_Chi_Minh",
          })
        : null;

    return {
      available: true,
      tier: data.tier?.trim() || "Standard",
      characterCount,
      characterLimit,
      remainingCharacters,
      estimatedRemainingVideos,
      nextResetDate,
    };
  } catch (err) {
    return {
      available: false,
      tier: "Không xác định",
      characterCount: 0,
      characterLimit: 0,
      remainingCharacters: 0,
      estimatedRemainingVideos: 0,
      nextResetDate: null,
      error: err instanceof Error ? err.message : "Không kết nối được ElevenLabs.",
    };
  }
}

async function pingGemini(key: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`,
      { signal: AbortSignal.timeout(4500), cache: "no-store" },
    );
    return res.ok
      ? { ok: true, message: "Kết nối tốt" }
      : { ok: false, message: `Lỗi HTTP ${res.status}` };
  } catch {
    return { ok: false, message: "Hết thời gian chờ kết nối" };
  }
}

async function pingXai(key: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch("https://api.x.ai/v1/models", {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(4500),
      cache: "no-store",
    });
    return res.ok
      ? { ok: true, message: "Kết nối tốt" }
      : { ok: false, message: `Lỗi HTTP ${res.status}` };
  } catch {
    return { ok: false, message: "Hết thời gian chờ kết nối" };
  }
}

async function pingElevenLabsVoice(
  apiKey: string,
  voiceId: string,
): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`,
      {
        headers: { "xi-api-key": apiKey },
        signal: AbortSignal.timeout(4500),
        cache: "no-store",
      },
    );
    return res.ok
      ? { ok: true, message: "Voice ID hợp lệ" }
      : { ok: false, message: `Voice ID lỗi (${res.status})` };
  } catch {
    return { ok: false, message: "Không kiểm tra được Voice ID" };
  }
}

async function pingSerper(key: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch("https://google.serper.dev/news", {
      method: "POST",
      headers: {
        "X-API-KEY": key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ q: "bóng đá", gl: "vn", num: 1 }),
      signal: AbortSignal.timeout(4500),
      cache: "no-store",
    });
    return res.ok
      ? { ok: true, message: "Kết nối tốt" }
      : { ok: false, message: `Lỗi HTTP ${res.status}` };
  } catch {
    return { ok: false, message: "Hết thời gian chờ kết nối" };
  }
}

async function measureDirectory(
  dirPath: string,
  countOnlyExt?: string,
): Promise<{ fileCount: number; matchExtCount: number; sizeBytes: number }> {
  let fileCount = 0;
  let matchExtCount = 0;
  let sizeBytes = 0;

  async function walk(current: string) {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        try {
          const info = await stat(fullPath);
          fileCount += 1;
          sizeBytes += info.size;
          if (!countOnlyExt || entry.name.toLowerCase().endsWith(countOnlyExt)) {
            matchExtCount += 1;
          }
        } catch {
          // ignore file removed concurrently
        }
      }
    }
  }

  await walk(dirPath);
  return { fileCount, matchExtCount, sizeBytes };
}

function checkFfmpegAvailable(): boolean {
  try {
    execSync("ffmpeg -version", { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const isLive = url.searchParams.get("live") === "true";

  const geminiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
  const elevenKey = process.env.ELEVENLABS_API_KEY?.trim() ?? "";
  const elevenVoiceId = process.env.ELEVENLABS_VOICE_ID?.trim() ?? "";
  const serperKey = process.env.SERPER_API_KEY?.trim() ?? "";
  const xaiKey = process.env.XAI_API_KEY?.trim() ?? "";

  const [elevenLabs, tempStats, outputStats] = await Promise.all([
    fetchElevenLabsQuota(elevenKey),
    measureDirectory(path.join(publicRoot(), "temp")),
    measureDirectory(path.join(publicRoot(), "output"), ".mp4"),
  ]);

  let geminiLive: { ok: boolean; message: string } | null = null;
  let xaiLive: { ok: boolean; message: string } | null = null;
  let voiceLive: { ok: boolean; message: string } | null = null;
  let serperLive: { ok: boolean; message: string } | null = null;

  if (isLive) {
    [geminiLive, xaiLive, voiceLive, serperLive] = await Promise.all([
      geminiKey ? pingGemini(geminiKey) : Promise.resolve(null),
      xaiKey ? pingXai(xaiKey) : Promise.resolve(null),
      elevenKey && elevenVoiceId
        ? pingElevenLabsVoice(elevenKey, elevenVoiceId)
        : Promise.resolve(null),
      serperKey ? pingSerper(serperKey) : Promise.resolve(null),
    ]);
  }

  const services: ApiServiceHealth[] = [
    {
      keyName: "GEMINI_API_KEY",
      label: "Gemini AI (Phân tích & Kịch bản)",
      configured: Boolean(geminiKey),
      maskedKey: maskSecret(geminiKey),
      liveStatus: !geminiKey
        ? "error"
        : geminiLive
          ? geminiLive.ok
            ? "ok"
            : "error"
          : "untested",
      message: !geminiKey
        ? "Chưa cấu hình"
        : geminiLive
          ? geminiLive.message
          : "Đã cấu hình",
    },
    {
      keyName: "ELEVENLABS_API_KEY",
      label: "ElevenLabs TTS (Giọng đọc)",
      configured: Boolean(elevenKey),
      maskedKey: maskSecret(elevenKey),
      liveStatus: !elevenKey ? "error" : elevenLabs.available ? "ok" : "error",
      message: !elevenKey
        ? "Chưa cấu hình"
        : elevenLabs.available
          ? "Kết nối tốt"
          : (elevenLabs.error ?? "Không kiểm tra được"),
    },
    {
      keyName: "ELEVENLABS_VOICE_ID",
      label: "ElevenLabs Voice ID mặc định",
      configured: Boolean(elevenVoiceId),
      maskedKey: maskSecret(elevenVoiceId),
      liveStatus: !elevenVoiceId
        ? "untested"
        : voiceLive
          ? voiceLive.ok
            ? "ok"
            : "error"
          : "untested",
      message: !elevenVoiceId
        ? "Chưa cấu hình (dùng giọng mặc định)"
        : voiceLive
          ? voiceLive.message
          : "Đã cấu hình",
    },
    {
      keyName: "SERPER_API_KEY",
      label: "Serper Search & News (Đa nguồn)",
      configured: Boolean(serperKey),
      maskedKey: maskSecret(serperKey),
      liveStatus: !serperKey
        ? "error"
        : serperLive
          ? serperLive.ok
            ? "ok"
            : "error"
          : "untested",
      message: !serperKey
        ? "Chưa cấu hình"
        : serperLive
          ? serperLive.message
          : "Đã cấu hình",
    },
    {
      keyName: "XAI_API_KEY",
      label: "xAI Grok (Tạo ảnh AI)",
      configured: Boolean(xaiKey),
      maskedKey: maskSecret(xaiKey),
      liveStatus: !xaiKey
        ? "error"
        : xaiLive
          ? xaiLive.ok
            ? "ok"
            : "error"
          : "untested",
      message: !xaiKey
        ? "Chưa cấu hình"
        : xaiLive
          ? xaiLive.message
          : "Đã cấu hình",
    },
  ];

  const storage: StorageHealthInfo = {
    tempFileCount: tempStats.fileCount,
    tempSizeBytes: tempStats.sizeBytes,
    outputVideoCount: outputStats.matchExtCount,
    outputSizeBytes: outputStats.sizeBytes,
    hasActiveRenderJob: hasActiveRenderJob(),
    ffmpegAvailable: checkFfmpegAvailable(),
  };

  let overallStatus: SystemHealthReport["overallStatus"] = "healthy";
  if (
    !geminiKey ||
    !elevenKey ||
    (elevenLabs.available && elevenLabs.remainingCharacters <= 0)
  ) {
    overallStatus = "critical";
  } else if (
    (elevenLabs.available && elevenLabs.remainingCharacters < 2000) ||
    !serperKey ||
    !xaiKey ||
    storage.tempSizeBytes > 500 * 1024 * 1024
  ) {
    overallStatus = "warning";
  }

  const report: SystemHealthReport = {
    checkedAt: new Date().toISOString(),
    overallStatus,
    elevenLabs,
    services,
    storage,
  };

  return Response.json(report, {
    headers: { "Cache-Control": "no-store" },
  });
}
