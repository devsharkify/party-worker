import { BACKDROP_SHADE, FULL_FIT, mediaWindow, WINDOW_FIT, zonesToPaint, type MediaFit, type TemplateShape } from "./layout";

const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);

/** The same rules as drawBackdrop, as ffmpeg steps. `a` is the clip's own width / height. */
function fitClip(from: string, to: string, w: number, h: number, { cropSides, cropHeight, top, focus }: MediaFit): string[] {
  const shape = (w / h).toFixed(5);
  const isClose = `if(gt(a,${shape}),gte(${shape}/a,${(1 - cropSides).toFixed(2)}),gte(a/${shape},${(1 - cropHeight).toFixed(2)}))`;
  const fill = `if(gt(a,${shape}),${h}*a,${w})`;
  const whole = `if(gt(a,${shape}),${w},${h}*a)`;
  const [back, clip, shade] = [`${to}back`, `${to}clip`, `${to}shade`];
  return [
    `[${from}]split[${back}][${clip}]`,
    `[${back}]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}:(iw-ow)/2:(ih-oh)*${focus},setsar=1,drawbox=c=black@${BACKDROP_SHADE}:t=fill[${shade}]`,
    `[${clip}]scale=w='2*ceil(if(${isClose},${fill},${whole})/2)':h=-2,setsar=1[${clip}s]`,
    `[${shade}][${clip}s]overlay=x=(W-w)/2:y='(H-h)*if(gte(h,H),${focus},${top})'[${to}]`,
  ];
}

/** Where the video goes, in whole pixels. H.264 needs even sides. */
export function videoFrame(template: TemplateShape) {
  const media = mediaWindow(template);
  return {
    width: even(template.canvasWidth),
    height: even(template.canvasHeight),
    window: media && { x: Math.round(media.x), y: Math.round(media.y), w: even(media.w), h: even(media.h), radius: media.radius },
  };
}

/**
 * ffmpeg steps that join a clip and a design. Inputs: 0 = clip, 1 = the design as a
 * picture and, for a design with a window, 2 = a filled picture in the window's shape
 * on a see-through ground. Output: [outv].
 */
export function videoDesignFilter(template: TemplateShape): string {
  const { width: w, height: h, window } = videoFrame(template);
  if (!window) {
    return [
      ...fitClip("0:v", "vid", w, h, FULL_FIT),
      `[1:v]scale=${w}:${h}[design]`,
      `[vid][design]overlay=0:0:shortest=1[outv]`,
    ].join(";");
  }
  const label = zonesToPaint(template.zones).find((z) => z.kind === "ai_label")!;
  const top = Math.floor(label.y * h);
  const isLabelCovered = top < window.y + window.h && (label.y + label.h) * h > window.y;
  const box = { x: Math.floor(label.x * w), y: top, w: even(label.w * w), h: even(label.h * h) };
  return [
    `[0:v]split[time][source]`,
    `[1:v]scale=${w}:${h}${isLabelCovered ? ",split[design][copy]" : "[design]"}`,
    // The clip sets the timing; the design covers it completely.
    `[time]scale=${w}:${h},setsar=1,drawbox=c=0x0B1F3A:t=fill[base]`,
    `[base][design]overlay=0:0:shortest=1[under]`,
    ...fitClip("source", "vid", window.w, window.h, WINDOW_FIT),
    `[2:v]scale=${window.w}:${window.h},format=rgba,alphaextract[shape]`,
    `[vid][shape]alphamerge=shortest=1[framed]`,
    `[under][framed]overlay=${window.x}:${window.y}${isLabelCovered ? "[joined]" : "[outv]"}`,
    // The AI label must never disappear behind the video.
    ...(isLabelCovered
      ? [`[copy]crop=${box.w}:${box.h}:${box.x}:${box.y}[label]`, `[joined][label]overlay=${box.x}:${box.y}:shortest=1[outv]`]
      : []),
  ].join(";");
}
