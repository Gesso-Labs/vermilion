/**
 * Serves the fake Vercel API for the browser tests and screenshots:
 *
 *   bun packages/deploy/scripts/fake-vercel.ts [--port 4411] [--build-polls 3]
 *
 * Start the local server with VERCEL_API_URL=http://localhost:4411 and connect with the token "vercel_fake_token".
 */
import { parseArgs } from "node:util";
import { createFakeVercel, FAKE_TOKEN } from "../src/testing/fake-vercel.ts";

const { values } = parseArgs({
	args: Bun.argv.slice(2),
	options: { port: { type: "string", default: "4411" }, "build-polls": { type: "string", default: "3" } },
});

const fake = createFakeVercel({ buildPolls: Number(values["build-polls"]) });
const server = Bun.serve({
	port: Number(values.port),
	hostname: "127.0.0.1",
	fetch: (req) => (new URL(req.url).pathname === "/health" ? Response.json({ ok: true }) : fake.handle(req)),
});
console.log(`Fake Vercel API → http://localhost:${server.port} (token: ${FAKE_TOKEN})`);
