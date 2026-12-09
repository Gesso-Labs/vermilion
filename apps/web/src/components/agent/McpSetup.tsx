"use client";

import type { AgentSnapshot } from "@design-studio/editor-engine";
import { useState } from "react";
import { serverUrl } from "@/lib/api";
import { CommandLine, CopyButton } from "../ui/CopyButton";
import { Segmented } from "../workspace/Segmented";

type Client = "claude" | "cursor" | "codex" | "stdio";

const CLIENTS = [
	{ value: "claude", label: "Claude Code" },
	{ value: "cursor", label: "Cursor" },
	{ value: "codex", label: "Codex" },
	{ value: "stdio", label: "Other" },
] as const;

/** The default local server, where the stdio bridge connects unless VERMILION_URL says otherwise. */
const DEFAULT_MCP_URL = "http://localhost:4317/mcp";

/** A config file's snippet with a copy button. */
function Snippet({ file, text }: { file: string; text: string }) {
	return (
		<div className="vm-snippet">
			<div className="vm-snippet-head">
				<code className="vm-snippet-file">{file}</code>
				<CopyButton text={text} />
			</div>
			<pre className="vm-snippet-body">
				<code>{text}</code>
			</pre>
		</div>
	);
}

function Setup({ client, url }: { client: Client; url: string }) {
	switch (client) {
		case "claude":
			return <CommandLine command={`claude mcp add --transport http vermilion ${url}`} />;
		case "cursor":
			return <Snippet file=".cursor/mcp.json" text={JSON.stringify({ mcpServers: { vermilion: { url } } }, null, 2)} />;
		case "codex":
			// Codex stops a tool after 60 s by default; a first site_screenshot can start the dev server, which takes longer.
			return <Snippet file="~/.codex/config.toml" text={`[mcp_servers.vermilion]\nurl = "${url}"\ntool_timeout_sec = 600`} />;
		case "stdio":
			return (
				<>
					<p className="vm-detail-text">
						For agents that only run local (stdio) MCP servers, use this as the server command (needs Node.js 20+):
					</p>
					<CommandLine command={`${url === DEFAULT_MCP_URL ? "" : `VERMILION_URL=${url} `}npx -y vermilion-mcp`} />
				</>
			);
	}
}

/**
 * Agent settings' "Use Vermilion from your coding agent": how to connect Claude Code, Cursor, Codex or any MCP client to
 * this studio's local server, and which outside agents are connected to the open project right now.
 */
export function McpSetup({ snapshot }: { snapshot: AgentSnapshot }) {
	const [client, setClient] = useState<Client>("claude");
	const url = `${serverUrl()}/mcp`;
	const connected = [...new Set(snapshot.outsideAgents.map((a) => a.client))];
	return (
		<div className="vm-mcp" data-testid="mcp-setup">
			<p className="vm-mcp-intro">
				Claude Code, Cursor, Codex and other MCP clients can design and build here with the same tools as the built-in agent. You watch
				their work live in the project.
			</p>
			<Segmented label="Coding agent" value={client} options={CLIENTS} onChange={setClient} />
			<Setup client={client} url={url} />
			<p className="vm-mcp-status" data-state={connected.length ? "online" : undefined} aria-live="polite">
				<span className="vm-badge-dot" aria-hidden="true" />
				{connected.length ? `Connected: ${connected.join(", ")}` : "No coding agent is connected to this project"}
			</p>
		</div>
	);
}
