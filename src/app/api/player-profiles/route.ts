import {
  readPlayerProfiles,
  syncPlayerKnowledgeFromOutputs,
  updatePlayerProfileManual,
} from "@/lib/player-knowledge-base";
import type { PlayerProfileRecord } from "@/types/video";

export async function GET() {
  try {
    const profiles = await readPlayerProfiles();
    return Response.json({ profiles });
  } catch (error) {
    console.error("[api/player-profiles] GET error:", error);
    return Response.json(
      { error: "Không đọc được danh sách hồ sơ cầu thủ." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      profile?: PlayerProfileRecord;
    };

    if (body.action === "sync") {
      const result = await syncPlayerKnowledgeFromOutputs();
      return Response.json(result);
    }

    if (body.action === "update" && body.profile?.id && body.profile?.displayName) {
      const profiles = await updatePlayerProfileManual(body.profile);
      return Response.json({ profiles });
    }

    return Response.json({ error: "Yêu cầu không hợp lệ." }, { status: 400 });
  } catch (error) {
    console.error("[api/player-profiles] POST error:", error);
    return Response.json(
      { error: "Không thể cập nhật hồ sơ cầu thủ." },
      { status: 500 },
    );
  }
}
