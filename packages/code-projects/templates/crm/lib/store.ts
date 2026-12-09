/**
 * A small client-side store persisted to localStorage. Components read it with `useStore(store)`: the server and the
 * first browser render use the defaults, then the saved value takes over (no hydration mismatch). Changes reach every
 * component using the store, and other tabs too.
 */
import { useMemo, useSyncExternalStore } from "react";
import { type Deal, isStageId, type StageId } from "@/lib/data";

export interface Store<T> {
  readonly initial: T;
  get(): T;
  set(next: T): void;
  reset(): void;
  subscribe(listener: () => void): () => void;
}

/** `parse` turns whatever was saved (possibly from an older version of the app) into a valid value. */
export function createStore<T>(key: string, initial: T, parse: (saved: unknown) => T): Store<T> {
  let value = initial;
  let loaded = false;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };

  function load() {
    if (loaded || typeof window === "undefined") return;
    loaded = true;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) value = parse(JSON.parse(raw));
    } catch {
      value = initial;
    }
  }

  return {
    initial,
    get() {
      load();
      return value;
    },
    set(next) {
      value = next;
      loaded = true;
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Storage can be full or blocked; the change still applies until the page reloads.
      }
      notify();
    },
    reset() {
      value = initial;
      loaded = true;
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Nothing saved to remove.
      }
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      const onStorage = (event: StorageEvent) => {
        if (event.key !== key) return;
        loaded = false;
        listener();
      };
      window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
      };
    },
  };
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, () => store.initial);
}

// ---------- Pipeline: deal stages moved on the board, and notes ----------

export interface Note {
  id: string;
  dealId: string;
  text: string;
  /** ISO timestamp. */
  at: string;
  author: string;
}

export interface PipelineState {
  /** Stage overrides by deal id, on top of `lib/data/deals.json`. */
  stages: Record<string, StageId>;
  notes: Note[];
}

const EMPTY_PIPELINE: PipelineState = { stages: {}, notes: [] };

function parsePipeline(value: unknown): PipelineState {
  if (typeof value !== "object" || value === null) return EMPTY_PIPELINE;
  const saved: Partial<Record<keyof PipelineState, unknown>> = value;
  const stages: Record<string, StageId> = {};
  if (typeof saved.stages === "object" && saved.stages !== null) {
    for (const [id, stage] of Object.entries(saved.stages)) if (typeof stage === "string" && isStageId(stage)) stages[id] = stage;
  }
  const notes: Note[] = [];
  if (Array.isArray(saved.notes)) {
    for (const note of saved.notes) {
      if (typeof note !== "object" || note === null) continue;
      const n: Partial<Record<keyof Note, unknown>> = note;
      if (typeof n.id === "string" && typeof n.dealId === "string" && typeof n.text === "string" && typeof n.at === "string") {
        notes.push({ id: n.id, dealId: n.dealId, text: n.text, at: n.at, author: typeof n.author === "string" ? n.author : "" });
      }
    }
  }
  return { stages, notes };
}

export const pipelineStore = createStore("crm:pipeline", EMPTY_PIPELINE, parsePipeline);

/** The deals with the stages the user set on the board. */
export function useDeals(deals: Deal[]): Deal[] {
  const { stages } = useStore(pipelineStore);
  return useMemo(() => deals.map((d) => ({ ...d, stage: stages[d.id] ?? d.stage })), [deals, stages]);
}

export function moveDeal(dealId: string, stage: StageId): void {
  const state = pipelineStore.get();
  pipelineStore.set({ ...state, stages: { ...state.stages, [dealId]: stage } });
}

export function addNote(dealId: string, text: string, author: string): void {
  const state = pipelineStore.get();
  const note: Note = { id: crypto.randomUUID(), dealId, text, at: new Date().toISOString(), author };
  pipelineStore.set({ ...state, notes: [note, ...state.notes] });
}

// ---------- Settings ----------

export interface Settings {
  name: string;
  email: string;
  role: string;
  /** Show the Won column on the board. */
  showWon: boolean;
  /** Smaller deal cards, to fit more on screen. */
  compactCards: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  name: "Jordan Lee",
  email: "jordan@example.com",
  role: "Account Executive",
  showWon: true,
  compactCards: false,
};

function parseSettings(value: unknown): Settings {
  if (typeof value !== "object" || value === null) return DEFAULT_SETTINGS;
  const saved: Partial<Record<keyof Settings, unknown>> = value;
  const text = (key: "name" | "email" | "role") => {
    const v = saved[key];
    return typeof v === "string" ? v : DEFAULT_SETTINGS[key];
  };
  const flag = (key: "showWon" | "compactCards") => {
    const v = saved[key];
    return typeof v === "boolean" ? v : DEFAULT_SETTINGS[key];
  };
  return { name: text("name"), email: text("email"), role: text("role"), showWon: flag("showWon"), compactCards: flag("compactCards") };
}

export const settingsStore = createStore("crm:settings", DEFAULT_SETTINGS, parseSettings);
