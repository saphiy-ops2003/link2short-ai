import { BGM_CATALOG } from "@/lib/bgm-catalog";
import { ensureBgmFilesReady } from "@/lib/bgm-generator";

export async function GET() {
  try {
    const bgmUrls = await ensureBgmFilesReady();
    return Response.json({
      tracks: BGM_CATALOG.map((track) => ({
        ...track,
        url: bgmUrls[track.id],
      })),
      bgmUrls,
    });
  } catch (error) {
    console.error("[bgm-assets] Lỗi chuẩn bị nhạc nền:", error);
    return Response.json(
      { error: "Không thể khởi tạo danh mục nhạc nền." },
      { status: 500 },
    );
  }
}
