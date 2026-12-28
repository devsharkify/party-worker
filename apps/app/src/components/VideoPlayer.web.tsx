// Web-only: renders an HTML5 <video> element with the worker identity overlay
// drawn on top as React Native Views (react-native-web maps them to DOM divs).
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";
import { mediaWindow, WINDOW_FIT, wholePictureBox, type PosterPerson, type TemplateShape } from "@pw/shared";
import { Poster } from "./Poster";

export interface VideoPlayerHandle {
  /** Returns the underlying HTMLVideoElement (web only). */
  getVideoElement(): HTMLVideoElement | null;
}

interface Props {
  sourceUrl: string;
  thumbnailUrl?: string | null;
  photoUrl?: string | null;
  leaderPhotoUrl?: string | null;
  template: TemplateShape;
  person: PosterPerson;
  width: number;
  showControls?: boolean;
  /** The clip already contains the design. */
  isFinished?: boolean;
}

const VideoPlayer = forwardRef<VideoPlayerHandle, Props>(function VideoPlayer(
  { sourceUrl, thumbnailUrl, photoUrl, leaderPhotoUrl, template, person, width, showControls = true, isFinished = false },
  ref,
) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [clip, setClip] = useState<{ width: number; height: number }>();
  // A design with a window shows the clip only there.
  const media = isFinished ? null : mediaWindow(template);
  const scale = width / template.canvasWidth;
  const isWhole = !!media && !!clip && !!wholePictureBox(clip.width, clip.height, media.w, media.h, WINDOW_FIT);
  const place = media
    ? {
        left: media.x * scale, top: media.y * scale, width: media.w * scale, height: media.h * scale,
        objectFit: isWhole ? "contain" : "cover", objectPosition: isWhole ? "center" : `50% ${WINDOW_FIT.focus * 100}%`,
      }
    : null;
  const isTelugu = useTranslation().i18n.language !== "en";

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) void video.play().catch(() => setIsPlaying(false));
    else video.pause();
  }

  useImperativeHandle(ref, () => ({
    getVideoElement: () => videoRef.current,
  }));

  return (
    <View style={[st.wrap, { width, height: (width * template.canvasHeight) / template.canvasWidth }]}>
      {/* HTML5 video element — rendered natively by react-native-web */}
      <video
        ref={videoRef}
        src={sourceUrl}
        poster={thumbnailUrl ?? undefined}
        // The browser's own buttons would sit on top of the design.
        controls={showControls && isFinished}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onLoadedMetadata={(e) => setClip({ width: e.currentTarget.videoWidth, height: e.currentTarget.videoHeight })}
        playsInline
        muted={false}
        crossOrigin="anonymous"
        style={{ ...st.video, ...place } as unknown as React.CSSProperties}
      />

      {isFinished ? null : (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Poster template={template} person={person} photoUrl={photoUrl} leaderPhotoUrl={leaderPhotoUrl} width={width} />
        </View>
      )}
      {isFinished ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? (isTelugu ? "ఆపండి" : "Pause") : isTelugu ? "ప్లే చేయండి" : "Play"}
          onPress={togglePlay}
          style={st.playArea}
        >
          {isPlaying ? null : (
            <View style={st.playButton}>
              <Feather name="play" size={28} color="#0B1F3A" />
            </View>
          )}
        </Pressable>
      )}
    </View>
  );
});

export default VideoPlayer;

const st = StyleSheet.create({
  wrap: {
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#000",
    position: "relative",
  },
  playArea: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center" },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    paddingLeft: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.88)",
  },
  video: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
    objectFit: "cover",
  } as object,
});
