"use client";
import { useRef, useState } from "react";
import type { PosterPerson, TemplateZone } from "@pw/shared";
import { PosterCanvas } from "./poster-canvas";
import type { Design } from "./use-design";
import { clamp, KIND_LABEL, snapMove, type Guides } from "./zones";

const MIN_SIZE = 0.02;
const NO_GUIDES: Guides = { x: null, y: null };

interface Drag {
  mode: "move" | "resize";
  zone: TemplateZone;
  startX: number;
  startY: number;
}

/** The live picture, with a frame over each part that can be dragged and resized. */
export function Stage({ design, person, backgroundUrl, selectedId, onSelect, onPatch, onSettle }: {
  design: Design;
  person: PosterPerson;
  backgroundUrl?: string;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onPatch: (id: string, patch: Partial<TemplateZone>, tag: string) => void;
  onSettle: () => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [guides, setGuides] = useState<Guides>(NO_GUIDES);

  function begin(event: React.PointerEvent, zone: TemplateZone, mode: Drag["mode"]) {
    event.preventDefault();
    event.stopPropagation();
    onSelect(zone.id);
    // preventDefault above also stops focus, and the arrow keys need it.
    (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-zone]")?.focus();
    drag.current = { mode, zone, startX: event.clientX, startY: event.clientY };
    surface.current?.setPointerCapture(event.pointerId);
  }

  function move(event: React.PointerEvent) {
    const active = drag.current;
    const area = surface.current?.getBoundingClientRect();
    if (!active || !area) return;
    const dx = (event.clientX - active.startX) / area.width;
    const dy = (event.clientY - active.startY) / area.height;
    const { zone } = active;
    if (active.mode === "resize") {
      const w = clamp(zone.w + dx, MIN_SIZE, 1 - zone.x);
      // Round photos and logos keep their shape.
      const h = zone.shape === "circle" ? (zone.h / zone.w) * w : zone.h + dy;
      onPatch(zone.id, { w, h: clamp(h, MIN_SIZE / 2, 1 - zone.y) }, "resize");
      return;
    }
    const wanted = { ...zone, x: clamp(zone.x + dx, 0, 1 - zone.w), y: clamp(zone.y + dy, 0, 1 - zone.h) };
    const snapped = event.altKey
      ? { x: wanted.x, y: wanted.y, guides: NO_GUIDES }
      : snapMove(wanted, design.zones.filter((z) => z.id !== zone.id));
    setGuides(snapped.guides);
    onPatch(zone.id, { x: snapped.x, y: snapped.y }, "move");
  }

  function end() {
    if (!drag.current) return;
    drag.current = null;
    setGuides(NO_GUIDES);
    onSettle();
  }

  return (
    <div
      ref={surface}
      onPointerDown={() => onSelect(null)}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      className="relative mx-auto touch-none select-none overflow-hidden rounded-xl shadow-lg ring-1 ring-slate-300"
      style={{ width: `min(100%, ${Math.round(620 * Math.min(1, design.canvasWidth / design.canvasHeight))}px)`, aspectRatio: `${design.canvasWidth} / ${design.canvasHeight}` }}
      role="group"
      aria-label="Design. Drag a part to move it; drag its corner to resize it."
    >
      <PosterCanvas template={design} person={person} backgroundUrl={backgroundUrl} className="absolute inset-0 h-full w-full" />
      {design.zones.map((zone) => {
        const isSelected = zone.id === selectedId;
        return (
          <div
            key={zone.id}
            data-zone={zone.id}
            tabIndex={0}
            role="button"
            aria-label={KIND_LABEL[zone.kind]}
            aria-pressed={isSelected}
            onFocus={() => onSelect(zone.id)}
            onPointerDown={(e) => begin(e, zone, "move")}
            className={`absolute cursor-move outline-none ${isSelected ? "z-10 ring-2 ring-sky-500" : "hover:ring-2 hover:ring-sky-300"}`}
            style={{
              left: `${zone.x * 100}%`,
              top: `${zone.y * 100}%`,
              width: `${zone.w * 100}%`,
              height: `${zone.h * 100}%`,
              transform: zone.rotation ? `rotate(${zone.rotation}deg)` : undefined,
            }}
          >
            {isSelected ? (
              <span
                onPointerDown={(e) => begin(e, zone, "resize")}
                className="absolute -bottom-2 -right-2 h-5 w-5 cursor-nwse-resize rounded-full border-2 border-white bg-sky-500 shadow"
                aria-hidden
              />
            ) : null}
          </div>
        );
      })}
      {guides.x !== null ? <span className="pointer-events-none absolute inset-y-0 w-px bg-fuchsia-500" style={{ left: `${guides.x * 100}%` }} /> : null}
      {guides.y !== null ? <span className="pointer-events-none absolute inset-x-0 h-px bg-fuchsia-500" style={{ top: `${guides.y * 100}%` }} /> : null}
    </div>
  );
}
