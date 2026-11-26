import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { publicRoot } from "@/lib/jobs";

const MAX_BYTES = 15 * 1024 * 1024;

const ALLOWED_MIME_EXT: Record<string, "mp3" | "wav"> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
};

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return Response.json(
        { error: "Vui lòng chọn một file nhạc nền .mp3 hoặc .wav hợp lệ." },
        { status: 400 },
      );
    }

    if (file.size === 0 || file.size > MAX_BYTES) {
      return Response.json(
        { error: "File nhạc nền phải nhỏ hơn 15MB." },
        { status: 400 },
      );
    }

    const ext = resolveAudioExtension(file);
    if (!ext) {
      return Response.json(
        { error: "Chỉ hỗ trợ file nhạc định dạng .mp3 hoặc .wav." },
        { status: 400 },
      );
    }

    const bgmDir = path.join(publicRoot(), "audio", "bgm");
    await mkdir(bgmDir, { recursive: true });

    const fileName = `custom-${Date.now()}.${ext}`;
    const filePath = path.join(bgmDir, fileName);
    const buffer = Buffer.from(await file.arrayBuffer());
    await writeFile(filePath, buffer);

    return Response.json({
      bgmUrl: `/audio/bgm/${fileName}`,
    });
  } catch (error) {
    console.error("[upload-bgm] Lỗi tải nhạc nền:", error);
    return Response.json(
      { error: "Không thể tải lên nhạc nền. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

function resolveAudioExtension(file: File): "mp3" | "wav" | null {
  const byMime = ALLOWED_MIME_EXT[file.type.toLowerCase()];
  if (byMime) {
    return byMime;
  }
  const nameExt = path.extname(file.name).toLowerCase().replace(".", "");
  if (nameExt === "mp3" || nameExt === "wav") {
    return nameExt;
  }
  return null;
}
