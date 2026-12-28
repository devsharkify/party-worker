import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";

export interface EditorVideo {
  element: React.ReactElement;
  /** Seconds, read at the moment of the tap. */
  currentTime: () => number;
  duration: number;
  failed: boolean;
}

export function useEditorVideo(uri: string): EditorVideo {
  const player = useVideoPlayer(uri);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const subscription = player.addListener("statusChange", ({ status }) => {
      if (status === "readyToPlay") setDuration(player.duration);
      setFailed(status === "error");
    });
    return () => subscription.remove();
  }, [player]);

  return {
    element: <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls />,
    currentTime: () => player.currentTime,
    duration,
    failed,
  };
}
