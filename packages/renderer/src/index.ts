/**
 * Headless rendering for the server: one shared Playwright Chromium (the "preview browser", also used by the e2e
 * tests), launched on first use and closed with `close()`. `createBrowserInstaller` tells whether that browser is
 * installed and downloads it on request.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

/** The error of a render without the browser: read by the agent and shown in its step, so it says what to do in the studio. */
export const CHROMIUM_MISSING =
	"Couldn't take a screenshot: the preview browser isn't installed. The user can install it in Vermilion (Agent settings › Preview browser). Carry on without screenshots.";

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

export interface BrowserInstall {
	/** "missing": not installed. "failed": the latest install didn't finish (see `error`). */
	state: "ok" | "missing" | "installing" | "failed";
	/** While installing: megabytes downloaded so far; null before the first progress report. */
	downloadedMb: number | null;
	error: string | null;
}

export interface BrowserInstaller {
	status(): BrowserInstall;
	/** Starts the download unless one runs or the browser is installed; the returned status tells which. */
	install(): BrowserInstall;
	/** A render found no browser although its files look installed (a partial install). */
	markMissing(): void;
	/** Resolves when the install under way (if any) has ended. */
	settled(): Promise<void>;
}

export interface BrowserInstallerOptions {
	/** Default: Playwright's Chromium executable exists. */
	isInstalled?: () => boolean;
	/** The install command as an argument array. Default: playwright-core's own `install chromium`, run with this runtime. */
	command?: string[];
	/** The install finished and the browser is there. */
	onInstalled?(): void;
	log?(line: string): void;
}

/** playwright-core's CLI next to its entry point, run with the runtime this server runs on: no shell, no global tool. */
function installCommand(): string[] {
	const cli = path.join(path.dirname(fileURLToPath(import.meta.resolve("playwright-core"))), "cli.js");
	return [process.execPath, cli, "install", "chromium"];
}

/** "|■■■■      |  40% of 148.9 MiB": the progress lines of one download. */
const PROGRESS = /(\d+)% of ([\d.]+) MiB/;

/** The megabytes downloaded so far from the installer's output: finished downloads plus the one under way. */
export function createDownloadMeter(): (line: string) => number | null {
	let finished = 0;
	let current = 0;
	let previousPercent = 0;
	let seen = false;
	return (line) => {
		const match = PROGRESS.exec(line);
		if (!match) return seen ? Math.round(finished + current) : null;
		const percent = Number(match[1]);
		const size = Number(match[2]);
		// A lower percentage starts the next file.
		if (percent < previousPercent) {
			finished += current;
			current = 0;
		}
		previousPercent = percent;
		current = Math.max(current, (percent / 100) * size);
		if (percent === 100) {
			finished += size;
			current = 0;
			previousPercent = 0;
		}
		seen = true;
		return Math.round(finished + current);
	};
}

export function createBrowserInstaller(options: BrowserInstallerOptions = {}): BrowserInstaller {
	const isInstalled = options.isInstalled ?? isChromiumInstalled;
	let running: Promise<void> | null = null;
	let downloadedMb: number | null = null;
	let error: string | null = null;
	/** Set by a render that found no browser; cleared by a finished install. */
	let seenMissing = false;

	function status(): BrowserInstall {
		if (running) return { state: "installing", downloadedMb, error: null };
		if (!seenMissing && isInstalled()) return { state: "ok", downloadedMb: null, error: null };
		return { state: error ? "failed" : "missing", downloadedMb: null, error };
	}

	async function run(): Promise<void> {
		const meter = createDownloadMeter();
		let lastLine = "";
		const proc = Bun.spawn(options.command ?? installCommand(), { stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true });
		const read = async (stream: ReadableStream<Uint8Array>) => {
			const decoder = new TextDecoder();
			let rest = "";
			for await (const chunk of stream) {
				const lines = (rest + decoder.decode(chunk, { stream: true })).split(/\r\n|\r|\n/);
				rest = lines.pop() ?? "";
				for (const line of lines) {
					if (!line.trim()) continue;
					lastLine = line.trim();
					downloadedMb = meter(line) ?? downloadedMb;
				}
			}
		};
		const [code] = await Promise.all([proc.exited, read(proc.stdout), read(proc.stderr)]);
		if (code !== 0) throw new Error(lastLine || `the installer exited with code ${code}`);
		seenMissing = false;
		if (!isInstalled()) throw new Error("the download finished, but the browser still isn't there");
	}

	return {
		status,
		install() {
			if (!running && status().state !== "ok") {
				downloadedMb = null;
				error = null;
				const job = run()
					.then(() => {
						options.log?.("Installed the preview browser.");
						running = null;
						options.onInstalled?.();
					})
					.catch((err: unknown) => {
						error = err instanceof Error ? err.message : String(err);
						options.log?.(`Couldn't install the preview browser: ${error}`);
						running = null;
					});
				running = job;
			}
			return status();
		},
		markMissing() {
			seenMissing = true;
		},
		async settled() {
			await running;
		},
	};
}

export interface RendererOptions {
	/** A launch found no browser. */
	onMissing?(): void;
}

export function createRenderer(options: RendererOptions = {}): Renderer {
	let browser: Promise<Browser> | null = null;

	function launch(): Promise<Browser> {
		if (!browser) {
			const launching = chromium.launch({ headless: true }).catch((err: unknown) => {
				browser = null;
				const message = err instanceof Error ? err.message : String(err);
				if (!/Executable doesn't exist|install/i.test(message)) throw new Error(`Could not start Chromium: ${message}`);
				options.onMissing?.();
				throw new Error(CHROMIUM_MISSING);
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
