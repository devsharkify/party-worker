"use client";
import { useEffect, useRef } from "react";
import { drawPoster, type PosterContext, type PosterPerson, type TemplateShape } from "@pw/shared";
import { useLeaderPhoto } from "./leader-photo";
import { FONT, loadPictures } from "./pictures";

/** Draws a design with the same code that makes the workers' posters. */
export function PosterCanvas({ template, person, backgroundUrl, className }: {
  template: TemplateShape;
  person: PosterPerson;
  backgroundUrl?: string;
  className?: string;
}) {
  const { url: leaderUrl } = useLeaderPhoto();
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let isCurrent = true;
    void loadPictures(template.zones, backgroundUrl, leaderUrl).then((pictures) => {
      const ctx = canvas.current?.getContext("2d");
      if (!isCurrent || !ctx) return;
      drawPoster(ctx as unknown as PosterContext, template, person, pictures, { fontFamily: FONT });
    });
    return () => {
      isCurrent = false;
    };
  }, [template, person, backgroundUrl, leaderUrl]);

  return (
    <canvas
      ref={canvas}
      width={template.canvasWidth}
      height={template.canvasHeight}
      className={className}
      aria-hidden
    />
  );
}
