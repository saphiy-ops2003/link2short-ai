import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { WORDS_PER_SECOND } from "@/types/video";

export const maxDuration = 45;

const GEMINI_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"] as const;

const FILL_VISUAL_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ["narration"],
  properties: {
    narration: {
      type: Type.STRING,
      description: "Đoạn bình luận thể thao tiếng Việt tự nhiên, không markdown.",
    },
  },
};

const SPLIT_SCENE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ["part1Narration", "part2Narration", "part2ImageSearchQuery"],
  properties: {
    part1Narration: {
      type: Type.STRING,
      description: "Câu thoại phần 1 (10-15 từ tiếng Việt).",
    },
    part2Narration: {
      type: Type.STRING,
      description: "Câu thoại phần 2 nối tiếp tự nhiên (10-15 từ tiếng Việt).",
    },
    part2ImageSearchQuery: {
      type: Type.STRING,
      description: "Từ khóa tìm ảnh thực tế góc máy khác hoặc cận cảnh cầu thủ/HLV cho phần 2.",
    },
  },
};

export async function POST(request: Request) {
  try {
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== "object") {
      return Response.json({ error: "Dữ liệu yêu cầu không hợp lệ." }, { status: 400 });
    }
    const body = raw as Record<string, unknown>;
    const mode = body.mode;

    if (mode === "fill-visual") {
      const articleTitle = str(body.articleTitle, 200);
      const articleSummary = str(body.articleSummary, 1500);
      const prevNarration = str(body.prevNarration, 400);
      const nextNarration = str(body.nextNarration, 400);
      const imageCaptionOrQuery = str(body.imageCaptionOrQuery, 300);
      const rawDur = Number(body.targetDurationSec);
      const targetDurationSec =
        Number.isFinite(rawDur) && rawDur >= 2 && rawDur <= 30 ? rawDur : 5;
      const targetWords = Math.max(6, Math.round(targetDurationSec * WORDS_PER_SECOND));

      const prompt = [
        'Bạn là biên tập viên kênh tin thể thao "Hóng Biến Sân Cỏ" (@hongbiensanco).',
        `Tiêu đề bài báo: ${articleTitle || "Tin nóng sân cỏ"}`,
        articleSummary ? `Tóm tắt bối cảnh: ${articleSummary}` : "",
        prevNarration ? `Câu thoại trước đó: "${prevNarration}"` : "",
        nextNarration ? `Câu thoại tiếp theo: "${nextNarration}"` : "",
        `Mô tả / từ khóa của ảnh đang hiển thị: "${imageCaptionOrQuery || articleTitle || "Khoảnh khắc trên sân cỏ"}"`,
        `Yêu cầu: Viết ĐÚNG 1 đoạn bình luận thể thao tiếng Việt tự nhiên, nối mượt mạch truyện giữa câu trước và câu sau, mô tả đúng bối cảnh ảnh, dài sát ${targetWords} từ (dao động ${Math.max(5, Math.round(targetWords * 0.9))} - ${Math.round(targetWords * 1.1)} từ) để đọc vừa khít ${targetDurationSec} giây.`,
        'Trả về JSON: {"narration":"..."}',
      ]
        .filter(Boolean)
        .join("\n");

      const aiText = await callAiJson(prompt, FILL_VISUAL_SCHEMA);
      const parsed = safeParseJson(aiText);
      const narration =
        typeof parsed?.narration === "string" && parsed.narration.trim()
          ? parsed.narration.trim()
          : buildFallbackFillNarration(imageCaptionOrQuery || articleTitle, targetWords);

      return Response.json({ narration, targetWords });
    }

    if (mode === "split-long-scene") {
      const articleTitle = str(body.articleTitle, 200);
      const narration = str(body.narration, 1200);
      const imageSearchQuery = str(body.imageSearchQuery, 200);
      if (!narration) {
        return Response.json({ error: "Thiếu lời thoại cần tách cảnh." }, { status: 400 });
      }

      const prompt = [
        'Bạn là biên tập viên kênh tin thể thao "Hóng Biến Sân Cỏ" (@hongbiensanco).',
        `Tiêu đề: ${articleTitle || "Tin nóng bóng đá"}`,
        `Đoạn thoại gốc quá dài (> 6.5 giây trên 1 ảnh): "${narration}"`,
        `Từ khóa ảnh hiện tại: "${imageSearchQuery || narration.slice(0, 80)}"`,
        "Yêu cầu: Tách đoạn thoại trên thành 2 câu thoại ngắn gọn, dứt khoát (mỗi phần khoảng 10-15 từ tiếng Việt, đọc 3.5-5 giây), giữ nguyên thông tin sự kiện, không làm đứt mạch đọc. Đồng thời gợi ý part2ImageSearchQuery là góc máy khác hoặc cận cảnh cầu thủ/HLV liên quan cho ảnh thứ 2.",
        'Trả về JSON: {"part1Narration":"...","part2Narration":"...","part2ImageSearchQuery":"..."}',
      ].join("\n");

      const aiText = await callAiJson(prompt, SPLIT_SCENE_SCHEMA);
      const parsed = safeParseJson(aiText);
      const fallback = splitDeterministic(narration, imageSearchQuery);

      const part1Narration =
        typeof parsed?.part1Narration === "string" && parsed.part1Narration.trim()
          ? parsed.part1Narration.trim()
          : fallback.part1Narration;
      const part2Narration =
        typeof parsed?.part2Narration === "string" && parsed.part2Narration.trim()
          ? parsed.part2Narration.trim()
          : fallback.part2Narration;
      const part2ImageSearchQuery =
        typeof parsed?.part2ImageSearchQuery === "string" &&
        parsed.part2ImageSearchQuery.trim()
          ? parsed.part2ImageSearchQuery.trim()
          : fallback.part2ImageSearchQuery;

      return Response.json({
        part1: { narration: part1Narration },
        part2: { narration: part2Narration, imageSearchQuery: part2ImageSearchQuery },
      });
    }

    return Response.json({ error: "Chế độ mode không hợp lệ." }, { status: 400 });
  } catch (error) {
    console.error("[generate-scene-narration] error:", error);
    return Response.json(
      { error: "Không tạo được lời thoại cho cảnh. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

function str(value: unknown, maxLen: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLen) : "";
}

async function callAiJson(prompt: string, schema: Schema): Promise<string | undefined> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    for (const model of GEMINI_MODELS) {
      try {
        const res = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            temperature: 0.7,
            responseMimeType: "application/json",
            responseSchema: schema,
          },
        });
        if (res.text) {
          return res.text;
        }
      } catch {
        // try next Gemini model or Groq fallback
      }
    }
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    for (const model of ["llama-3.3-70b-versatile", "openai/gpt-oss-120b"]) {
      try {
        const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${groqKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model,
            temperature: 0.7,
            messages: [{ role: "user", content: prompt }],
          }),
          signal: AbortSignal.timeout(15_000),
        });
        if (res.ok) {
          const json = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const content = json.choices?.[0]?.message?.content;
          if (content) {
            return content;
          }
        }
      } catch {
        // try next model
      }
    }
  }

  return undefined;
}

function safeParseJson(raw: string | undefined): Record<string, unknown> | null {
  if (!raw) {
    return null;
  }
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) {
    return null;
  }
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function buildFallbackFillNarration(topic: string, targetWords: number): string {
  const cleanTopic = topic.replace(/\s+/g, " ").trim() || "diễn biến nóng trên sân cỏ";
  const base = `Khoảnh khắc đáng chú ý xoay quanh ${cleanTopic}, khiến người hâm mộ bóng đá không thể rời mắt khỏi màn hình.`;
  const words = base.split(/\s+/);
  if (words.length >= targetWords) {
    return words.slice(0, targetWords).join(" ");
  }
  return base;
}

function splitDeterministic(
  narration: string,
  imageSearchQuery: string,
): { part1Narration: string; part2Narration: string; part2ImageSearchQuery: string } {
  const words = narration.replace(/\s+/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length < 4) {
    return {
      part1Narration: narration,
      part2Narration: narration,
      part2ImageSearchQuery: imageSearchQuery || narration.slice(0, 80),
    };
  }
  const mid = Math.ceil(words.length / 2);
  let splitIdx = mid;
  for (let offset = 0; offset <= Math.floor(words.length / 4); offset += 1) {
    const right = mid + offset;
    const left = mid - offset;
    if (right < words.length - 1 && /[,.;!?…]$/.test(words[right - 1] ?? "")) {
      splitIdx = right;
      break;
    }
    if (left > 1 && /[,.;!?…]$/.test(words[left - 1] ?? "")) {
      splitIdx = left;
      break;
    }
  }
  const p1 = words.slice(0, splitIdx).join(" ");
  const p2 = words.slice(splitIdx).join(" ");
  return {
    part1Narration: p1,
    part2Narration: p2,
    part2ImageSearchQuery: imageSearchQuery
      ? `${imageSearchQuery} cận cảnh cầu thủ`
      : p2.slice(0, 80),
  };
}
