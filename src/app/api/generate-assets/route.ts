import { generateAssets, type AssetRequest } from "@/lib/generate-assets";
import { isJobId } from "@/lib/jobs";
import { PipelineError } from "@/lib/pipeline-error";
import { VOICE_OPTIONS } from "@/lib/options";
import { isSceneMotionType, isSceneTransitionType } from "@/lib/video-effects";
import { clampVoiceSpeed } from "@/lib/voice-storage";
import type {
  ImageOrientation,
  ImageSource,
  SceneMotionType,
  SceneTransitionType,
  SfxType,
  VoiceId,
  WordTiming,
} from "@/types/video";

export const maxDuration = 300;

interface AssetStreamEvent {
  type: "status" | "done" | "error";
  step?: "images" | "voice";
  index?: number;
  total?: number;
  jobId?: string;
  scenes?: Array<{
    imageUrl: string;
    imageSource: ImageSource;
    imageOrientation?: ImageOrientation;
    audioUrl: string;
    durationSec: number;
    audioDurationSec?: number;
    tailPauseSec?: number;
    secondaryImageUrl?: string;
    durationInFrames: number;
    wordTimings: WordTiming[];
  }>;
  error?: string;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Yêu cầu không đọc được." }, { status: 400 });
  }

  const input = parseAssetBody(body);
  if (!input) {
    return Response.json(
      { error: "Thiếu giọng đọc hoặc danh sách cảnh hợp lệ." },
      { status: 400 },
    );
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: AssetStreamEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      try {
        const result = await generateAssets(input, (progress) => {
          send({ type: "status", ...progress });
        });
        send({ type: "done", jobId: result.jobId, scenes: result.scenes });
      } catch (error) {
        console.error(error);
        const message =
          error instanceof PipelineError
            ? error.message
            : "Không tạo được ảnh và giọng đọc. Vui lòng thử lại.";
        send({ type: "error", error: message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function parseAssetBody(value: unknown): AssetRequest | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const body = value as Record<string, unknown>;
  if (!isVoice(body.voice) || !Array.isArray(body.scenes)) {
    return null;
  }
  if (body.scenes.length < 1 || body.scenes.length > 30) {
    return null;
  }

  const scenes: AssetRequest["scenes"] = [];
  for (const item of body.scenes) {
    if (!item || typeof item !== "object") {
      return null;
    }
    const scene = item as Record<string, unknown>;
    if (typeof scene.narration !== "string" || typeof scene.imagePrompt !== "string") {
      return null;
    }
    const id =
      typeof scene.id === "string" && scene.id.trim()
        ? scene.id.trim().slice(0, 64)
        : `scene-${scenes.length + 1}`;
    const narration = scene.narration.trim();
    const imagePrompt = scene.imagePrompt.trim();
    const imageUrl = typeof scene.imageUrl === "string" ? scene.imageUrl.trim() : undefined;
    const imageSource: ImageSource | undefined =
      scene.imageSource === "article" ||
      scene.imageSource === "web-search" ||
      scene.imageSource === "ai" ||
      scene.imageSource === "upload"
        ? scene.imageSource
        : undefined;
    const imageOrientation: ImageOrientation | undefined =
      scene.imageOrientation === "vertical" ||
      scene.imageOrientation === "square" ||
      scene.imageOrientation === "landscape"
        ? scene.imageOrientation
        : undefined;
    const transitionSfx: SfxType | undefined =
      scene.transitionSfx === "none" ||
      scene.transitionSfx === "impact" ||
      scene.transitionSfx === "whoosh" ||
      scene.transitionSfx === "riser" ||
      scene.transitionSfx === "whistle"
        ? scene.transitionSfx
        : undefined;
    const rawSfxVol = Number(scene.sfxVolume);
    const sfxVolume =
      Number.isFinite(rawSfxVol) && rawSfxVol >= 0 && rawSfxVol <= 1
        ? rawSfxVol
        : undefined;
    if (!narration || narration.length > 2000 || !imagePrompt || imagePrompt.length > 2500) {
      console.warn("[generate-assets] Invalid scene narration/imagePrompt length", {
        narrationLen: narration.length,
        imagePromptLen: imagePrompt.length,
      });
      return null;
    }
    const motionType: SceneMotionType | undefined = isSceneMotionType(scene.motionType)
      ? scene.motionType
      : undefined;
    const transitionType: SceneTransitionType | undefined = isSceneTransitionType(
      scene.transitionType,
    )
      ? scene.transitionType
      : undefined;
    const rawCustomDur = Number(scene.customDurationSec);
    const customDurationSec =
      Number.isFinite(rawCustomDur) && rawCustomDur >= 1 && rawCustomDur <= 60
        ? rawCustomDur
        : undefined;
    const secondaryImageUrl =
      typeof scene.secondaryImageUrl === "string" &&
      (scene.secondaryImageUrl.startsWith("/temp/") ||
        /^https?:\/\//i.test(scene.secondaryImageUrl))
        ? scene.secondaryImageUrl.trim()
        : undefined;
    const candidateImages = Array.isArray(scene.candidateImages)
      ? scene.candidateImages
          .filter(
            (c): c is { url: string } =>
              Boolean(c) &&
              typeof c === "object" &&
              typeof (c as Record<string, unknown>).url === "string",
          )
          .slice(0, 6)
      : undefined;
    scenes.push({
      id,
      narration,
      imagePrompt,
      imageUrl,
      imageSource,
      imageOrientation,
      transitionSfx,
      sfxVolume,
      motionType,
      transitionType,
      customDurationSec,
      ...(scene.isCoverImage === true ? { isCoverImage: true } : {}),
      ...(secondaryImageUrl ? { secondaryImageUrl } : {}),
      ...(candidateImages ? { candidateImages } : {}),
    });
  }

  const rawJobId = typeof body.jobId === "string" ? body.jobId.trim() : "";
  const jobId = rawJobId && isJobId(rawJobId) ? rawJobId : undefined;
  const rawVoiceId = typeof body.voiceId === "string" ? body.voiceId.trim() : "";
  const voiceId = /^[a-zA-Z0-9_-]{8,64}$/.test(rawVoiceId) ? rawVoiceId : undefined;
  const ttsProvider =
    body.ttsProvider === "f5-tts" || body.ttsProvider === "elevenlabs"
      ? body.ttsProvider
      : undefined;
  const rawVoiceSpeed = Number(body.voiceSpeed);
  const voiceSpeed = Number.isFinite(rawVoiceSpeed)
    ? clampVoiceSpeed(rawVoiceSpeed)
    : 1.0;
  const customDictionary = parseCustomDictionary(body.customDictionary);
  const rawTargetDuration = Number(body.targetDurationSec);
  const targetDurationSec =
    Number.isFinite(rawTargetDuration) && rawTargetDuration >= 10 && rawTargetDuration <= 240
      ? Math.round(rawTargetDuration)
      : undefined;

  return {
    voice: body.voice,
    voiceId,
    ttsProvider,
    voiceSpeed,
    jobId,
    targetDurationSec,
    customDictionary,
    scenes,
  };
}

function parseCustomDictionary(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const result: Record<string, string> = {};
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(value as Record<string, unknown>)) {
    if (count >= 200) {
      break;
    }
    if (typeof rawVal !== "string") {
      continue;
    }
    const key = rawKey.trim().slice(0, 80);
    const val = rawVal.trim().slice(0, 120);
    if (key && val) {
      result[key] = val;
      count += 1;
    }
  }
  return count > 0 ? result : undefined;
}

function isVoice(value: unknown): value is VoiceId {
  return VOICE_OPTIONS.some((option) => option.id === value);
}
