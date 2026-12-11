/**
 * A stand-in for `next dev` in tests: `bun fake-dev.ts <port> [mode]`, the mode defaulting to the project's
 * `fake-mode` file (else "serve").
 *   serve        spawns a child process that serves HTTP on the port (like `bun x next` → node), then waits
 *   crash        prints an error and exits at once
 *   crash-later  serves, then exits with an error a moment after the first request
 *   taken-once   the first time (no "taken" file yet) fails like a port already in use, then serves
 *   child        (internal) the serving child
 * While serving, `POST /print` prints each line of the body (lines starting with "!" go to stderr), standing in for
 * the compiler's output.
 */
const [portArg, modeArg] = process.argv.slice(2);
const port = Number(portArg);
const modeFile = Bun.file("fake-mode");
const mode = modeArg ?? ((await modeFile.exists()) ? (await modeFile.text()).trim() : "serve");

function serve() {
	Bun.serve({
		port,
		hostname: "127.0.0.1",
		async fetch(req) {
			if (new URL(req.url).pathname !== "/print") return new Response("hello from the fake dev server");
			for (const line of (await req.text()).split("\n")) {
				if (line.startsWith("!")) console.error(line.slice(1));
				else console.log(line);
			}
			return new Response("printed");
		},
	});
	console.log(`ready on ${port}`);
}

if (mode === "taken-once" && !(await Bun.file("taken").exists())) {
	await Bun.write("taken", String(port));
	console.error(`Error: listen EADDRINUSE: address already in use 127.0.0.1:${port}`);
	process.exit(1);
}

if (mode === "crash") {
	console.error("Error: Cannot find module 'next'");
	process.exit(3);
} else if (mode === "crash-later") {
	Bun.serve({
		port,
		hostname: "127.0.0.1",
		fetch() {
			setTimeout(() => {
				console.error("Error: the compiler crashed");
				process.exit(1);
			}, 200);
			return new Response("ok");
		},
	});
} else if (mode === "child") {
	serve();
} else if (mode === "taken-once" || mode === "serve") {
	const child = Bun.spawn([process.execPath, import.meta.path, String(port), "child"], { stdout: "inherit", stderr: "inherit" });
	console.log(`started child ${child.pid}`);
	await child.exited;
}
