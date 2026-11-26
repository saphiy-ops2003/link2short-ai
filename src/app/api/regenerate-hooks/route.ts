import { ApiError, GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  HOOK_OPTION_SCHEMA,
  HOOK_RULES_PROMPT,
  buildFallbackHooks,
  normalizeHookOptions,
} from "@/lib/hook-generator";
import type { HookOption } from "@/types/video";

export const maxDuration = 45;

const REGENERATE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ["hookOptions"],
  properties: {
    hookOptions: {
      type: Type.ARRAY,
      minItems: "4",
      maxItems: "4",
      items: HOOK_OPTION_SCHEMA,
    },
  },
};

const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"] as const;

export async function POST(request: Request) {
  try {
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== "object") {
      return Response.json({ error: "Dữ liệu yêu cầu không hợp lệ." }, { status: 400 });
    }
    const body = raw as Record<string, unknown>;
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
    const articleSummary =
      typeof body.articleSummary === "string"
        ? body.articleSummary.trim().slice(0, 2500)
        : "";
    const currentNarration =
      typeof body.currentNarration === "string"
        ? body.currentNarration.trim().slice(0, 400)
        : "";

    if (!title && !articleSummary && !currentNarration) {
      return Response.json(
        { error: "Thiếu nội dung kịch bản để tạo Hook mới." },
        { status: 400 },
      );
    }

    const hookOptions = await generateFreshHooks(title, articleSummary, currentNarration);
    return Response.json({ hookOptions });
  } catch (error) {
    console.error("[regenerate-hooks] Error:", error);
    return Response.json(
      { error: "Không tạo được 4 Hook mới. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

async function generateFreshHooks(
  title: string,
  articleSummary: string,
  currentNarration: string,
): Promise<HookOption[]> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const groqKey = process.env.GROQ_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  const prompt = [
    title ? `Tiêu đề / Chủ đề: ${title}` : "",
    currentNarration ? `Hook cũ (hãy viết mới hay hơn, không lặp lại): ${currentNarration}` : "",
    articleSummary ? `Tóm tắt nội dung kịch bản:\n${articleSummary}` : "",
    "",
    HOOK_RULES_PROMPT,
  ]
    .filter(Boolean)
    .join("\n");

  let responseText: string | undefined;

  if (geminiKey) {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    for (const model of GEMINI_MODELS) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            systemInstruction:
              'Bạn là chuyên gia viết Hook giữ chân 3 giây đầu cho kênh tin thể thao "Hóng Biến Sân Cỏ" (@hongbiensanco) trên TikTok/Shorts. Chỉ trả về JSON.',
            temperature: 0.9,
            maxOutputTokens: 1200,
            ...(model === "gemini-3.8-flash" ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
            responseMimeType: "application/json",
            responseSchema: REGENERATE_SCHEMA,
            abortSignal: AbortSignal.timeout(15_000),
          },
        });
        if (res.text) {
          responseText = res.text;
          break;
        }
      } catch (err) {
        if (err instanceof ApiError && /API key/i.test(err.message)) {
          break;
        }
      }
    }
  }

  if (!responseText && groqKey) {
    responseText = await tryGroqHooks(prompt, groqKey);
  }

  if (!responseText && openaiKey) {
    responseText = await tryOpenAiHooks(prompt, openaiKey);
  }

  if (responseText) {
    try {
      const fenced = responseText.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
      const parsed = JSON.parse(fenced?.[1] ?? responseText) as { hookOptions?: unknown };
      if (Array.isArray(parsed.hookOptions) && parsed.hookOptions.length > 0) {
        return normalizeHookOptions(parsed.hookOptions, currentNarration || title);
      }
    } catch {
      // fall through to deterministic fallback
    }
  }

  return buildFallbackHooks(currentNarration || title);
}

async function tryGroqHooks(prompt: string, apiKey: string): Promise<string | undefined> {
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        temperature: 0.9,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'Trả về JSON hợp lệ theo dạng {"hookOptions":[{"angle":"curiosity","angleLabel":"Gợi tò mò","spokenHook":"...","visualBannerText":"...","coverHeadline":"...","hookScore":95}]}.',
          },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      return undefined;
    }
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return payload.choices?.[0]?.message?.content;
  } catch {
    return undefined;
  }
}

async function tryOpenAiHooks(prompt: string, apiKey: string): Promise<string | undefined> {
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        temperature: 0.9,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              'Trả về JSON hợp lệ theo dạng {"hookOptions":[{"angle":"curiosity","angleLabel":"Gợi tò mò","spokenHook":"...","visualBannerText":"...","coverHeadline":"...","hookScore":95}]}.',
          },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      return undefined;
    }
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return payload.choices?.[0]?.message?.content;
  } catch {
    return undefined;
  }
}
