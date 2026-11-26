import { Composition, Still, type CalculateMetadataFunction } from "remotion";
import { DEFAULT_WATERMARK_CONFIG } from "../types/video";
import { DEFAULT_SUBTITLE_STYLE } from "./fonts";
import {
  ShortVideo,
  VIDEO_FPS,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
  type ShortVideoProps,
} from "./ShortVideo";
import { VideoCover, type VideoCoverProps } from "./VideoCover";
import { ThumbnailCover, type ThumbnailCoverProps } from "./ThumbnailCover";

const calculateMetadata: CalculateMetadataFunction<ShortVideoProps> = ({ props }) => {
  const totalFrames = props.scenes.reduce(
    (sum, scene) => sum + Math.max(1, Math.round(scene.durationInFrames)),
    0,
  );

  return {
    durationInFrames: Math.max(30, totalFrames),
    fps: VIDEO_FPS,
    width: VIDEO_WIDTH,
    height: VIDEO_HEIGHT,
  };
};

const DEFAULT_PROPS: ShortVideoProps = {
  scenes: [
    {
      narration: "Link2Short AI tạo video dọc nhanh chóng",
      imageUrl: "",
      audioUrl: "",
      durationInFrames: 90,
    },
  ],
  subtitleStyle: DEFAULT_SUBTITLE_STYLE,
  showSubtitles: true,
  watermark: DEFAULT_WATERMARK_CONFIG,
};

const DEFAULT_COVER_PROPS: VideoCoverProps = {
  coverImageUrl: "",
  coverHeadline: "TIN NÓNG SÂN CỎ HÔM NAY",
  brandLabel: "⚽ HÓNG BIẾN SÂN CỎ",
};

const DEFAULT_THUMBNAIL_PROPS: ThumbnailCoverProps = {
  coverImageUrl: "",
  thumbnailHeadline: "TIN NÓNG SÂN CỎ HÔM NAY",
  thumbnailBadge: "TIN NÓNG 24H",
  brandLabel: "⚽ HÓNG BIẾN SÂN CỎ",
};

export function RemotionRoot() {
  return (
    <>
      <Composition
        id="ShortVideo"
        component={ShortVideo}
        durationInFrames={90}
        fps={VIDEO_FPS}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
        defaultProps={DEFAULT_PROPS}
        calculateMetadata={calculateMetadata}
      />
      <Still
        id="ThumbnailCover"
        component={ThumbnailCover}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
        defaultProps={DEFAULT_THUMBNAIL_PROPS}
      />
      <Still
        id="VideoCover"
        component={VideoCover}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
        defaultProps={DEFAULT_COVER_PROPS}
      />
    </>
  );
}
