import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isJobId, jobTempDir, publicUrl } from "@/lib/jobs";

const MAX_BYTES = 10 * 1024 * 1024;

const ALLOWED_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
};

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const rawSceneId = formData.get("sceneId");
    const rawJobId = formData.get("jobId");

    if (!(file instanceof File)) {
      return Response.json(
        { error: "Vui lòng chọn một file ảnh hợp lệ." },
        { status: 400 },
      );
    }

    if (file.size === 0 || file.size > MAX_BYTES) {
      return Response.json(
        { error: "Ảnh tải lên phải nhỏ hơn 10MB." },
        { status: 400 },
      );
    }

    const ext = resolveExtension(file);
    if (!ext) {
      return Response.json(
        { error: "Chỉ hỗ trợ ảnh định dạng PNG, JPG, JPEG hoặc WebP." },
        { status: 400 },
      );
    }

    const sceneId =
      typeof rawSceneId === "string" && rawSceneId.trim()
        ? rawSceneId.trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "item"
        : "item";

    const jobId =
      typeof rawJobId === "string" && isJobId(rawJobId.trim())
        ? rawJobId.trim()
        : crypto.randomUUID();

    const directory = jobTempDir(jobId);
    mkdirSync(directory, { recursive: true });

    const timestamp = Date.now();
    const fileName = `upload-scene-${sceneId}-${timestamp}.${ext}`;
    const filePath = path.join(directory, fileName);
    const buffer = Buffer.from(await file.arrayBuffer());
    writeFileSync(filePath, buffer);

    return Response.json({
      imageUrl: publicUrl(path.join("temp", jobId, fileName)),
      jobId,
    });
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "Không thể tải ảnh lên. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

function resolveExtension(file: File): string | null {
  const byMime = ALLOWED_TYPES[file.type.toLowerCase()];
  if (byMime) {
    return byMime;
  }
  const nameExt = path.extname(file.name).toLowerCase().replace(".", "");
  if (nameExt === "png" || nameExt === "jpg" || nameExt === "webp") {
    return nameExt;
  }
  if (nameExt === "jpeg") {
    return "jpg";
  }
  return null;
}
