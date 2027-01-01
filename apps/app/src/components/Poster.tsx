// Native: draws a design with Views, so view-shot can turn it into a picture.
// The browser uses Poster.web.tsx (a canvas). Both read the same shared layout.
import { forwardRef, useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Defs, LinearGradient as SvgGradient, Polygon, Stop } from "react-native-svg";
import {
  BACKDROP_SHADE,
  FACE_FOCUS,
  fitText,
  FULL_FIT,
  guessTextWidth,
  LINE_HEIGHT,
  mediaWindow,
  rayTriangles,
  slantedCorners,
  WINDOW_FIT,
  wholePictureBox,
  zonesToPaint,
  zoneText,
  type MediaFit,
  type PosterPerson,
  type TemplateShape,
  type TemplateZone,
} from "@pw/shared";
import { colors, fontFamily } from "../theme";

export interface PosterProps {
  template: TemplateShape;
  person: PosterPerson;
  photoUrl?: string | null;
  leaderPhotoUrl?: string | null;
  /** Leave out to get only the design, see-through, for laying over a video. */
  backgroundUrl?: string | null;
  width: number;
  /** Every picture is on screen (or, for a worker's own photo, known to be broken). */
  onPhotoReady?: () => void;
}

const LOGO = require("../../assets/trs-logo-square.png");
const LEADER = require("../../assets/party-leader.webp");

export const Poster = forwardRef<View, PosterProps>(function Poster(
  { template, person, photoUrl, leaderPhotoUrl, backgroundUrl, width, onPhotoReady },
  ref,
) {
  const scale = width / template.canvasWidth;
  const height = template.canvasHeight * scale;
  const zones = zonesToPaint(template.zones);
  const media = mediaWindow(template);
  const backdrop = (w: number, h: number, fit: MediaFit) =>
    backgroundUrl ? <Backdrop url={backgroundUrl} width={w} height={h} fit={fit} onLoaded={() => onSettled(backgroundUrl)} /> : null;
  const pictureOf = (zone: TemplateZone) =>
    zone.kind === "photo" ? photoUrl : zone.kind === "leader" ? leaderPhotoUrl : zone.kind === "image" ? zone.imageUrl : null;
  // Remembered by address: a picture that stays on screen in the next design does not load again.
  const settled = useRef(new Set<string>());
  const reportReady = () => {
    const awaited = [backgroundUrl, ...zones.map(pictureOf)].filter((url): url is string => !!url);
    if (awaited.every((url) => settled.current.has(url))) onPhotoReady?.();
  };
  const onSettled = (url: string) => {
    settled.current.add(url);
    reportReady();
  };
  useEffect(reportReady, [template, photoUrl, leaderPhotoUrl, backgroundUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View ref={ref} collapsable={false} style={{ width, height, overflow: "hidden", backgroundColor: backgroundUrl ? colors.bgDeep : "transparent" }}>
      {media ? null : backdrop(width, height, FULL_FIT)}
      {zones.map((zone) => (
        <Zone key={zone.id} zone={zone} person={person} pictureUrl={pictureOf(zone)} canvas={{ width, height, scale }} onSettled={onSettled}>
          {zone.kind === "media" && media ? backdrop(media.w * scale, media.h * scale, WINDOW_FIT) : null}
        </Zone>
      ))}
    </View>
  );
});

/** HQ's picture; one of a very different shape is shown whole over a darkened copy. Matches drawBackdrop. */
function Backdrop({ url, width, height, fit, onLoaded }: { url: string; width: number; height: number; fit: MediaFit; onLoaded: () => void }) {
  const [size, setSize] = useState<{ width: number; height: number }>();
  const whole = size ? wholePictureBox(size.width, size.height, width, height, fit) : null;
  return (
    <>
      <Image source={{ uri: url }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ top: `${fit.focus * 100}%`, left: "50%" }} onLoad={(e) => {
          setSize(e.source);
          onLoaded();
        }} />
      {whole ? (
        <>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${BACKDROP_SHADE})` }]} />
          <Image source={{ uri: url }} style={{ position: "absolute", left: whole.x, top: whole.y, width: whole.w, height: whole.h }} />
        </>
      ) : null}
    </>
  );
}

function Zone({ zone, person, pictureUrl, canvas, onSettled, children }: {
  zone: TemplateZone;
  person: PosterPerson;
  pictureUrl?: string | null;
  canvas: { width: number; height: number; scale: number };
  onSettled: (url: string) => void;
  children?: ReactNode;
}) {
  const w = zone.w * canvas.width;
  const h = zone.h * canvas.height;
  const isFace = zone.kind === "photo" || zone.kind === "leader";
  const isPicture = isFace || zone.kind === "logo" || zone.kind === "image";
  const text = zoneText(zone, person);
  if (!isPicture && zone.kind !== "box" && zone.kind !== "media" && !text) return null;
  if (zone.kind === "box" && zone.slant) return <SlantedBox zone={zone} w={w} h={h} canvas={canvas} />;

  const frame: ViewStyle = {
    position: "absolute",
    left: zone.x * canvas.width,
    top: zone.y * canvas.height,
    width: w,
    height: h,
    opacity: zone.opacity ?? 1,
    overflow: "hidden",
    borderRadius: (Math.min(w, h) / 2) * (zone.shape === "circle" ? 1 : (zone.radius ?? 0)),
    transform: zone.rotation ? [{ rotate: `${zone.rotation}deg` }] : undefined,
    backgroundColor: zone.fade ? undefined : zone.background,
    borderColor: zone.borderColor,
    borderWidth: zone.borderColor ? (zone.borderWidth ?? 0) * canvas.scale : 0,
  };
  const bundled = zone.kind === "logo" ? LOGO : zone.kind === "leader" && !pictureUrl ? LEADER : null;
  const hasPicture = !!bundled || !!pictureUrl;
  return (
    <View style={zone.kind === "media" ? { ...frame, backgroundColor: undefined } : frame}>
      {children}
      {zone.fade && zone.background ? (
        <LinearGradient colors={[`${zone.background.slice(0, 7)}00`, zone.background as `#${string}`]} style={StyleSheet.absoluteFill} />
      ) : zone.backgroundTo && zone.background ? (
        <LinearGradient
          colors={[zone.background as `#${string}`, zone.backgroundTo as `#${string}`]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {zone.rays && zone.background ? (
        <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
          {rayTriangles(w, h).map((points, i) => <Polygon key={i} points={points.map((p) => p.join(",")).join(" ")} fill={zone.rays} />)}
        </Svg>
      ) : null}
      {isPicture && !hasPicture && zone.kind === "photo" ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: "#CBD5E1" }]} />
      ) : null}
      {isPicture && hasPicture ? (
        <Image
          source={bundled ?? { uri: pictureUrl ?? undefined }}
          style={StyleSheet.absoluteFill}
          contentFit={zone.contain ? "contain" : "cover"}
          contentPosition={isFace ? { top: `${FACE_FOCUS * 100}%`, left: "50%" } : "center"}
          onLoad={pictureUrl ? () => onSettled(pictureUrl) : undefined}
          onError={pictureUrl ? () => onSettled(pictureUrl) : undefined}
        />
      ) : null}
      {text ? <ZoneText zone={zone} text={text} w={w} h={h} scale={canvas.scale} /> : null}
    </View>
  );
}

/** Views cannot have slanted sides, so this box is drawn as a shape. */
function SlantedBox({ zone, w, h, canvas }: { zone: TemplateZone; w: number; h: number; canvas: { width: number; height: number } }) {
  if (!zone.background) return null;
  const gradient = `slant-${zone.id}`;
  const solid = zone.background.slice(0, 7);
  const strength = zone.background.length > 7 ? parseInt(zone.background.slice(7), 16) / 255 : 1;
  const hasGradient = !!zone.fade || !!zone.backgroundTo;
  return (
    <Svg
      width={w}
      height={h}
      style={{ position: "absolute", left: zone.x * canvas.width, top: zone.y * canvas.height, opacity: zone.opacity ?? 1, transform: zone.rotation ? [{ rotate: `${zone.rotation}deg` }] : undefined }}
    >
      {hasGradient ? (
        <Defs>
          <SvgGradient id={gradient} x1="0" y1="0" x2={zone.fade ? "0" : "1"} y2={zone.fade ? "1" : "0"}>
            <Stop offset="0" stopColor={solid} stopOpacity={zone.fade ? 0 : strength} />
            <Stop offset="1" stopColor={zone.fade ? solid : zone.backgroundTo} stopOpacity={strength} />
          </SvgGradient>
        </Defs>
      ) : null}
      <Polygon points={slantedCorners(w, h, zone.slant ?? 0).map((p) => p.join(",")).join(" ")} fill={hasGradient ? `url(#${gradient})` : zone.background} />
    </Svg>
  );
}

const OUTLINE_STEPS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2;
  return [Math.cos(angle), Math.sin(angle)] as const;
});

function ZoneText({ zone, text, w, h, scale }: { zone: TemplateZone; text: string; w: number; h: number; scale: number }) {
  const pad = zone.background || zone.borderWidth ? Math.min(w, h) * 0.12 : 0;
  const stroke = zone.strokeColor ? (zone.strokeWidth ?? 0) * scale : 0;
  // Sized on the full design, so a small preview breaks its lines exactly like the finished picture.
  const fitted = fitText(text, (w - pad * 2 - stroke) / scale, h / scale, zone.fontSize ?? 40, guessTextWidth);
  const lines = fitted.lines;
  const fontSize = fitted.fontSize * scale;
  const align = zone.align ?? "center";
  // React Native cannot outline letters, so copies in the outline colour are laid around them.
  const copies = stroke ? OUTLINE_STEPS.map(([x, y]) => ({ x: (x * stroke) / 2, y: (y * stroke) / 2, color: zone.strokeColor, first: undefined })) : [];
  const layers = [...copies, { x: 0, y: 0, color: zone.color ?? colors.text, first: zone.firstLineColor }];
  return (
    <View style={StyleSheet.absoluteFill}>
    {layers.map((layer, i) => (
    <View key={i} style={[StyleSheet.absoluteFill, { justifyContent: "center", paddingHorizontal: pad + stroke / 2, transform: [{ translateX: layer.x }, { translateY: layer.y }] }]}>
      <Text
        // Android shrinks text with a fixed line height to almost nothing. fitText has already sized it.
        numberOfLines={Platform.OS === "android" ? undefined : lines.length}
        adjustsFontSizeToFit={Platform.OS !== "android"}
        allowFontScaling={false}
        style={{
          color: layer.color,
          fontFamily,
          fontWeight: zone.bold ? "800" : "500",
          fontSize,
          lineHeight: fontSize * LINE_HEIGHT,
          textAlign: align,
          ...(zone.shadow
            ? { textShadowColor: "rgba(0,0,0,0.6)", textShadowRadius: fontSize * 0.14, textShadowOffset: { width: 0, height: 0 } }
            : null),
        }}
      >
        {layer.first ? <Text style={{ color: layer.first }}>{lines[0]}</Text> : lines[0]}
        {lines.slice(1).map((line) => `\n${line}`).join("")}
      </Text>
    </View>
    ))}
    </View>
  );
}
