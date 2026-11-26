import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { publicRoot } from "@/lib/jobs";

export async function GET() {
  try {
    const bgmDir = path.join(publicRoot(), "bgm");
    if (!existsSync(bgmDir)) {
      return Response.json({ tracks: [] });
    }
    const entries = await readdir(bgmDir, { withFileTypes: true });
    const tracks = entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".mp3"))
      .map((e) => ({
        fileName: e.name,
        url: `/bgm/${encodeURIComponent(e.name)}`,
      }));
    return Response.json({ tracks });
  } catch {
    return Response.json({ tracks: [] });
  }
}
