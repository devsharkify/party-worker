"use client";
import { useEffect, useRef, useState } from "react";
import type { FinishUploadDto } from "@pw/shared";

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

/** Preview a chosen video, cut its start and end, and pick the cover picture. */
export function VideoEditor({ file, edit, onChange }: {
  file: File;
  edit: FinishUploadDto;
  onChange: (edit: FinishUploadDto) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState<string>();
  const [length, setLength] = useState(0);
  const [unplayable, setUnplayable] = useState(false);

  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    setLength(0);
    setUnplayable(false);
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const start = edit.trimStartSec ?? 0;
  const end = edit.trimEndSec ?? length;
  const now = () => video.current?.currentTime ?? 0;
  const button = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 transition hover:border-navy hover:text-navy disabled:opacity-40";

  return (
    <div className="mt-3 flex flex-wrap gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <video
        ref={video}
        src={url}
        controls
        playsInline
        className="h-64 max-w-full rounded-lg bg-black"
        onLoadedMetadata={(e) => {
          const { duration, videoWidth } = e.currentTarget;
          setLength(Number.isFinite(duration) ? duration : 0);
          // Newer iPhone clips can load with sound but no picture.
          setUnplayable(videoWidth === 0);
        }}
        onError={() => setUnplayable(true)}
      />
      <div className="min-w-52 flex-1 space-y-3">
        {unplayable ? (
          <p className="text-sm text-slate-600">
            This browser cannot play this video here. You can still send it: it will be changed to MP4 for you.
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-600">Play or drag to a moment, then choose:</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={button} onClick={() => now() < end - 1 && onChange({ ...edit, trimStartSec: now() })}>Start here</button>
              <button type="button" className={button} onClick={() => now() > start + 1 && onChange({ ...edit, trimEndSec: now() })}>End here</button>
              <button type="button" className={button} onClick={() => onChange({ ...edit, coverSec: now() })}>Use as cover picture</button>
              <button type="button" className={button} disabled={Object.keys(edit).length === 0} onClick={() => onChange({})}>Reset</button>
            </div>
            {length > 0 ? (
              <p className="text-sm font-semibold text-navy" aria-live="polite">
                Keeps {clock(start)} to {clock(end)} ({clock(end - start)} long)
                {edit.coverSec !== undefined ? ` · cover at ${clock(edit.coverSec)}` : ""}
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
