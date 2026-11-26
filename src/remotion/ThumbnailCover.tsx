import { AbsoluteFill, Img } from "remotion";
import { resolveSubtitleFontFamily } from "./fonts";
import { VIDEO_HEIGHT, VIDEO_WIDTH } from "./ShortVideo";
import type { ImageOrientation } from "../types/video";

export interface ThumbnailCoverProps extends Record<string, unknown> {
  coverImageUrl: string;
  imageOrientation?: ImageOrientation;
  thumbnailHeadline: string;
  thumbnailBadge?: string;
  brandLabel?: string;
}

export function ThumbnailCover({
  coverImageUrl,
  imageOrientation,
  thumbnailHeadline,
  thumbnailBadge = "TIN NÓNG 24H",
  brandLabel = "⚽ HÓNG BIẾN SÂN CỎ",
}: ThumbnailCoverProps) {
  const fontFamily = resolveSubtitleFontFamily("montserrat");
  const cleanHeadline = (thumbnailHeadline || "TIN NÓNG BÓNG ĐÁ HÔM NAY")
    .trim()
    .toUpperCase();
  const words = cleanHeadline.split(/\s+/).filter(Boolean);
  const highlightCount = words.length >= 5 ? 3 : Math.min(2, words.length);
  const highlightedPart = words.slice(0, highlightCount).join(" ");
  const restPart = words.slice(highlightCount).join(" ");

  const headlineFontSize = words.length <= 5 ? 90 : words.length <= 8 ? 80 : 72;
  const isVertical = imageOrientation === "vertical";
  const hasQuestion = cleanHeadline.includes("?");
  const curiosityEyebrow = hasQuestion
    ? "❓ BÍ MẬT ĐẰNG SAU LÀ GÌ?"
    : "⚡ XEM NGAY ĐỂ BIẾT SỰ THẬT";

  return (
    <AbsoluteFill
      style={{
        width: VIDEO_WIDTH,
        height: VIDEO_HEIGHT,
        backgroundColor: "#05070c",
        overflow: "hidden",
        fontFamily,
      }}
    >
      {coverImageUrl ? (
        isVertical ? (
          <AbsoluteFill>
            <Img
              src={coverImageUrl}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "center",
                transform: "scale(1.06)",
              }}
            />
          </AbsoluteFill>
        ) : (
          <AbsoluteFill>
            <Img
              src={coverImageUrl}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                filter: "blur(26px) brightness(0.45)",
                transform: "scale(1.14)",
              }}
            />
            <div
              style={{
                position: "absolute",
                top: 170,
                left: 44,
                right: 44,
                height: 860,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 28,
                overflow: "hidden",
                border: "2px solid rgba(250, 204, 21, 0.35)",
                boxShadow: "0 28px 64px rgba(0, 0, 0, 0.78)",
              }}
            >
              <Img
                src={coverImageUrl}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  objectPosition: "center",
                }}
              />
            </div>
          </AbsoluteFill>
        )
      ) : null}

      {/* Lớp phủ tương phản từ đáy lên giữa */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.78) 38%, rgba(0,0,0,0.22) 68%, rgba(0,0,0,0.55) 100%)",
        }}
      />

      {/* Viền phát sáng nhẹ màu vàng kim / đỏ thể thao */}
      <AbsoluteFill
        style={{
          pointerEvents: "none",
          border: "6px solid rgba(250, 204, 21, 0.35)",
          boxShadow: "inset 0 0 60px rgba(220, 38, 38, 0.25)",
        }}
      />

      {/* Huy hiệu kênh + Nhãn đỏ góc trên */}
      <div
        style={{
          position: "absolute",
          top: 90,
          left: 56,
          right: 56,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
        }}
      >
        <div
          style={{
            backgroundColor: "rgba(15, 23, 42, 0.9)",
            border: "2px solid rgba(250, 204, 21, 0.7)",
            borderRadius: 999,
            padding: "14px 28px",
            fontSize: 32,
            fontWeight: 900,
            color: "#FFFFFF",
            letterSpacing: 1.5,
            boxShadow: "0 10px 30px rgba(0,0,0,0.6)",
          }}
        >
          {brandLabel}
        </div>

        <div
          style={{
            backgroundColor: "#DC2626",
            border: "2px solid #FACC15",
            borderRadius: 999,
            padding: "14px 26px",
            fontSize: 30,
            fontWeight: 900,
            color: "#FFFFFF",
            letterSpacing: 1.4,
            boxShadow: "0 10px 30px rgba(220, 38, 38, 0.45)",
          }}
        >
          {thumbnailBadge.toUpperCase()}
        </div>
      </div>

      {/* Tiêu đề CTR vùng an toàn trung tâm dưới */}
      <div
        style={{
          position: "absolute",
          left: 52,
          right: 52,
          bottom: 310,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          textAlign: "center",
          gap: 18,
        }}
      >
        <div
          style={{
            backgroundColor: "rgba(250, 204, 21, 0.95)",
            color: "#090D16",
            borderRadius: 999,
            padding: "10px 28px",
            fontSize: 28,
            fontWeight: 900,
            letterSpacing: 1.5,
            boxShadow: "0 10px 28px rgba(0,0,0,0.65)",
          }}
        >
          {curiosityEyebrow}
        </div>
        <div
          style={{
            backgroundColor: "rgba(5, 8, 18, 0.72)",
            border: "2px solid rgba(250, 204, 21, 0.45)",
            borderRadius: 28,
            padding: "24px 32px",
            fontSize: headlineFontSize,
            lineHeight: 1.15,
            fontWeight: 900,
            textTransform: "uppercase",
            textShadow: "0 8px 28px rgba(0,0,0,0.95), 0 2px 6px rgba(0,0,0,0.9)",
            letterSpacing: 1,
            boxShadow: "0 24px 56px rgba(0,0,0,0.75)",
          }}
        >
          <span style={{ color: "#FACC15" }}>{highlightedPart}</span>
          {restPart ? <span style={{ color: "#FFFFFF" }}>{` ${restPart}`}</span> : null}
        </div>
      </div>
    </AbsoluteFill>
  );
}
