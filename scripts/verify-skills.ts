/**
 * Verifies the skill library (kits/web-motion) end to end, the way the agent uses it: scaffolds a blank website in a
 * temp folder, runs skill_add for every code skill (real package installs), puts each skill's demo.tsx at
 * /demo/<id>, then runs `tsc --noEmit` and `next build` on the project.
 *
 *   bun scripts/verify-skills.ts [--keep] [--record] [--only id,id] [--port 4431]
 *
 * --record also serves the build, opens every demo in Chrome (Playwright), scrolls and moves the pointer while
 * recording, fails on console errors, and writes a small looping clip per skill to apps/web/public/library/<id>.mp4
 * (and a still <id>.jpg; --clips id,id limits the clips to those skills, the others get the still only) for the
 * studio's Library panel. --keep leaves the project folder for a look.
 */
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";
import { createCodeProjects } from "../packages/code-projects/src/index.ts";
import { createSkillLibrary, createToolExecutor, type OpenProject, SKILL_DEMO_FILE } from "../packages/design-tools/src/server/index.ts";
import type { Renderer } from "../packages/renderer/src/index.ts";

const argv = Bun.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const option = (name: string) => {
	const i = argv.indexOf(`--${name}`);
	return i >= 0 ? argv[i + 1] : undefined;
};
const ROOT = path.join(import.meta.dir, "..");
const CLIPS = path.join(ROOT, "apps", "web", "public", "library");
const port = Number(option("port") ?? 4431);
const only = option("only")?.split(",");
/** With --record: the skills that get a looping clip; the others get a still only. Default: all. */
const clips = option("clips")?.split(",");

function run(cmd: string[], cwd: string, timeoutMs = 600_000): Promise<{ code: number; out: string }> {
	const proc = Bun.spawn(cmd, {
		cwd,
		stdout: "pipe",
		stderr: "pipe",
		stdin: "ignore",
		windowsHide: true,
		env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
	});
	const timer = setTimeout(() => proc.kill(), timeoutMs);
	return Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]).then(([out, err, code]) => {
		clearTimeout(timer);
		return { code, out: `${out}${err}` };
	});
}

const skills = createSkillLibrary();
const all = (await skills.list()).filter((s) => s.files.length && (!only || only.includes(s.id)));
const temp = await mkdtemp(path.join(tmpdir(), "vermilion-skills-verify-"));
const dir = path.join(temp, "site");
await mkdir(dir);
console.log(`Project: ${dir}`);
const code = createCodeProjects();
let failed = false;
try {
	await code.scaffold(dir, "blank", "Skill check");
	const renderer: Renderer = {
		screenshot: async () => {
			throw new Error("Not used.");
		},
		close: async () => {},
	};
	const open: OpenProject = {
		dir,
		project: {
			id: "skill-check",
			workspaceId: "ws",
			name: "Skill check",
			type: "website",
			size: null,
			createdAt: new Date().toISOString(),
			updatedAt: new Date().toISOString(),
			openedAt: null,
			thumbnailVersion: 0,
		},
	};
	const execute = createToolExecutor({ callStudio: async () => ({ text: "" }), openProject: async () => open, code, renderer, skills });

	console.log("Installing the template's dependencies…");
	const install = await run([process.execPath, "install"], dir);
	if (install.code !== 0) throw new Error(`bun install failed:\n${install.out}`);

	for (const meta of all) {
		const out = await execute("skill_add", { id: meta.id }, undefined);
		console.log(
			`skill_add ${meta.id}: ${out.text
				.split("\n")
				.slice(1, 1 + meta.files.length + 1)
				.join(" | ")}`,
		);
		const skill = await skills.get(meta.id);
		if (!skill.demo) throw new Error(`${meta.id} has no ${SKILL_DEMO_FILE}.`);
		await mkdir(path.join(dir, "app", "demo", meta.id), { recursive: true });
		await writeFile(path.join(dir, "app", "demo", meta.id, "page.tsx"), skill.demo);
	}

	// Sample media the demos use: a short clip and its poster.
	const samples = path.join(dir, "public", "library-samples");
	await mkdir(samples, { recursive: true });
	const clip = await run(
		[
			"ffmpeg",
			"-y",
			"-f",
			"lavfi",
			"-i",
			"testsrc2=size=1280x720:rate=30:duration=6",
			"-vf",
			"hue=s=0.4",
			"-c:v",
			"libx264",
			"-g",
			"2",
			"-pix_fmt",
			"yuv420p",
			"-an",
			"-movflags",
			"+faststart",
			path.join(samples, "clip.mp4"),
		],
		dir,
	);
	if (clip.code !== 0) throw new Error(`ffmpeg failed:\n${clip.out.slice(-800)}`);
	await run(["ffmpeg", "-y", "-i", path.join(samples, "clip.mp4"), "-frames:v", "1", "-q:v", "4", path.join(samples, "poster.jpg")], dir);
	await run(
		["ffmpeg", "-y", "-i", path.join(samples, "poster.jpg"), "-vf", "negate,hue=h=40", "-q:v", "4", path.join(samples, "reveal.jpg")],
		dir,
	);
	await mkdir(path.join(samples, "seq"), { recursive: true });
	await run(
		[
			"ffmpeg",
			"-y",
			"-i",
			path.join(samples, "clip.mp4"),
			"-vf",
			"fps=8,scale=960:-2",
			"-q:v",
			"5",
			path.join(samples, "seq", "frame-%03d.jpg"),
		],
		dir,
	);

	const links = all.map((s) => `<li><a href="/demo/${s.id}">${s.title}</a></li>`).join("\n\t\t\t\t");
	await writeFile(
		path.join(dir, "app", "page.tsx"),
		`export default function Home() {\n\treturn (\n\t\t<main className="p-10">\n\t\t\t<ul>\n\t\t\t\t${links}\n\t\t\t</ul>\n\t\t</main>\n\t);\n}\n`,
	);

	console.log("tsc --noEmit…");
	const tsc = await run([process.execPath, path.join("node_modules", "typescript", "bin", "tsc"), "--noEmit", "--pretty", "false"], dir);
	if (tsc.code !== 0) {
		failed = true;
		console.log(`TypeScript errors:\n${tsc.out}`);
	} else console.log("TypeScript: no errors.");

	console.log("next build…");
	const build = await run([process.execPath, "x", "next", "build"], dir);
	if (build.code !== 0) {
		failed = true;
		console.log(`next build failed:\n${build.out.slice(-4000)}`);
	} else
		console.log(
			`next build: ok\n${build.out
				.split("\n")
				.filter((l) => l.includes("/demo/"))
				.join("\n")}`,
		);

	if (flag("record") && !failed) failed = !(await record(dir));
} finally {
	await code.dev.stopAll();
	if (!flag("keep")) await rm(temp, { recursive: true, force: true }).catch(() => {});
}
if (failed) {
	console.log("FAILED");
	process.exit(1);
}
console.log("ALL GREEN");

/** Moves through a demo like a visitor: scrolls down in wheel steps while drifting the pointer, then drags across. */
async function visit(page: Page): Promise<void> {
	const { width, height } = page.viewportSize() ?? { width: 1280, height: 800 };
	await page.mouse.move(width / 2, height / 2);
	await page.waitForTimeout(1500);
	const total = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
	const steps = Math.min(60, Math.max(12, Math.ceil(total / 120)));
	for (let i = 0; i < steps; i++) {
		await page.mouse.move(width * (0.3 + 0.4 * Math.sin(i / 4)), height * (0.4 + 0.2 * Math.cos(i / 5)), { steps: 3 });
		if (total > 0) await page.mouse.wheel(0, total / steps);
		await page.waitForTimeout(110);
	}
	await page.waitForTimeout(600);
	if (total <= 0) {
		await page.mouse.move(width * 0.7, height / 2);
		await page.mouse.down();
		await page.mouse.move(width * 0.3, height / 2, { steps: 12 });
		await page.mouse.up();
		await page.waitForTimeout(2500);
	}
}

async function record(dir: string): Promise<boolean> {
	const server = Bun.spawn([process.execPath, "x", "next", "start", "-p", String(port), "-H", "127.0.0.1"], {
		cwd: dir,
		stdout: "ignore",
		stderr: "ignore",
		windowsHide: true,
	});
	const base = `http://127.0.0.1:${port}`;
	let ok = true;
	try {
		for (let i = 0; i < 120; i++) {
			if (
				await fetch(base).then(
					(r) => r.ok,
					() => false,
				)
			)
				break;
			await Bun.sleep(500);
		}
		await mkdir(CLIPS, { recursive: true });
		const videos = path.join(dir, ".videos");
		const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
		try {
			for (const meta of all) {
				const context = await browser.newContext({
					viewport: { width: 1280, height: 800 },
					recordVideo: { dir: path.join(videos, meta.id), size: { width: 1280, height: 800 } },
				});
				const page = await context.newPage();
				const errors: string[] = [];
				page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
				page.on("pageerror", (e) => errors.push(e.message));
				await page.goto(`${base}/demo/${meta.id}`, { waitUntil: "load" });
				await visit(page);
				await context.close();
				const [webm] = await readdir(path.join(videos, meta.id));
				if (!webm) throw new Error(`No recording for ${meta.id}.`);
				// Small looping preview for the Library panel: 480 px, 12 fps, at most 8 s, no audio.
				const out = path.join(CLIPS, `${meta.id}.mp4`);
				const wantClip = !clips || clips.includes(meta.id);
				const enc = !wantClip
					? { code: 0, out: "" }
					: await run(
							[
								"ffmpeg",
								"-y",
								"-ss",
								"1.2",
								"-t",
								"8",
								"-i",
								path.join(videos, meta.id, webm),
								"-vf",
								"fps=12,scale=480:-2",
								"-c:v",
								"libx264",
								"-crf",
								"32",
								"-preset",
								"slow",
								"-pix_fmt",
								"yuv420p",
								"-an",
								"-movflags",
								"+faststart",
								out,
							],
							dir,
						);
				await run(
					[
						"ffmpeg",
						"-y",
						// The still: a frame from the middle of the visit, where the motion is under way.
						"-ss",
						"4.5",
						"-i",
						path.join(videos, meta.id, webm),
						"-frames:v",
						"1",
						"-vf",
						"scale=480:-2",
						"-q:v",
						"5",
						path.join(CLIPS, `${meta.id}.jpg`),
					],
					dir,
				);
				const size = wantClip ? Bun.file(out).size : 0;
				console.log(
					`${meta.id}: ${errors.length ? `${errors.length} console error(s): ${errors.slice(0, 3).join(" | ")}` : "no console errors"}, ${wantClip ? `clip ${Math.round(size / 1024)} KB` : "still only"}${enc.code ? " (encode failed)" : ""}`,
				);
				if (errors.length || enc.code || size > 300 * 1024) ok = false;
			}
		} finally {
			await browser.close();
		}
		// What the Library panel can show: every clip and still now in public/library.
		const files = await readdir(CLIPS);
		const ids = (ext: string) => files.filter((f) => f.endsWith(ext)).map((f) => f.slice(0, -ext.length));
		await writeFile(path.join(CLIPS, "media.json"), `${JSON.stringify({ clips: ids(".mp4"), stills: ids(".jpg") }, null, "\t")}\n`);
	} finally {
		// next start runs under bun x: stop the whole tree.
		if (process.platform === "win32") await run(["taskkill", "/T", "/F", "/PID", String(server.pid)], dir);
		else server.kill();
	}
	return ok;
}
