import { AbsoluteFill, Img } from "remotion";
import { resolveSubtitleFontFamily } from "./fonts";
import { VIDEO_HEIGHT, VIDEO_WIDTH } from "./ShortVideo";
import type { ImageOrientation } from "../types/video";

export type VideoCoverProps = {
  coverImageUrl: string;
  imageOrientation?: ImageOrientation;
  coverHeadline: string;
  brandLabel?: string;
};

export function VideoCover({
  coverImageUrl,
  imageOrientation,
  coverHeadline,
  brandLabel = "⚽ HÓNG BIẾN SÂN CỎ",
}: VideoCoverProps) {
  const fontFamily = resolveSubtitleFontFamily("montserrat");
  const cleanHeadline = (coverHeadline || "TIN NÓNG BÓNG ĐÁ HÔM NAY").trim().toUpperCase();
  const words = cleanHeadline.split(/\s+/).filter(Boolean);
  const highlightCount = words.length >= 6 ? 3 : Math.min(2, words.length);
  const highlightedPart = words.slice(0, highlightCount).join(" ");
  const restPart = words.slice(highlightCount).join(" ");

  const headlineFontSize = words.length <= 5 ? 88 : words.length <= 8 ? 80 : 76;
  const isVertical = imageOrientation === "vertical";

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
              }}
            />
          </AbsoluteFill>
        ) : (
          <AbsoluteFill>
            {/* Lớp nền mờ phủ kín 1080x1920 */}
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
            {/* Ảnh chính sắc nét ở nửa trên màn hình */}
            <div
              style={{
                position: "absolute",
                top: 150,
                left: 44,
                right: 44,
                height: 880,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 28,
                overflow: "hidden",
                boxShadow: "0 28px 64px rgba(0, 0, 0, 0.75)",
              }}
            >
              <Img
                src={coverImageUrl}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  objectPosition: "center",
                }}
              />
            </div>
          </AbsoluteFill>
        )
      ) : (
        <AbsoluteFill
          style={{
            background:
              "radial-gradient(circle at 50% 25%, rgba(34, 197, 94, 0.25), rgba(10, 14, 24, 1) 70%)",
          }}
        />
      )}

      {/* Lớp phủ tương phản */}
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to top, rgba(0,0,0,0.95) 18%, rgba(0,0,0,0.45) 55%, rgba(0,0,0,0.65) 100%)",
        }}
      />

      {/* Nhãn thương hiệu thể thao phía trên */}
      <div
        style={{
          position: "absolute",
          top: 76,
          left: 56,
          display: "inline-flex",
          alignItems: "center",
          transform: "rotate(-2deg)",
          backgroundColor: "#22C55E",
          border: "4px solid #FFD700",
          borderRadius: 18,
          padding: "16px 32px",
          boxShadow: "0 14px 32px rgba(0, 0, 0, 0.65)",
        }}
      >
        <span
          style={{
            color: "#05070c",
            fontSize: 38,
            fontWeight: 800,
            letterSpacing: "0.04em",
            lineHeight: 1,
            textTransform: "uppercase",
          }}
        >
          {brandLabel}
        </span>
      </div>

      {/* Tiêu đề chính cỡ lớn ở nửa dưới */}
      <div
        style={{
          position: "absolute",
          left: 56,
          right: 56,
          bottom: 130,
          display: "flex",
          flexDirection: "column",
          gap: 20,
        }}
      >
        <div
          style={{
            width: 140,
            height: 10,
            borderRadius: 999,
            backgroundColor: "#FFD700",
            boxShadow: "0 4px 16px rgba(255, 215, 0, 0.5)",
          }}
        />
        <div
          style={{
            fontSize: headlineFontSize,
            fontWeight: 800,
            lineHeight: 1.15,
            letterSpacing: "-0.01em",
            textTransform: "uppercase",
            wordBreak: "break-word",
            textShadow:
              "-4px -4px 0 #000, 4px -4px 0 #000, -4px 4px 0 #000, 4px 4px 0 #000, 0 12px 30px rgba(0, 0, 0, 0.95)",
          }}
        >
          <span style={{ color: "#FFD700" }}>{highlightedPart}</span>
          {restPart ? <span style={{ color: "#FFFFFF" }}>{` ${restPart}`}</span> : null}
        </div>
      </div>
    </AbsoluteFill>
  );
}
