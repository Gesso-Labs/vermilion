/** Agent chat panel. Connection, transcript and tool execution live in @design-studio/editor-engine (agent/agent-panel.ts). */
export function AgentPanel() {
	return (
		<aside className="panel ui" id="agentPanel" aria-label="Agent">
			<div className="agent-head">
				<span id="agentIcon" className="agent-icon" />
				<span className="agent-title" id="agentTitle">
					Agent
				</span>
				<span className="conn-dot" id="agentConn" />
				<span className="spacer" />
				<button type="button" className="icon-btn" id="agentSettings" title="Agent settings" aria-label="Agent settings" />
				<button type="button" className="icon-btn" id="agentNew" title="New chat" aria-label="New chat" />
				<button type="button" className="icon-btn" id="agentClose" title="Hide the agent (Ctrl+L)" aria-label="Hide the agent" />
			</div>
			{/* Shown by the engine once an agent runs (inline style: .agent-config sets display:flex, which beats [hidden]). */}
			<div className="agent-config" id="agentConfig" style={{ display: "none" }}>
				<select id="agentModel" title="Model" aria-label="Model" />
				<select id="agentThinking" title="How much the model thinks before acting" aria-label="Thinking effort" />
			</div>
			<div className="agent-warning" id="agentVision" hidden>
				This model can&apos;t see images, so it can&apos;t check its own renders. Pick a vision model for the best results.
			</div>
			<div className="agent-offline" id="agentOffline" role="status">
				<pre id="agentOfflineText" />
			</div>
			<div className="agent-log" id="agentLog" />
			<div className="agent-composer">
				<div className="agent-context" id="agentContext" />
				<div className="agent-attachments" id="agentAttachments" />
				<textarea
					id="agentInput"
					rows={2}
					aria-label="Message the agent"
					placeholder="Describe a design or a change… (paste or drop reference images)"
				/>
				<div className="composer-actions">
					<button
						type="button"
						className="icon-btn"
						id="agentAttach"
						title="Attach reference images"
						aria-label="Attach reference images"
					/>
					<span className="composer-hint">Enter to send · Shift+Enter for a new line</span>
					<button type="button" className="btn primary" id="agentSend">
						Send
					</button>
				</div>
			</div>
		</aside>
	);
}
