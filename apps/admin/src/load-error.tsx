"use client";

/** A failed load must look like a failure, never like an empty list. */
export function LoadError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 px-6 py-8 text-center">
      <div className="font-bold text-rose-700">Could not load</div>
      <div className="mt-1 text-sm text-rose-600">{message}</div>
      {onRetry ? (
        <button
          onClick={onRetry}
          className="mt-3 rounded-lg bg-rose-600 px-4 py-1.5 text-sm font-bold text-white hover:brightness-110"
        >
          Retry
        </button>
      ) : null}
    </div>
  );
}
