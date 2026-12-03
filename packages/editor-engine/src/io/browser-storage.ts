/* The browser's own storage: studio settings, and the document autosave used when no project is open.
   The document is kept in IndexedDB: localStorage caps out around 5 MB, which a single embedded photo can
   exceed. The oldest versions saved to localStorage; that copy is read and removed once saved again. */
import type { ProjectFile } from "@design-studio/document";
import { autosaveToProjectFile, parseLegacyLocalStorage, parseSavedState, type SavedState } from "../project/document";

const DB_NAME = "design-studio";
const DB_STORE = "kv";
/** `{ artboard, settings }` written by the browser autosave. */
const DOC_KEY = "document";
/** Settings on their own, so they survive clearing the autosaved document and are kept in project mode. */
const SETTINGS_KEY = "settings";
const LEGACY_KEY = "design-studio-v1";

const DB_OPEN_TIMEOUT_MS = 4000;
const busyError = () => new Error("The browser's storage is busy (another studio tab may be using it).");

type Settings = Record<string, unknown>;

let dbPromise: Promise<IDBDatabase> | null = null;

/** Lets other tabs upgrade or delete the database instead of blocking them; reopens on next use. */
function releaseOnVersionChange(db: IDBDatabase) {
	db.onversionchange = () => {
		db.close();
		dbPromise = null;
	};
}

/**
 * Opens (creating if needed) the storage database. Another tab deleting or upgrading it can leave an
 * open request waiting indefinitely, so opening times out and is retried next time.
 */
function openDb(): Promise<IDBDatabase> {
	if (!dbPromise) {
		const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
		const fail = (err: unknown) => {
			dbPromise = null;
			reject(err);
		};
		const timer = setTimeout(() => fail(busyError()), DB_OPEN_TIMEOUT_MS);
		const req = indexedDB.open(DB_NAME, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
		req.onsuccess = () => {
			clearTimeout(timer);
			releaseOnVersionChange(req.result);
			resolve(req.result);
		};
		req.onerror = () => {
			clearTimeout(timer);
			fail(req.error);
		};
		dbPromise = promise;
	}
	return dbPromise;
}

/**
 * Opens the database only if it already exists (pages that merely look for an old autosave must not
 * create it); null when there is none. Times out like `openDb`. `own` connections must be closed after use.
 */
async function openExistingDb(): Promise<{ db: IDBDatabase; own: boolean } | null> {
	if (dbPromise) return { db: await dbPromise, own: false };
	if (typeof indexedDB === "undefined") return null;
	if (typeof indexedDB.databases === "function") {
		const dbs = await indexedDB.databases();
		if (!dbs.some((d) => d.name === DB_NAME)) return null;
	}
	const { promise, resolve, reject } = Promise.withResolvers<{ db: IDBDatabase; own: boolean } | null>();
	const timer = setTimeout(() => reject(busyError()), DB_OPEN_TIMEOUT_MS);
	let missing = false;
	// Without a version, opening an existing database never upgrades it; a missing one would be created,
	// which aborting the upgrade transaction undoes.
	const req = indexedDB.open(DB_NAME);
	req.onupgradeneeded = () => {
		missing = true;
		req.transaction?.abort();
	};
	req.onsuccess = () => {
		clearTimeout(timer);
		const db = req.result;
		if (db.objectStoreNames.contains(DB_STORE)) resolve({ db, own: true });
		else {
			db.close();
			resolve(null);
		}
	};
	req.onerror = () => {
		clearTimeout(timer);
		if (missing) resolve(null);
		else reject(req.error);
	};
	return promise;
}

function transact<T>(db: IDBDatabase, mode: IDBTransactionMode, op: (store: IDBObjectStore) => T): Promise<T> {
	const tx = db.transaction(DB_STORE, mode);
	const result = op(tx.objectStore(DB_STORE));
	const { promise, resolve, reject } = Promise.withResolvers<T>();
	tx.oncomplete = () => resolve(result);
	tx.onerror = tx.onabort = () => reject(tx.error);
	return promise;
}

const isSettings = (v: unknown): v is Settings => !!v && typeof v === "object" && !Array.isArray(v);

/** Reads the document autosave and the settings in one go; nulls when absent. */
async function readAll(): Promise<{ saved: SavedState | null; settings: Settings | null }> {
	const { doc, settings } = await transact(await openDb(), "readonly", (store) => ({
		doc: store.get(DOC_KEY),
		settings: store.get(SETTINGS_KEY),
	}));
	const saved = parseSavedState(doc.result);
	const ownSettings: unknown = settings.result;
	return { saved, settings: isSettings(ownSettings) ? ownSettings : (saved?.settings ?? null) };
}

export interface StartupState {
	/** The autosaved artboard HTML (browser mode), or null. */
	artboard: string | null;
	settings: Settings | null;
}

/** What the studio restores at startup; never rejects (storage problems mean starting fresh). */
export async function loadStartupState(): Promise<StartupState> {
	try {
		const { saved, settings } = await readAll();
		const legacy = saved ? null : parseLegacyLocalStorage(localStorage.getItem(LEGACY_KEY));
		return { artboard: (saved ?? legacy)?.artboard ?? null, settings: settings ?? legacy?.settings ?? null };
	} catch (err) {
		console.warn("Couldn't read the saved design", err);
		return { artboard: null, settings: null };
	}
}

/** Browser mode: saves the document and the settings; rejects when the browser refuses (storage full). */
export async function saveAutosave(artboard: string, settings: object): Promise<void> {
	await transact(await openDb(), "readwrite", (store) => {
		store.put({ artboard, settings }, DOC_KEY);
		store.put(settings, SETTINGS_KEY);
	});
	localStorage.removeItem(LEGACY_KEY);
}

/** Project mode: saves only the settings (the document lives in the project). */
export async function saveSettings(settings: object): Promise<void> {
	await transact(await openDb(), "readwrite", (store) => store.put(settings, SETTINGS_KEY));
}

/** The document autosaved in this browser as a project file, or null. Doesn't create the database. */
export async function readAutosave(): Promise<ProjectFile | null> {
	const existing = await openExistingDb();
	let doc: unknown = null;
	if (existing) {
		try {
			doc = (await transact(existing.db, "readonly", (store) => store.get(DOC_KEY))).result;
		} finally {
			if (existing.own) existing.db.close();
		}
	}
	return autosaveToProjectFile(doc, localStorage.getItem(LEGACY_KEY), new Date());
}

/** Forgets the autosaved document, keeping the settings (brand kit, panels). */
export async function clearAutosave(): Promise<void> {
	const legacySettings = parseLegacyLocalStorage(localStorage.getItem(LEGACY_KEY))?.settings ?? null;
	const existing = await openExistingDb();
	const db = existing?.db ?? (legacySettings ? await openDb() : null);
	if (db) {
		try {
			await transact(db, "readwrite", (store) => {
				const doc = store.get(DOC_KEY);
				const settings = store.get(SETTINGS_KEY);
				settings.onsuccess = () => {
					// Older versions kept the settings only inside the document record: move them out first.
					const kept = isSettings(settings.result) ? null : (parseSavedState(doc.result)?.settings ?? legacySettings);
					if (kept) store.put(kept, SETTINGS_KEY);
					store.delete(DOC_KEY);
				};
			});
		} finally {
			if (existing?.own) existing.db.close();
		}
	}
	localStorage.removeItem(LEGACY_KEY);
}
