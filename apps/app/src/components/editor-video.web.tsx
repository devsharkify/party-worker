import { useEffect, useRef, useState } from "react";
import type { EditorVideo } from "./editor-video";

export function useEditorVideo(uri: string): EditorVideo {
  const video = useRef<HTMLVideoElement>(null);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setDuration(0);
    setFailed(false);
  }, [uri]);

  return {
    element: (
      <video
        ref={video}
        src={uri}
        controls
        playsInline
        style={{ width: "100%", height: "100%", objectFit: "contain" }}
        onLoadedMetadata={(e) => {
          const { duration: length, videoWidth } = e.currentTarget;
          setDuration(Number.isFinite(length) ? length : 0);
          // Newer iPhone clips can load with sound but no picture.
          setFailed(videoWidth === 0);
        }}
        onError={() => setFailed(true)}
      />
    ),
    currentTime: () => video.current?.currentTime ?? 0,
    duration,
    failed,
  };
}
