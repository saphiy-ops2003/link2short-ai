import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isJobId, jobOutputPath, jobTempDir, publicRoot, publicUrl } from "@/lib/jobs";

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
    const rawJobId = formData.get("jobId");
    const rawMode = formData.get("mode");

    if (!(file instanceof File)) {
      return Response.json(
        { error: "Vui lòng chọn một file ảnh hợp lệ." },
        { status: 400 },
      );
    }

    if (file.size === 0 || file.size > MAX_BYTES) {
      return Response.json(
        { error: "Ảnh bìa tải lên phải nhỏ hơn 10MB." },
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

    const jobId =
      typeof rawJobId === "string" && isJobId(rawJobId.trim())
        ? rawJobId.trim()
        : null;
    const mode = typeof rawMode === "string" ? rawMode.trim() : "output";
    const buffer = Buffer.from(await file.arrayBuffer());

    if (jobId && mode !== "temp") {
      const outputDir = path.join(publicRoot(), "output");
      mkdirSync(outputDir, { recursive: true });

      const fileName = `${jobId}-cover.${ext}`;
      const filePath = path.join(outputDir, fileName);
      writeFileSync(filePath, buffer);

      const cleanUrl = publicUrl(path.join("output", fileName));
      const metaPath = jobOutputPath(jobId, "json");
      if (existsSync(metaPath)) {
        try {
          const parsed = JSON.parse(readFileSync(metaPath, "utf8")) as Record<string, unknown>;
          parsed.coverUrl = cleanUrl;
          writeFileSync(metaPath, JSON.stringify(parsed, null, 2), "utf8");
        } catch {
          // ignore metadata update error
        }
      }

      return Response.json({
        coverUrl: `${cleanUrl}?v=${Date.now()}`,
        jobId,
      });
    }

    const tempJobId = jobId ?? crypto.randomUUID();
    const directory = jobTempDir(tempJobId);
    mkdirSync(directory, { recursive: true });

    const fileName = `custom-cover-${Date.now()}.${ext}`;
    const filePath = path.join(directory, fileName);
    writeFileSync(filePath, buffer);

    return Response.json({
      coverUrl: publicUrl(path.join("temp", tempJobId, fileName)),
      jobId: tempJobId,
    });
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "Không thể tải ảnh bìa lên. Vui lòng thử lại." },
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
