import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, prepare, projectPath, test } from "./fixtures";

/** Text of a tool result's content. */
const resultText = (result: Record<string, unknown>) =>
	Array.isArray(result.content)
		? result.content
				.map((c: unknown) => (typeof c === "object" && c !== null && "text" in c && typeof c.text === "string" ? c.text : ""))
				.join("\n")
		: "";

test("an outside agent (MCP) works in a website project live: its own turn in the panel, its files in the tree", async ({
	page,
	api,
	serverUrl,
}) => {
	const errors: string[] = [];
	page.on("pageerror", (err) => errors.push(err.message));
	// The agent socket carries the outside agent's activity and the project's live changes.
	await prepare(page, serverUrl, true, { agentSocket: true });
	const project = await api.createWebsite("Outside agent", "blank");
	await page.goto(projectPath(project));
	await expect(page.getByTestId("project-name")).toHaveText(project.name);
	await page.getByRole("radio", { name: "Code" }).click();
	const files = page.getByTestId("site-files");
	await expect(files.locator('[data-path="app/page.tsx"]')).toBeVisible();

	// "claude-code" is the name Claude Code gives itself; the studio shows it by its product name.
	const client = new Client({ name: "claude-code", version: "1.0.0" });
	const transport = new StreamableHTTPClientTransport(new URL(`${serverUrl}/mcp`));
	await client.connect(transport);
	try {
		const opened = await client.callTool({
			name: "vermilion_open_project",
			arguments: { workspace: project.workspaceId, project: project.id },
		});
		expect(opened.isError ?? false).toBe(false);
		expect(resultText(opened)).toContain(projectPath(project));

		// Its presence shows in the panel header.
		await expect(page.getByTestId("outside-agent-status")).toHaveText("Claude Code connected");

		const path = "components/mcp-note.tsx";
		const written = await client.callTool({
			name: "code_write_file",
			arguments: { path, content: "export function McpNote() {\n  return <p>Written over MCP</p>;\n}\n" },
		});
		expect(written.isError ?? false).toBe(false);
		expect(await api.readFile(project, path)).toContain("Written over MCP");

		// Its own turn, headed with its name, with the step grouped like the built-in agent's.
		const turn = page.locator('.outside-turn[data-client="Claude Code"]').last();
		await expect(turn.locator(".outside-name")).toHaveText("Claude Code");
		await turn.locator(".activity-head").click();
		await expect(turn.locator(".step.done", { hasText: path })).toContainText("Wrote");
		// The file appears in the tree without a reload.
		await expect(files.locator(`[data-path="${path}"]`)).toBeVisible();

		// Ending the session: the panel no longer lists it as connected.
		await transport.terminateSession();
		await expect(page.getByTestId("outside-agent-status")).toHaveCount(0);
	} finally {
		await client.close();
	}
	expect(errors, "page errors").toEqual([]);
});
