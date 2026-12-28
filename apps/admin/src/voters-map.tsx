"use client";
/** Voters section: surveyed homes on a map, coloured by support. */
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { AreaPicker } from "./area-picker";
import { LoadError } from "./load-error";
import { useLoad } from "./voters-followup";
import { type ApiFn, buildQuery, formatDate, type VoterUnit } from "./voters-shared";

type PinColour = "green" | "yellow" | "red" | "grey";

interface Pin {
  id: string;
  name: string;
  houseNo: string | null;
  boothName: string;
  workerName: string;
  visitDate: string;
  colour: PinColour;
  lat: number;
  lng: number;
}

const COLOURS: Record<PinColour, { hex: string; label: string }> = {
  green: { hex: "#2B8A3E", label: "Support" },
  yellow: { hex: "#E8A820", label: "Neutral" },
  red: { hex: "#C92A2A", label: "Opposed" },
  grey: { hex: "#6B7280", label: "Not asked" },
};
const ORDER: PinColour[] = ["green", "yellow", "red", "grey"];
const TELANGANA: [number, number] = [17.9, 79.3];
const STATE_ZOOM = 7;
const MAX_FIT_ZOOM = 17;

/** Built from text nodes, so a typed name can never run as code. */
function popup(pin: Pin): HTMLElement {
  const box = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = pin.name;
  box.append(title);
  for (const text of [
    pin.houseNo ? `House ${pin.houseNo}` : null,
    pin.boothName,
    COLOURS[pin.colour].label,
    `${pin.workerName}, ${formatDate(pin.visitDate)}`,
  ]) {
    if (!text) continue;
    const row = document.createElement("div");
    row.textContent = text;
    box.append(row);
  }
  return box;
}

export function VoterMapTab({ api, units }: { api: ApiFn; units: VoterUnit[] | null }) {
  const [area, setArea] = useState<VoterUnit | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<PinColour>>(new Set());
  const { data, error, isLoading } = useLoad<{ pins: Pin[]; isPartial: boolean }>(
    api,
    `/voters/survey-map${buildQuery({ orgUnitId: area?.id })}`,
  );
  const pins = data?.pins ?? [];
  const count = (colour: PinColour) => pins.filter((p) => p.colour === colour).length;

  function toggle(colour: PinColour) {
    setHidden((old) => new Set(old.has(colour) ? [...old].filter((c) => c !== colour) : [...old, colour]));
  }

  return (
    <div className="space-y-4">
      <AreaPicker units={units} value={area} onChange={setArea} />
      <div className="flex flex-wrap items-center gap-2">
        {ORDER.map((colour) => {
          const isShown = !hidden.has(colour);
          return (
            <button
              key={colour}
              aria-pressed={isShown}
              onClick={() => toggle(colour)}
              className={`flex min-h-11 items-center gap-2 rounded-full border border-slate-300 bg-white px-4 text-sm font-semibold ${
                isShown ? "text-slate-800" : "text-slate-500 line-through"
              }`}
            >
              <span
                className="h-3 w-3 rounded-full"
                style={{ backgroundColor: COLOURS[colour].hex, opacity: isShown ? 1 : 0.35 }}
              />
              {COLOURS[colour].label} {count(colour).toLocaleString("en-IN")}
            </button>
          );
        })}
      </div>
      {error ? <LoadError message={error} /> : null}
      {data?.isPartial ? (
        <p className="text-sm font-semibold text-amber-800">Showing the newest homes only. Choose a smaller area to see them all.</p>
      ) : null}
      {data && pins.length === 0 ? (
        <p className="text-sm font-semibold text-slate-700">
          No surveyed homes with a location here yet. Workers can add the location when they fill in a survey.
        </p>
      ) : null}
      <PinMap pins={data?.pins} hidden={hidden} isDimmed={isLoading} />
    </div>
  );
}

function PinMap({ pins, hidden, isDimmed }: { pins?: Pin[]; hidden: ReadonlySet<PinColour>; isDimmed: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<{ L: typeof import("leaflet"); map: LeafletMap; layer: LayerGroup } | null>(null);
  const [hasMapError, setHasMapError] = useState(false);

  useEffect(() => {
    let map: LeafletMap | null = null;
    let isGone = false;
    // Leaflet needs a real page, so it is loaded only in the browser.
    import("leaflet")
      .then((mod) => {
        if (isGone || !box.current) return;
        const L = (mod as unknown as { default?: typeof mod }).default ?? mod;
        map = L.map(box.current, { preferCanvas: true }).setView(TELANGANA, STATE_ZOOM);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        }).addTo(map);
        setView({ L, map, layer: L.layerGroup().addTo(map) });
      })
      .catch(() => setHasMapError(true));
    return () => {
      isGone = true;
      map?.remove();
    };
  }, []);

  useEffect(() => {
    if (!view || !pins) return;
    view.layer.clearLayers();
    for (const pin of pins) {
      if (hidden.has(pin.colour)) continue;
      view.L.circleMarker([pin.lat, pin.lng], {
        radius: 8,
        weight: 2,
        color: "#ffffff",
        fillColor: COLOURS[pin.colour].hex,
        fillOpacity: 1,
      })
        .bindPopup(() => popup(pin))
        .addTo(view.layer);
    }
  }, [view, pins, hidden]);

  // Move the map only when the homes change, not when a colour is switched off.
  useEffect(() => {
    if (!view || !pins || pins.length === 0) return;
    view.map.fitBounds(view.L.latLngBounds(pins.map((p) => [p.lat, p.lng])), { padding: [40, 40], maxZoom: MAX_FIT_ZOOM });
  }, [view, pins]);

  if (hasMapError) return <LoadError message="The map could not open. Reload the page and try again." />;
  return (
    <div
      ref={box}
      role="region"
      aria-label="Map of surveyed homes"
      // Its own layer, so the map never covers the menu or pop-up messages.
      className={`isolate z-0 h-[65vh] min-h-80 rounded-2xl border border-slate-200 ${isDimmed ? "opacity-60" : ""}`}
    />
  );
}
