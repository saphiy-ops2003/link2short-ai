import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { jobTempDir, publicUrl } from "@/lib/jobs";
import { PipelineError } from "@/lib/pipeline-error";

export interface XaiImageOptions {
  prompt: string;
  sceneId: string;
  jobId: string;
}

export interface XaiImageResult {
  imageUrl: string;
  fileName: string;
  filePath: string;
}

interface XaiImageApiResponse {
  data?: Array<{
    b64_json?: string;
    url?: string;
  }>;
  error?: {
    message?: string;
  };
}

export async function generateXaiImage({
  prompt,
  sceneId,
  jobId,
}: XaiImageOptions): Promise<XaiImageResult> {
  const xaiKey = process.env.XAI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!xaiKey && !openaiKey) {
    throw new PipelineError(
      "Chưa có XAI_API_KEY hoặc OPENAI_API_KEY. Thêm khóa vào file .env.local rồi khởi động lại server.",
      500,
    );
  }

  const finalPrompt = buildPortraitPrompt(prompt);
  let buffer: Buffer | null = null;
  let xaiError: PipelineError | null = null;

  if (xaiKey) {
    try {
      buffer = await fetchXaiImageBuffer(finalPrompt, xaiKey);
    } catch (error) {
      if (error instanceof PipelineError) {
        xaiError = error;
      } else {
        xaiError = new PipelineError("xAI không tạo được ảnh. Đang thử dự phòng.", 502);
      }
      console.warn(`[xai-image] ${xaiError.message}`);
    }
  }

  if (!buffer && openaiKey) {
    buffer = await fetchOpenAiImageBuffer(finalPrompt, openaiKey);
  }

  if (!buffer) {
    buffer = await fetchPicsumFallback(`${sceneId}-${Date.now()}`);
  }

  if (!buffer) {
    throw (
      xaiError ??
      new PipelineError("Không tạo được ảnh minh họa từ xAI hoặc OpenAI. Vui lòng thử lại.", 502)
    );
  }

  const directory = jobTempDir(jobId);
  mkdirSync(directory, { recursive: true });

  const safeScene = sanitizeSceneId(sceneId);
  const fileName = `scene-${safeScene}-${Date.now()}.jpg`;
  const filePath = path.join(directory, fileName);
  writeFileSync(filePath, buffer);

  return {
    imageUrl: publicUrl(path.join("temp", jobId, fileName)),
    fileName,
    filePath,
  };
}

async function fetchXaiImageBuffer(finalPrompt: string, apiKey: string): Promise<Buffer> {
  const model = process.env.XAI_IMAGE_MODEL?.trim() || "grok-2-image";

  const response = await fetch("https://api.x.ai/v1/images/generations", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      prompt: finalPrompt,
      response_format: "b64_json",
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (response.status === 401) {
    throw new PipelineError(
      "XAI_API_KEY không hợp lệ. Kiểm tra lại khóa xAI trong .env.local rồi khởi động lại server.",
      500,
    );
  }

  if (response.status === 402 || response.status === 429) {
    const detail = await readXaiErrorDetail(response);
    throw new PipelineError(
      `Tài khoản xAI đã hết credit hoặc gọi quá nhanh (${response.status})${detail ? `: ${detail}` : "."}`,
      429,
    );
  }

  if (response.status === 400) {
    const detail = await readXaiErrorDetail(response);
    throw new PipelineError(
      `Prompt ảnh bị xAI từ chối theo chính sách nội dung hoặc không hợp lệ (400)${detail ? `: ${detail}` : "."}`,
      400,
    );
  }

  if (!response.ok) {
    const detail = await readXaiErrorDetail(response);
    throw new PipelineError(
      `xAI không tạo được ảnh (${response.status})${detail ? `: ${detail}` : "."}`,
      502,
    );
  }

  const payload = (await response.json()) as XaiImageApiResponse;
  const item = payload.data?.[0];
  let buffer: Buffer | null = null;

  if (item?.b64_json) {
    buffer = Buffer.from(item.b64_json, "base64");
  } else if (item?.url) {
    const imgResponse = await fetch(item.url, {
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
    if (imgResponse.ok) {
      buffer = Buffer.from(await imgResponse.arrayBuffer());
    }
  }

  if (!buffer || buffer.length < 1024) {
    throw new PipelineError("xAI không trả về dữ liệu ảnh hợp lệ. Vui lòng thử lại.", 502);
  }

  return buffer;
}

async function fetchOpenAiImageBuffer(finalPrompt: string, apiKey: string): Promise<Buffer | null> {
  const attempts: Array<{ model: string; size: string }> = [
    { model: "gpt-image-1", size: "1024x1536" },
    { model: "dall-e-3", size: "1024x1792" },
  ];

  for (const cfg of attempts) {
    try {
      const response = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: cfg.model,
          prompt: finalPrompt.slice(0, 1000),
          size: cfg.size,
        }),
        signal: AbortSignal.timeout(45_000),
      });

      if (!response.ok) {
        const detail = await readXaiErrorDetail(response);
        console.warn(`[openai-image] ${cfg.model} failed (${response.status}): ${detail}`);
        continue;
      }

      const payload = (await response.json()) as XaiImageApiResponse;
      const item = payload.data?.[0];
      if (item?.b64_json) {
        const buffer = Buffer.from(item.b64_json, "base64");
        if (buffer.length >= 1024) {
          console.info(`[openai-image] ${cfg.model} succeeded`);
          return buffer;
        }
      } else if (item?.url) {
        const imgResponse = await fetch(item.url, {
          signal: AbortSignal.timeout(30_000),
          cache: "no-store",
        });
        if (imgResponse.ok) {
          const buffer = Buffer.from(await imgResponse.arrayBuffer());
          if (buffer.length >= 1024) {
            console.info(`[openai-image] ${cfg.model} succeeded`);
            return buffer;
          }
        }
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message.slice(0, 120) : "";
      console.warn(`[openai-image] ${cfg.model} error: ${detail}`);
    }
  }

  return null;
}

async function fetchPicsumFallback(seed: string): Promise<Buffer | null> {
  try {
    const response = await fetch(
      `https://picsum.photos/seed/${encodeURIComponent(seed)}/1080/1920`,
      {
        signal: AbortSignal.timeout(20_000),
        cache: "no-store",
      },
    );
    const type = response.headers.get("content-type") ?? "";
    if (response.ok && type.startsWith("image/")) {
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length >= 1024) {
        console.info("[image-fallback] Using picsum.photos 1080x1920");
        return buffer;
      }
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 120) : "";
    console.warn(`[image-fallback] picsum error: ${detail}`);
  }
  return null;
}

function buildPortraitPrompt(rawPrompt: string): string {
  const clean = rawPrompt.replace(/\s+/g, " ").trim();
  const prefix = "Vertical 9:16 aspect ratio, portrait composition, no text, no watermark. ";
  if (/vertical\s*9\s*:\s*16/i.test(clean)) {
    return clean;
  }
  return `${prefix}${clean}`;
}

function sanitizeSceneId(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
  return cleaned || "item";
}

async function readXaiErrorDetail(response: Response): Promise<string> {
  try {
    const text = await response.text();
    const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    if (typeof parsed.error === "string") {
      return parsed.error.slice(0, 160);
    }
    if (parsed.error && typeof parsed.error.message === "string") {
      return parsed.error.message.slice(0, 160);
    }
    if (typeof parsed.message === "string") {
      return parsed.message.slice(0, 160);
    }
    return text.replace(/\s+/g, " ").slice(0, 160);
  } catch {
    return "";
  }
}
