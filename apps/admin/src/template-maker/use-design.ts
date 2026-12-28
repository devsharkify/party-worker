import { useCallback, useReducer } from "react";
import type { TemplateShape, TemplateZone } from "@pw/shared";

export interface Design extends TemplateShape {
  name: string;
}

interface State {
  past: Design[];
  design: Design;
  future: Design[];
  /** Quick repeats of the same change (dragging, typing) undo as one step. */
  lastTag: string | null;
}

type Action =
  | { type: "change"; update: (design: Design) => Design; tag?: string }
  | { type: "settle" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "open"; design: Design };

const MAX_STEPS = 60;

function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "change": {
      const design = action.update(state.design);
      if (design === state.design) return state;
      const isRepeat = action.tag !== undefined && action.tag === state.lastTag;
      return {
        past: isRepeat ? state.past : [...state.past, state.design].slice(-MAX_STEPS),
        design,
        future: [],
        lastTag: action.tag ?? null,
      };
    }
    case "settle":
      return { ...state, lastTag: null };
    case "undo": {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return { past: state.past.slice(0, -1), design: previous, future: [state.design, ...state.future], lastTag: null };
    }
    case "redo": {
      const [next, ...future] = state.future;
      if (!next) return state;
      return { past: [...state.past, state.design], design: next, future, lastTag: null };
    }
    case "open":
      return { past: [], design: action.design, future: [], lastTag: null };
  }
}

export function useDesign(initial: Design) {
  const [state, dispatch] = useReducer(reduce, { past: [], design: initial, future: [], lastTag: null });

  const change = useCallback(
    (update: (design: Design) => Design, tag?: string) => dispatch({ type: "change", update, tag }),
    [],
  );
  const patchZone = useCallback(
    (id: string, patch: Partial<TemplateZone>, tag?: string) =>
      change((d) => ({ ...d, zones: d.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)) }), tag && `${tag}:${id}`),
    [change],
  );
  return {
    design: state.design,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    change,
    patchZone,
    settle: useCallback(() => dispatch({ type: "settle" }), []),
    undo: useCallback(() => dispatch({ type: "undo" }), []),
    redo: useCallback(() => dispatch({ type: "redo" }), []),
    open: useCallback((design: Design) => dispatch({ type: "open", design }), []),
  };
}
