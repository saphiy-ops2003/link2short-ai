import { ensureSfxFilesReady } from "@/lib/sfx-generator";

export async function GET() {
  try {
    const sfxUrls = await ensureSfxFilesReady();
    return Response.json({ sfxUrls });
  } catch (error) {
    console.error("[sfx-assets] Error:", error);
    return Response.json(
      { error: "Không khởi tạo được thư viện hiệu ứng âm thanh SFX." },
      { status: 500 },
    );
  }
}
