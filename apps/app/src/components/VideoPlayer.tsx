// Native fallback: shows the video thumbnail + worker identity overlay.
// Full native video playback requires expo-av (not yet installed).
// A "play" tap opens the source URL in the system browser/player.
import { forwardRef, useImperativeHandle } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { mediaWindow, type PosterPerson, type TemplateShape } from "@pw/shared";
import { Feather } from "@expo/vector-icons";
import { Image } from "expo-image";
import { Poster } from "./Poster";

export interface VideoPlayerHandle {
  getVideoElement(): null;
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
  { sourceUrl, thumbnailUrl, photoUrl, leaderPhotoUrl, template, person, width, isFinished = false },
  ref,
) {
  useImperativeHandle(ref, () => ({ getVideoElement: () => null }));
  // A design with a window draws the cover picture there itself.
  const hasWindow = !isFinished && !!mediaWindow(template);

  return (
    <View style={[st.wrap, { width, height: (width * template.canvasHeight) / template.canvasWidth }]}>
      {/* Thumbnail as static preview */}
      {hasWindow ? null : (
        <Image source={{ uri: thumbnailUrl ?? sourceUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
      )}

      {/* Tap-to-play overlay */}
      <Pressable
        style={st.playOverlay}
        onPress={() => void Linking.openURL(sourceUrl).catch(() => undefined)}
      >
        <View style={st.playBtn}>
          <Feather name="play" size={22} color="#fff" />
        </View>
      </Pressable>

      {isFinished ? null : (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Poster template={template} person={person} photoUrl={photoUrl} leaderPhotoUrl={leaderPhotoUrl} backgroundUrl={hasWindow ? thumbnailUrl : null} width={width} />
        </View>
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
  },
  playOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  playBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "rgba(255,255,255,0.85)",
    alignItems: "center",
    justifyContent: "center",
  },
});
