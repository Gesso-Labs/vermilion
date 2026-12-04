/**
 * Headless rendering for the server: one shared Playwright Chromium (the browser `bunx playwright install chromium`
 * installs, also used by the e2e tests), launched on first use and closed with `close()`.
 */
import { existsSync } from "node:fs";
import { type Browser, chromium } from "playwright-core";

export interface ScreenshotOptions {
	/** Viewport width in CSS px. */
	width: number;
	/** Viewport height in CSS px. Default: a typical screen height for the width (phone, tablet or desktop). */
	height?: number;
	/** Capture the whole scrollable page instead of the viewport. */
	fullPage?: boolean;
	/** Device pixels per CSS px of the image (default 1). Below 1 renders a smaller image of the same layout. */
	scale?: number;
	/** How long the page may take to load, in ms (default 90 s: a dev server compiles a route on its first visit). */
	timeoutMs?: number;
	signal?: AbortSignal;
}

export interface Screenshot {
	png: Uint8Array;
	/** HTTP status of the page's main document; null when the response had none (e.g. a `data:` URL). */
	status: number | null;
	/** Console errors and uncaught exceptions seen while the page loaded. */
	consoleErrors: string[];
}

export interface Renderer {
	screenshot(url: string, options: ScreenshotOptions): Promise<Screenshot>;
	/** Closes the shared browser; a later screenshot launches it again. */
	close(): Promise<void>;
}

export const CHROMIUM_MISSING = "Chromium isn't installed for rendering. Run `bunx playwright install chromium`, then try again.";

/** Whether Playwright's Chromium is installed (rendering works). */
export function isChromiumInstalled(): boolean {
	try {
		return existsSync(chromium.executablePath());
	} catch {
		return false;
	}
}

/** After `load`, wait at most this long for the network to go quiet (fonts, lazy chunks). */
const NETWORK_IDLE_MS = 10_000;
const MAX_CONSOLE_ERRORS = 20;

function defaultHeight(width: number): number {
	if (width < 600) return 844;
	if (width < 1024) return 1112;
	return 900;
}

export function createRenderer(): Renderer {
	let browser: Promise<Browser> | null = null;

	function launch(): Promise<Browser> {
		if (!browser) {
			const launching = chromium.launch({ headless: true }).catch((err: unknown) => {
				browser = null;
				const message = err instanceof Error ? err.message : String(err);
				throw new Error(/Executable doesn't exist|install/i.test(message) ? CHROMIUM_MISSING : `Could not start Chromium: ${message}`);
			});
			launching
				.then((b) =>
					b.on("disconnected", () => {
						if (browser === launching) browser = null;
					}),
				)
				.catch(() => {});
			browser = launching;
		}
		return browser;
	}

	async function screenshot(url: string, options: ScreenshotOptions): Promise<Screenshot> {
		const { width, fullPage = false, scale = 1, timeoutMs = 90_000, signal } = options;
		signal?.throwIfAborted();
		const context = await (await launch()).newContext({
			viewport: { width, height: options.height ?? defaultHeight(width) },
			deviceScaleFactor: scale,
		});
		const onAbort = () => void context.close().catch(() => {});
		signal?.addEventListener("abort", onAbort, { once: true });
		try {
			const page = await context.newPage();
			const consoleErrors: string[] = [];
			const note = (text: string) => {
				if (consoleErrors.length < MAX_CONSOLE_ERRORS && !consoleErrors.includes(text)) consoleErrors.push(text);
			};
			page.on("console", (msg) => msg.type() === "error" && note(msg.text()));
			page.on("pageerror", (err) => note(`Uncaught ${err.name}: ${err.message}`));
			const response = await page.goto(url, { waitUntil: "load", timeout: timeoutMs });
			await page.waitForLoadState("networkidle", { timeout: NETWORK_IDLE_MS }).catch(() => {});
			const png = await page.screenshot({ type: "png", fullPage, animations: "disabled" });
			return { png: new Uint8Array(png), status: response?.status() ?? null, consoleErrors };
		} catch (err) {
			if (signal?.aborted) throw new Error("Aborted");
			throw err;
		} finally {
			signal?.removeEventListener("abort", onAbort);
			await context.close().catch(() => {});
		}
	}

	async function close(): Promise<void> {
		const current = browser;
		browser = null;
		if (current) await (await current.catch(() => null))?.close().catch(() => {});
	}

	return { screenshot, close };
}
