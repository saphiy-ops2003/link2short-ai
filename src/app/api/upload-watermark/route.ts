import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { publicRoot } from "@/lib/jobs";

const MAX_BYTES = 5 * 1024 * 1024;

const ALLOWED_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/svg+xml": "svg",
};

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return Response.json(
        { error: "Vui lòng chọn một file ảnh logo hợp lệ." },
        { status: 400 },
      );
    }

    if (file.size === 0 || file.size > MAX_BYTES) {
      return Response.json(
        { error: "Ảnh logo phải nhỏ hơn 5MB." },
        { status: 400 },
      );
    }

    const ext = resolveExtension(file);
    if (!ext) {
      return Response.json(
        { error: "Chỉ hỗ trợ ảnh định dạng PNG, WebP, JPG hoặc SVG." },
        { status: 400 },
      );
    }

    const watermarkDir = path.join(publicRoot(), "watermark");
    mkdirSync(watermarkDir, { recursive: true });

    const fileName = `channel-logo.${ext}`;
    const filePath = path.join(watermarkDir, fileName);
    const buffer = Buffer.from(await file.arrayBuffer());
    writeFileSync(filePath, buffer);

    return Response.json({
      imageUrl: `/watermark/${fileName}?t=${Date.now()}`,
    });
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "Không thể tải lên logo kênh. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

function resolveExtension(file: File): string | null {
  const byMime = ALLOWED_EXTENSIONS[file.type.toLowerCase()];
  if (byMime) {
    return byMime;
  }
  const nameExt = path.extname(file.name).toLowerCase().replace(".", "");
  if (nameExt === "png" || nameExt === "webp" || nameExt === "jpg" || nameExt === "svg") {
    return nameExt;
  }
  if (nameExt === "jpeg") {
    return "jpg";
  }
  return null;
}
