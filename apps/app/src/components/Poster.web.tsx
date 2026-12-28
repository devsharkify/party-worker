// Web: draws the design on a canvas with the same code that makes the final file.
import { forwardRef, useEffect, useRef } from "react";
import { View } from "react-native";
import { drawPoster } from "@pw/shared";
import type { PosterProps } from "./Poster";
import { loadPosterPictures, POSTER_FONT, posterContext } from "../lib/poster-canvas.web";
import { colors } from "../theme";

export type { PosterProps };

export const Poster = forwardRef<View, PosterProps>(function Poster(
  { template, person, photoUrl, leaderPhotoUrl, backgroundUrl, width, onPhotoReady },
  ref,
) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { name, designation, area, aiLabel, title } = person;

  useEffect(() => {
    let isCurrent = true;
    void loadPosterPictures(template, { photoUrl, leaderPhotoUrl, backgroundUrl }).then((pictures) => {
      if (!isCurrent || !canvas.current) return;
      drawPoster(posterContext(canvas.current), template, { name, designation, area, aiLabel, title }, pictures, {
        fontFamily: POSTER_FONT,
        transparent: !backgroundUrl,
      });
      onPhotoReady?.();
    });
    return () => {
      isCurrent = false;
    };
  }, [template, name, designation, area, aiLabel, title, photoUrl, leaderPhotoUrl, backgroundUrl, onPhotoReady]);

  const height = (width * template.canvasHeight) / template.canvasWidth;
  return (
    <View ref={ref} style={{ width, height, overflow: "hidden", backgroundColor: backgroundUrl ? colors.bgDeep : "transparent" }}>
      <canvas
        ref={canvas}
        width={template.canvasWidth}
        height={template.canvasHeight}
        role="img"
        aria-label={`${name}, ${area}`}
        style={{ width: "100%", height: "100%", display: "block" }}
      />
    </View>
  );
});
