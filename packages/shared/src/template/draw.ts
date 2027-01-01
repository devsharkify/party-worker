import type { TemplateZone } from "../schemas";
import {
  BACKDROP_SHADE, coverCrop, FACE_FOCUS, fitText, FULL_FIT, LINE_HEIGHT, mediaWindow, rayTriangles, slantedCorners,
  WINDOW_FIT, wholePictureBox, zonesToPaint, zoneText,
  type MediaFit, type MediaWindow, type PosterPerson, type TemplateShape,
} from "./layout";

/** The few browser canvas features used here. Written out because this package also builds for the server. */
export interface PosterContext {
  globalAlpha: number;
  globalCompositeOperation: string;
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  lineJoin: string;
  font: string;
  textAlign: string;
  textBaseline: string;
  shadowColor: string;
  shadowBlur: number;
  save(): void;
  restore(): void;
  beginPath(): void;
  closePath(): void;
  clip(): void;
  fill(): void;
  stroke(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  strokeText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): { addColorStop(offset: number, color: string): void };
  drawImage(...args: unknown[]): void;
}

/** A loaded picture and its real size (videos and images report size differently). */
export interface PosterPicture {
  source: unknown;
  width: number;
  height: number;
}

export interface PosterPictures {
  background?: PosterPicture | null;
  photo?: PosterPicture | null;
  logo?: PosterPicture | null;
  leader?: PosterPicture | null;
  /** Uploaded pictures by zone id. */
  images?: Record<string, PosterPicture | undefined>;
}

export interface DrawOptions {
  fontFamily: string;
  /** Where the bold letters have a name of their own, as on the server. */
  boldFontFamily?: string;
  /** Leave the space behind the design see-through, for laying it over a video. */
  transparent?: boolean;
}

interface Box { w: number; h: number }

export function drawPoster(
  ctx: PosterContext,
  template: TemplateShape,
  person: PosterPerson,
  pictures: PosterPictures,
  options: DrawOptions,
): void {
  const { canvasWidth: width, canvasHeight: height } = template;
  const media = mediaWindow(template);
  if (options.transparent) ctx.clearRect(0, 0, width, height);
  else {
    ctx.fillStyle = "#0B1F3A";
    ctx.fillRect(0, 0, width, height);
    if (pictures.background && !media) drawBackdrop(ctx, pictures.background, width, height);
  }
  for (const zone of zonesToPaint(template.zones)) {
    if (zone.kind === "media" && media) {
      if (options.transparent) cutWindow(ctx, media);
      else if (pictures.background) drawInWindow(ctx, pictures.background, media);
    }
    const box = { w: zone.w * width, h: zone.h * height };
    ctx.save();
    ctx.globalAlpha = zone.opacity ?? 1;
    ctx.translate(zone.x * width + box.w / 2, zone.y * height + box.h / 2);
    if (zone.rotation) ctx.rotate((zone.rotation * Math.PI) / 180);
    ctx.translate(-box.w / 2, -box.h / 2);
    drawZone(ctx, zone, box, person, pictures, options);
    ctx.restore();
  }
}

function drawZone(
  ctx: PosterContext,
  zone: TemplateZone,
  box: Box,
  person: PosterPerson,
  pictures: PosterPictures,
  options: DrawOptions,
) {
  if (zone.kind === "photo") return drawPicture(ctx, zone, box, pictures.photo, "#CBD5E1");
  // If the photo cannot be loaded, the party logo takes its place.
  if (zone.kind === "leader") return drawPicture(ctx, pictures.leader ? zone : { ...zone, contain: true }, box, pictures.leader ?? pictures.logo);
  if (zone.kind === "logo") return drawPicture(ctx, zone, box, pictures.logo);
  if (zone.kind === "image") return drawPicture(ctx, zone, box, pictures.images?.[zone.id]);
  if (zone.kind === "media") return paintBorder(ctx, zone, box);
  const text = zoneText(zone, person);
  // An empty field (a worker without a designation) leaves no empty coloured box behind.
  if (zone.kind !== "box" && !text) return;
  paintBackground(ctx, zone, box);
  paintBorder(ctx, zone, box);
  if (text) drawText(ctx, zone, box, text, (zone.bold && options.boldFontFamily) || options.fontFamily);
}

function windowPath(ctx: PosterContext, { w, h, radius }: MediaWindow) {
  roundedPath(ctx, 0, w, h, Math.min(radius, w / 2, h / 2));
}

/** Makes the window see-through, for the video behind the design. */
function cutWindow(ctx: PosterContext, media: MediaWindow) {
  ctx.save();
  ctx.translate(media.x, media.y);
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#000000";
  windowPath(ctx, media);
  ctx.fill();
  ctx.restore();
}

function drawInWindow(ctx: PosterContext, picture: PosterPicture, media: MediaWindow) {
  ctx.save();
  ctx.translate(media.x, media.y);
  windowPath(ctx, media);
  ctx.clip();
  drawBackdrop(ctx, picture, media.w, media.h, WINDOW_FIT);
  ctx.restore();
}

/** HQ's picture or video frame where this design wants it: in its window, or filling everything. */
export function drawMedia(ctx: PosterContext, template: TemplateShape, picture: PosterPicture) {
  const media = mediaWindow(template);
  if (media) drawInWindow(ctx, picture, media);
  else drawBackdrop(ctx, picture, template.canvasWidth, template.canvasHeight);
}

/** Inset so the border lies fully inside the zone. */
function outline(ctx: PosterContext, zone: TemplateZone, box: Box, inset: number) {
  if (zone.slant) {
    ctx.beginPath();
    slantedCorners(box.w, box.h, zone.slant).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    return;
  }
  const w = Math.max(1, box.w - inset * 2);
  const h = Math.max(1, box.h - inset * 2);
  const round = zone.shape === "circle" ? 1 : (zone.radius ?? 0);
  roundedPath(ctx, inset, w, h, (Math.min(w, h) / 2) * round);
}

function roundedPath(ctx: PosterContext, inset: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(inset + r, inset);
  ctx.arcTo(inset + w, inset, inset + w, inset + h, r);
  ctx.arcTo(inset + w, inset + h, inset, inset + h, r);
  ctx.arcTo(inset, inset + h, inset, inset, r);
  ctx.arcTo(inset, inset, inset + w, inset, r);
  ctx.closePath();
}

function paintBackground(ctx: PosterContext, zone: TemplateZone, box: Box) {
  if (!zone.background) return;
  if (zone.fade) {
    const gradient = ctx.createLinearGradient(0, 0, 0, box.h);
    gradient.addColorStop(0, `${zone.background.slice(0, 7)}00`);
    gradient.addColorStop(1, zone.background);
    ctx.fillStyle = gradient;
  } else if (zone.backgroundTo) {
    const gradient = ctx.createLinearGradient(0, 0, box.w, 0);
    gradient.addColorStop(0, zone.background);
    gradient.addColorStop(1, zone.backgroundTo);
    ctx.fillStyle = gradient;
  } else ctx.fillStyle = zone.background;
  outline(ctx, zone, box, 0);
  ctx.fill();
  if (zone.rays) paintRays(ctx, zone, box, zone.rays);
}

function paintRays(ctx: PosterContext, zone: TemplateZone, box: Box, color: string) {
  ctx.save();
  outline(ctx, zone, box, 0);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (const [first, ...rest] of rayTriangles(box.w, box.h)) {
    if (!first) continue;
    ctx.moveTo(...first);
    rest.forEach((point) => ctx.lineTo(...point));
    ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
}

function paintBorder(ctx: PosterContext, zone: TemplateZone, box: Box) {
  if (!zone.borderWidth || !zone.borderColor) return;
  ctx.lineWidth = zone.borderWidth;
  ctx.strokeStyle = zone.borderColor;
  outline(ctx, zone, box, zone.borderWidth / 2);
  ctx.stroke();
}

function drawPicture(ctx: PosterContext, zone: TemplateZone, box: Box, picture?: PosterPicture | null, empty?: string) {
  paintBackground(ctx, zone, box);
  const inset = zone.borderColor ? (zone.borderWidth ?? 0) / 2 : 0;
  ctx.save();
  outline(ctx, zone, box, inset);
  ctx.clip();
  if (picture && zone.contain) {
    const scale = Math.min(box.w / picture.width, box.h / picture.height);
    const w = picture.width * scale;
    const h = picture.height * scale;
    ctx.drawImage(picture.source, (box.w - w) / 2, (box.h - h) / 2, w, h);
  } else if (picture) drawCover(ctx, picture, 0, 0, box.w, box.h, zone.kind === "photo" || zone.kind === "leader" ? FACE_FOCUS : 0.5);
  else if (empty) {
    ctx.fillStyle = empty;
    ctx.fillRect(0, 0, box.w, box.h);
  }
  ctx.restore();
  paintBorder(ctx, zone, box);
}

/** HQ's picture or video frame. One of a very different shape is shown whole, over a darkened copy of itself. */
export function drawBackdrop(ctx: PosterContext, picture: PosterPicture, width: number, height: number, fit: MediaFit = FULL_FIT) {
  if (!picture.width || !picture.height) return;
  drawCover(ctx, picture, 0, 0, width, height, fit.focus);
  const whole = wholePictureBox(picture.width, picture.height, width, height, fit);
  if (!whole) return;
  ctx.fillStyle = `rgba(0,0,0,${BACKDROP_SHADE})`;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(picture.source, whole.x, whole.y, whole.w, whole.h);
}

export function drawCover(ctx: PosterContext, picture: PosterPicture, x: number, y: number, w: number, h: number, focusY = 0.5) {
  if (!picture.width || !picture.height) return;
  const crop = coverCrop(picture.width, picture.height, w, h, focusY);
  ctx.drawImage(picture.source, crop.sx, crop.sy, crop.sw, crop.sh, x, y, w, h);
}

function drawText(ctx: PosterContext, zone: TemplateZone, box: Box, text: string, fontFamily: string) {
  const fontAt = (size: number) => `${zone.bold ? 800 : 500} ${size}px ${fontFamily}`;
  // Words keep clear of the edge of a coloured or framed box.
  const pad = zone.background || zone.borderWidth ? Math.min(box.w, box.h) * 0.12 : 0;
  const stroke = zone.strokeColor ? (zone.strokeWidth ?? 0) : 0;
  const { lines, fontSize } = fitText(text, box.w - pad * 2 - stroke, box.h, zone.fontSize ?? 40, (line, size) => {
    ctx.font = fontAt(size);
    return ctx.measureText(line).width;
  });
  ctx.font = fontAt(fontSize);
  ctx.fillStyle = zone.color ?? "#0B1F3A";
  const align = zone.align ?? "center";
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  if (zone.shadow) {
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = fontSize * 0.14;
  }
  const x = align === "left" ? pad + stroke / 2 : align === "right" ? box.w - pad - stroke / 2 : box.w / 2;
  const lineHeight = fontSize * LINE_HEIGHT;
  const top = (box.h - lines.length * lineHeight) / 2;
  // The baseline sits a third of a letter below the middle of its line.
  const baseline = (i: number) => top + i * lineHeight + lineHeight * 0.5 + fontSize * 0.32;
  if (stroke) {
    ctx.strokeStyle = zone.strokeColor;
    ctx.lineJoin = "round";
    ctx.lineWidth = stroke;
    lines.forEach((line, i) => ctx.strokeText(line, x, baseline(i)));
    // The outline already carries the shadow.
    ctx.shadowBlur = 0;
    ctx.shadowColor = "transparent";
  }
  lines.forEach((line, i) => {
    if (zone.firstLineColor) ctx.fillStyle = i === 0 ? zone.firstLineColor : (zone.color ?? "#0B1F3A");
    ctx.fillText(line, x, baseline(i));
  });
}
