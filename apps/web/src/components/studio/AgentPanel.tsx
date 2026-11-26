/** Design agent chat panel. Connection, transcript and tool execution live in src/lib/studio/agent. */
export function AgentPanel() {
	return (
		<aside className="panel ui" id="agentPanel">
			<div className="agent-head">
				<span id="agentIcon" className="agent-icon" />
				<span className="agent-title">Design Agent</span>
				<span className="conn-dot" id="agentConn" />
				<span className="spacer" />
				<button type="button" className="icon-btn" id="agentNew" title="New chat" />
				<button type="button" className="icon-btn" id="agentClose" title="Hide the agent (Ctrl+L)" />
			</div>
			<div className="agent-config">
				<select id="agentModel" title="Model" />
				<select id="agentThinking" title="How much the model thinks before acting" />
			</div>
			<div className="agent-warning" id="agentVision" hidden>
				This model can&apos;t see images, so it can&apos;t check its own renders. Pick a vision model for the best results.
			</div>
			<div className="agent-offline" id="agentOffline">
				<pre id="agentOfflineText" />
			</div>
			<div className="agent-log" id="agentLog" />
			<div className="agent-composer">
				<div className="agent-context" id="agentContext" />
				<div className="agent-attachments" id="agentAttachments" />
				<textarea id="agentInput" rows={2} placeholder="Describe a design or a change… (paste or drop reference images)" />
				<div className="composer-actions">
					<button type="button" className="icon-btn" id="agentAttach" title="Attach reference images" />
					<span className="composer-hint">Enter to send · Shift+Enter for a new line</span>
					<button type="button" className="btn primary" id="agentSend">
						Send
					</button>
				</div>
			</div>
		</aside>
	);
}
