import { GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  isGeminiApiKeyError,
  resolveGeminiModels,
  supportsThinkingBudgetZero,
} from "@/lib/gemini-client";

export const maxDuration = 20;

const COVER_HEADLINES_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ["headlines"],
  properties: {
    headlines: {
      type: Type.ARRAY,
      minItems: "4",
      maxItems: "4",
      items: {
        type: Type.OBJECT,
        required: ["angle", "text"],
        properties: {
          angle: { type: Type.STRING },
          text: { type: Type.STRING },
        },
      },
    },
  },
};

export interface CoverHeadlineOption {
  angle: string;
  text: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      title?: string;
      narrations?: string[];
      currentHeadline?: string;
    };

    const title = typeof body.title === "string" ? body.title.trim() : "";
    const narrations = Array.isArray(body.narrations)
      ? body.narrations.filter((n): n is string => typeof n === "string").slice(0, 8)
      : [];

    if (!title && narrations.length === 0) {
      return Response.json(
        { error: "Thiếu tiêu đề hoặc nội dung kịch bản để gợi ý chữ ảnh bìa." },
        { status: 400 },
      );
    }

    const prompt = [
      title ? `Tiêu đề bài: ${title}` : "",
      narrations.length > 0
        ? `Tóm tắt lời thoại:\n${narrations.join(" ")}`.slice(0, 1400)
        : "",
      body.currentHeadline?.trim()
        ? `Chữ bìa hiện tại (hãy viết mới hay hơn, tò mò hơn): ${body.currentHeadline.trim()}`
        : "",
      "Hãy tạo đúng 4 phương án chữ đặt lên ảnh bìa dọc 9:16 (TikTok/Shorts) để KÍCH THÍCH TÒ MÒ tối đa khiến người xem phải bấm vào xem ngay:",
      "1. Câu hỏi lửng (dùng dấu ? — khơi gợi bí mật hoặc lý do bất ngờ)",
      "2. Nghịch lý / Cú sốc (tạo đối lập mạnh hoặc dấu ... bỏ lửng)",
      "3. Con số / Chi tiết đắt giá (nhấn mạnh con số hoặc cột mốc gây chú ý)",
      "4. Cảnh báo / Lật kèo (góc nhìn hậu trường hoặc điều ít ai ngờ)",
      "Yêu cầu bắt buộc: mỗi phương án CHỈ 4 đến 7 từ, viết IN HOA tiếng Việt tự nhiên, KHÔNG sáo rỗng, KHÔNG tiết lộ hết kết quả.",
      'Trả về JSON: {"headlines":[{"angle":"Câu hỏi sốc","text":"..."},{"angle":"Nghịch lý","text":"..."},{"angle":"Con số bí ẩn","text":"..."},{"angle":"Lật kèo","text":"..."}]}',
    ]
      .filter(Boolean)
      .join("\n\n");

    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    if (geminiKey) {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const { models, keyInvalid } = await resolveGeminiModels(ai, geminiKey, "fast");
      if (!keyInvalid) {
        for (const model of models) {
          try {
            const response = await ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                temperature: 0.85,
                maxOutputTokens: 512,
                ...(supportsThinkingBudgetZero(model)
                  ? { thinkingConfig: { thinkingBudget: 0 } }
                  : {}),
                responseMimeType: "application/json",
                responseSchema: COVER_HEADLINES_SCHEMA,
                abortSignal: AbortSignal.timeout(8000),
              },
            });
            const raw = response.text?.trim();
            if (!raw) continue;
            const parsed = JSON.parse(raw) as { headlines?: CoverHeadlineOption[] };
            const cleaned = normalizeOptions(parsed.headlines);
            if (cleaned.length > 0) {
              return Response.json({ headlines: cleaned });
            }
          } catch (err) {
            if (isGeminiApiKeyError(err)) break;
          }
        }
      }
    }

    const groqKey = process.env.GROQ_API_KEY?.trim();
    if (groqKey) {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${groqKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          temperature: 0.8,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: prompt }],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        const payload = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const content = payload.choices?.[0]?.message?.content;
        if (content) {
          const parsed = JSON.parse(content) as { headlines?: CoverHeadlineOption[] };
          const cleaned = normalizeOptions(parsed.headlines);
          if (cleaned.length > 0) {
            return Response.json({ headlines: cleaned });
          }
        }
      }
    }

    // Deterministic fallback
    const baseWords = (title || narrations[0] || "TIN NÓNG SÂN CỎ")
      .toUpperCase()
      .split(/\s+/)
      .slice(0, 5)
      .join(" ");
    return Response.json({
      headlines: [
        { angle: "Câu hỏi sốc", text: `VÌ SAO ${baseWords}?` },
        { angle: "Nghịch lý", text: `SỰ THẬT SAU ${baseWords}...` },
        { angle: "Cảnh báo", text: `ĐỪNG BỎ LỠ: ${baseWords}!` },
        { angle: "Lật kèo", text: `CÚ SỐC MỚI: ${baseWords}` },
      ],
    });
  } catch (error) {
    console.error("[generate-cover-headlines] Error:", error);
    return Response.json(
      { error: "Không thể gợi ý chữ ảnh bìa lúc này." },
      { status: 500 },
    );
  }
}

function normalizeOptions(raw: unknown): CoverHeadlineOption[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: CoverHeadlineOption[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const angle = typeof rec.angle === "string" ? rec.angle.trim() : "Gợi ý";
    const text = typeof rec.text === "string" ? rec.text.trim().toUpperCase().slice(0, 90) : "";
    if (!text || seen.has(text)) continue;
    seen.add(text);
    result.push({ angle, text });
  }
  return result.slice(0, 4);
}
