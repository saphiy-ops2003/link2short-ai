import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { ApiError, GoogleGenAI, Type, type Schema } from "@google/genai";
import { isJobId, jobOutputPath } from "@/lib/jobs";
import type { SocialCopy } from "@/types/video";

export const maxDuration = 60;

interface SocialCopyBody {
  title: string;
  narrations: string[];
  style: string;
  sourceUrl: string;
  jobId?: string;
  channelHandle?: string;
  defaultHashtags?: string[];
}

const SOCIAL_COPY_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ["hooks", "caption", "hashtags", "pinnedComment"],
  properties: {
    hooks: {
      type: Type.ARRAY,
      minItems: "3",
      maxItems: "3",
      items: {
        type: Type.STRING,
        description: "Tiêu đề giật tít tự nhiên bằng tiếng Việt, dưới 70 ký tự, không viết hoa toàn bộ.",
      },
    },
    caption: {
      type: Type.STRING,
      description: "Mô tả ngắn 1-2 câu tóm tắt điểm đắt giá nhất kèm 1 câu hỏi mở cuối bài.",
    },
    hashtags: {
      type: Type.ARRAY,
      minItems: "6",
      maxItems: "8",
      items: {
        type: Type.STRING,
        description: "Hashtag viết liền không dấu, bắt đầu bằng #, kết hợp ngách và phổ biến.",
      },
    },
    pinnedComment: {
      type: Type.STRING,
      description: "Bình luận ghim ngắn gọn kêu gọi theo dõi kênh và thảo luận.",
    },
  },
};

const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"] as const;

export async function POST(request: Request) {
  try {
    const raw: unknown = await request.json();
    const input = parseBody(raw);
    if (!input) {
      return Response.json(
        { error: "Thiếu nội dung kịch bản để tạo gợi ý đăng mạng xã hội." },
        { status: 400 },
      );
    }

    const socialCopy = await generateSocialCopy(input);

    if (input.jobId) {
      await attachSocialCopyToMetadata(input.jobId, socialCopy);
    }

    return Response.json(socialCopy);
  } catch (error) {
    console.error(error);
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Không tạo được gợi ý tiêu đề và hashtag. Vui lòng thử lại.";
    return Response.json({ error: message }, { status: 500 });
  }
}

async function generateSocialCopy(input: SocialCopyBody): Promise<SocialCopy> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!geminiKey && !groqKey && !openaiKey) {
    throw new Error(
      "Chưa có GEMINI_API_KEY, GROQ_API_KEY hoặc OPENAI_API_KEY trong .env.local để tạo gợi ý nội dung.",
    );
  }

  const prompt = buildPrompt(input);
  let responseText: string | undefined;

  if (geminiKey) {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    for (const model of GEMINI_MODELS) {
      const timeoutMs = model === "gemini-3.8-flash" ? 15_000 : 30_000;
      try {
        const response = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              'Bạn là biên tập viên mạng xã hội cho kênh tin thể thao "Hóng Biến Sân Cỏ" (@hongbiensanco) trên TikTok & YouTube Shorts. Viết sôi nổi, bắt trend cộng đồng bóng đá Việt Nam, đúng sự thật từ kịch bản.',
            temperature: 0.8,
            maxOutputTokens: 1024,
            ...(model === "gemini-3.8-flash" ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
            responseMimeType: "application/json",
            responseSchema: SOCIAL_COPY_SCHEMA,
            abortSignal: AbortSignal.timeout(timeoutMs),
          },
        });
        responseText = response.text;
        if (responseText) {
          break;
        }
      } catch (error) {
        const status = error instanceof ApiError ? error.status : "ERR";
        console.warn(`[social-copy] ${model} failed (${status})`);
        if (error instanceof ApiError && /API key/i.test(error.message)) {
          if (groqKey || openaiKey) {
            break;
          }
          throw new Error("GEMINI_API_KEY không hợp lệ. Kiểm tra lại khóa trong .env.local.");
        }
      }
    }
  }

  if (!responseText && groqKey) {
    responseText = await generateSocialCopyWithGroq(prompt, groqKey);
  }

  if (!responseText && openaiKey) {
    responseText = await generateSocialCopyWithOpenAi(prompt, openaiKey);
  }

  if (!responseText) {
    throw new Error("AI đang bận, chưa tạo được gợi ý đăng bài. Vui lòng thử lại.");
  }

  const parsed = normalizeSocialCopy(
    responseText,
    input.channelHandle,
    input.defaultHashtags,
  );
  if (!parsed) {
    throw new Error("Dữ liệu gợi ý trả về chưa đúng định dạng. Vui lòng thử lại.");
  }

  return parsed;
}

async function generateSocialCopyWithGroq(prompt: string, apiKey: string): Promise<string | undefined> {
  const models = await pickGroqSocialModels(apiKey);
  for (const model of models) {
    try {
      const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: 0.8,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content:
                'Bạn là biên tập viên kênh tin thể thao "Hóng Biến Sân Cỏ" (@hongbiensanco) trên TikTok & YouTube Shorts. Chỉ trả về JSON hợp lệ theo cấu trúc: {"hooks":["...","...","..."],"caption":"...","hashtags":["#hongbiensanco","#bongda","..."]}.',
            },
            { role: "user", content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!response.ok) {
        continue;
      }
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = payload.choices?.[0]?.message?.content;
      if (content) {
        return content;
      }
    } catch {
      // try next model
    }
  }
  return undefined;
}

async function pickGroqSocialModels(apiKey: string): Promise<string[]> {
  try {
    const response = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      return ["llama-3.3-70b-versatile", "openai/gpt-oss-120b"];
    }
    const payload = (await response.json()) as {
      data?: Array<{ id?: string; active?: boolean }>;
    };
    const available = (payload.data ?? [])
      .filter((m) => m.id && m.active !== false)
      .map((m) => m.id as string)
      .filter((id) => !/whisper|guard|tts|playai|orpheus|prompt-guard/i.test(id));
    return available.slice(0, 3);
  } catch {
    return ["llama-3.3-70b-versatile", "openai/gpt-oss-120b"];
  }
}

async function generateSocialCopyWithOpenAi(prompt: string, apiKey: string): Promise<string | undefined> {
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.8,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'Bạn là biên tập viên kênh tin thể thao "Hóng Biến Sân Cỏ" (@hongbiensanco) trên TikTok & YouTube Shorts. Chỉ trả về JSON hợp lệ theo cấu trúc: {"hooks":["...","...","..."],"caption":"...","hashtags":["#hongbiensanco","#bongda","..."]}.',
          },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) {
      return undefined;
    }
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return payload.choices?.[0]?.message?.content;
  } catch {
    return undefined;
  }
}

function buildPrompt(input: SocialCopyBody): string {
  const handle = input.channelHandle?.trim() || "@hongbiensanco";
  const baseTags =
    input.defaultHashtags && input.defaultHashtags.length > 0
      ? input.defaultHashtags.join(", ")
      : "#hongbiensanco";
  const script = input.narrations.map((line, idx) => `${idx + 1}. ${line}`).join("\n");
  return [
    `Kênh: ${handle}`,
    `Tiêu đề gốc: ${input.title || "Tin nóng sân cỏ"}`,
    `Phong cách: ${input.style}`,
    input.sourceUrl ? `Nguồn: ${input.sourceUrl}` : "",
    "Lời thoại các cảnh:",
    script,
    "",
    "Hãy tạo:",
    "- hooks: Đúng 3 tiêu đề giật tít, bắt trend cộng đồng bóng đá Việt Nam (< 70 ký tự, không viết hoa toàn bộ câu).",
    "- caption: Mô tả sôi nổi 1-2 câu tóm tắt điểm đắt giá nhất của tin + 1 câu hỏi mở cuối bài để kéo fan vào bình luận tranh luận.",
    `- hashtags: Từ 6 đến 8 hashtag viết liền không dấu, bắt đầu bằng #, BẮT BUỘC gồm: ${baseTags}, 3-4 hashtag sát nội dung bài báo và 2-3 hashtag tăng đề xuất (#tinthethao, #shorts, #xuhuong).`,
    `- pinnedComment: 1 bình luận ghim ngắn gọn mang dấu ấn kênh ${handle}, đặt câu hỏi kích thích fan bình luận.`,
  ]
    .filter(Boolean)
    .join("\n");
}

function normalizeSocialCopy(
  rawText: string,
  channelHandle = "@hongbiensanco",
  defaultHashtags: string[] = ["#hongbiensanco"],
): SocialCopy | null {
  try {
    const parsed = JSON.parse(rawText) as Partial<SocialCopy>;
    const hooks = Array.isArray(parsed.hooks)
      ? parsed.hooks
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.replace(/\s+/g, " ").trim().slice(0, 90))
          .filter(Boolean)
          .slice(0, 3)
      : [];
    const caption =
      typeof parsed.caption === "string" ? parsed.caption.replace(/\s+/g, " ").trim() : "";
    const rawHashtags = Array.isArray(parsed.hashtags)
      ? parsed.hashtags
          .filter((item): item is string => typeof item === "string")
          .map((item) => formatHashtag(item))
          .filter(Boolean)
      : [];

    if (hooks.length === 0 || !caption) {
      return null;
    }

    const formattedDefaults = defaultHashtags.map((tag) => formatHashtag(tag)).filter(Boolean);
    const deduped = Array.from(
      new Set([...formattedDefaults, ...rawHashtags, "#tinthethao", "#shorts", "#xuhuong"]),
    ).slice(0, 8);

    const pinnedComment =
      typeof parsed.pinnedComment === "string" && parsed.pinnedComment.trim()
        ? parsed.pinnedComment.trim().slice(0, 220)
        : `👉 Theo dõi ngay ${channelHandle} để không bỏ lỡ tin nóng mỗi ngày! Anh em nghĩ sao về diễn biến này?`;

    return {
      hooks,
      caption,
      hashtags: deduped,
      pinnedComment,
    };
  } catch {
    return null;
  }
}

function formatHashtag(value: string): string {
  const noAccents = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
  const clean = noAccents.replace(/^#+/, "").replace(/[^a-zA-Z0-9_]/g, "");
  return clean ? `#${clean.toLowerCase()}` : "";
}

async function attachSocialCopyToMetadata(jobId: string, socialCopy: SocialCopy): Promise<void> {
  try {
    const jsonPath = jobOutputPath(jobId, "json");
    if (!existsSync(jsonPath)) {
      return;
    }
    const raw = await readFile(jsonPath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    parsed.socialCopy = socialCopy;
    await writeFile(jsonPath, JSON.stringify(parsed, null, 2), "utf8");
  } catch {
    // Không làm gián đoạn API nếu file metadata chưa tồn tại hoặc đang bận
  }
}

function parseBody(value: unknown): SocialCopyBody | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const title = typeof record.title === "string" ? record.title.trim().slice(0, 200) : "";
  const style = typeof record.style === "string" ? record.style.trim().slice(0, 60) : "news-flash";
  const sourceUrl =
    typeof record.sourceUrl === "string" ? record.sourceUrl.trim().slice(0, 1000) : "";
  const narrations = Array.isArray(record.narrations)
    ? record.narrations
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 15)
    : [];

  if (narrations.length === 0) {
    return null;
  }

  const rawJobId = typeof record.jobId === "string" ? record.jobId.trim() : "";
  const jobId = rawJobId && isJobId(rawJobId) ? rawJobId : undefined;
  const channelHandle =
    typeof record.channelHandle === "string" && record.channelHandle.trim()
      ? record.channelHandle.trim().slice(0, 60)
      : "@hongbiensanco";
  const defaultHashtags = Array.isArray(record.defaultHashtags)
    ? record.defaultHashtags
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .slice(0, 6)
    : ["#hongbiensanco"];

  return { title, narrations, style, sourceUrl, jobId, channelHandle, defaultHashtags };
}
