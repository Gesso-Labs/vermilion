/**
 * Website project thumbnails: the server renders the site's home page at 1440×900 to a 640px-wide PNG and saves it as
 * the project thumbnail, when the project's dev server becomes running and after an agent run that changed the
 * project's files. Only a running dev server is rendered; failures are logged, never reported to the studio.
 */
import type { CodeProjects } from "@design-studio/code-projects";
import type { OpenProject } from "@design-studio/design-tools/server";
import type { Renderer } from "@design-studio/renderer";

export const THUMBNAIL_VIEWPORT = { width: 1440, height: 900 } as const;
export const THUMBNAIL_WIDTH = 640;

export interface ThumbnailerOptions {
	dev: Pick<CodeProjects["dev"], "status" | "subscribe">;
	renderer: Pick<Renderer, "screenshot">;
	writeThumbnail(workspaceId: string, projectId: string, png: Uint8Array): Promise<unknown>;
	log(line: string): void;
}

export interface Thumbnailer {
	/** Renders a thumbnail of the project whenever its dev server becomes running. */
	watch(open: OpenProject): void;
	/** A code tool changed the project's files: render it when the agent run ends. */
	changed(open: OpenProject): void;
	/** The agent run ended: render every project it changed. */
	runEnded(): void;
	/** Resolves once every render that is under way has finished. */
	idle(): Promise<void>;
	dispose(): void;
}

interface Target {
	workspaceId: string;
	projectId: string;
	name: string;
	dir: string;
}

const target = ({ project, dir }: OpenProject): Target => ({
	workspaceId: project.workspaceId,
	projectId: project.id,
	name: project.name,
	dir,
});

export function createThumbnailer(options: ThumbnailerOptions): Thumbnailer {
	const { dev, renderer, log } = options;
	const watched = new Map<string, () => void>();
	const changed = new Map<string, Target>();
	/** Per project folder: the render under way, and whether another one was asked for meanwhile. */
	const rendering = new Map<string, { done: Promise<void>; again: Target | null }>();

	async function render(t: Target): Promise<void> {
		const server = dev.status(t.dir);
		if (server.state !== "running" || !server.url) return;
		const shot = await renderer.screenshot(new URL("/", server.url).href, {
			...THUMBNAIL_VIEWPORT,
			scale: THUMBNAIL_WIDTH / THUMBNAIL_VIEWPORT.width,
		});
		if (shot.status !== null && shot.status >= 400) throw new Error(`the home page answered HTTP ${shot.status}`);
		await options.writeThumbnail(t.workspaceId, t.projectId, shot.png);
	}

	/** Renders now, or once more after the render under way, so the thumbnail shows the latest state. */
	function schedule(t: Target): void {
		const busy = rendering.get(t.dir);
		if (busy) {
			busy.again = t;
			return;
		}
		const entry: { done: Promise<void>; again: Target | null } = { done: Promise.resolve(), again: null };
		entry.done = (async () => {
			let next: Target | null = t;
			while (next) {
				const current: Target = next;
				entry.again = null;
				await render(current).catch((err: unknown) =>
					log(`Couldn't update the thumbnail of "${current.name}": ${err instanceof Error ? err.message : String(err)}`),
				);
				next = entry.again;
			}
			rendering.delete(t.dir);
		})();
		rendering.set(t.dir, entry);
	}

	return {
		watch(open) {
			if (watched.has(open.dir)) return;
			const t = target(open);
			let previous = dev.status(open.dir).state;
			watched.set(
				open.dir,
				dev.subscribe(open.dir, (server) => {
					if (server.state === "running" && previous !== "running") schedule(t);
					previous = server.state;
				}),
			);
		},
		changed(open) {
			changed.set(open.dir, target(open));
		},
		runEnded() {
			for (const t of changed.values()) schedule(t);
			changed.clear();
		},
		async idle() {
			while (rendering.size) await Promise.all([...rendering.values()].map((r) => r.done));
		},
		dispose() {
			for (const unsubscribe of watched.values()) unsubscribe();
			watched.clear();
			changed.clear();
		},
	};
}
