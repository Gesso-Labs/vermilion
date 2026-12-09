#!/usr/bin/env bun
/**
 * vermilion-mcp: Vermilion's MCP server over stdio, for MCP clients that only speak stdio. It forwards everything to
 * the running Vermilion server's Streamable HTTP endpoint (VERMILION_URL, default http://localhost:4317/mcp).
 *
 *   bunx @design-studio/mcp-server
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createBridge, DEFAULT_URL } from "./bridge.ts";

const url = new URL(process.env.VERMILION_URL?.trim() || DEFAULT_URL);
const bridge = createBridge({
	url,
	local: new StdioServerTransport(),
	log: (line) => process.stderr.write(`[vermilion-mcp] ${line}\n`),
	onClosed: () => process.exit(0),
});
await bridge.start();
// The client closed our stdin: it is done with us.
process.stdin.on("end", () => void bridge.close());
process.on("SIGINT", () => void bridge.close());
process.on("SIGTERM", () => void bridge.close());
