/**
 * A small client-side store persisted to localStorage. Components read it with `useStore(store)`: the server and the
 * first browser render use the defaults, then the saved value takes over (no hydration mismatch). Changes reach every
 * component using the store, and other tabs too.
 */
import { useSyncExternalStore } from "react";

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

// ---------- Settings ----------

export const ROWS_PER_PAGE = [5, 8, 10, 20] as const;
export const DIGESTS = ["off", "daily", "weekly"] as const;

export interface Settings {
  name: string;
  email: string;
  role: string;
  rowsPerPage: (typeof ROWS_PER_PAGE)[number];
  digest: (typeof DIGESTS)[number];
  notifyNewOrders: boolean;
  notifyFailedPayments: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  name: "Jordan Lee",
  email: "jordan@example.com",
  role: "Head of Operations",
  rowsPerPage: 8,
  digest: "weekly",
  notifyNewOrders: true,
  notifyFailedPayments: true,
};

function parseSettings(value: unknown): Settings {
  if (typeof value !== "object" || value === null) return DEFAULT_SETTINGS;
  const saved: Partial<Record<keyof Settings, unknown>> = value;
  const text = (key: "name" | "email" | "role") => {
    const v = saved[key];
    return typeof v === "string" ? v : DEFAULT_SETTINGS[key];
  };
  const flag = (key: "notifyNewOrders" | "notifyFailedPayments") => {
    const v = saved[key];
    return typeof v === "boolean" ? v : DEFAULT_SETTINGS[key];
  };
  return {
    name: text("name"),
    email: text("email"),
    role: text("role"),
    rowsPerPage: ROWS_PER_PAGE.find((n) => n === saved.rowsPerPage) ?? DEFAULT_SETTINGS.rowsPerPage,
    digest: DIGESTS.find((d) => d === saved.digest) ?? DEFAULT_SETTINGS.digest,
    notifyNewOrders: flag("notifyNewOrders"),
    notifyFailedPayments: flag("notifyFailedPayments"),
  };
}

export const settingsStore = createStore("dashboard:settings", DEFAULT_SETTINGS, parseSettings);
