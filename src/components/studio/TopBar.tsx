/** Top bar: brand, menus and tools (filled by the editor engine), zoom, agent toggle and export. */
export function TopBar() {
	return (
		<header className="topbar ui">
			<div className="brand">
				<span id="brandIcon" />
				<span>Design Studio</span>
			</div>
			<nav className="menubar" id="menubar" />
			<div className="tools" id="tools" />
			<div className="topbar-right">
				<div className="zoom-control">
					<button id="zoomOut" title="Zoom out (Ctrl+-)">
						−
					</button>
					<button id="zoomLabel" title="Zoom to fit (Shift+1)">
						100%
					</button>
					<button id="zoomIn" title="Zoom in (Ctrl+=)">
						+
					</button>
				</div>
				<button className="btn agent-toggle" id="agentToggle" title="Design agent (Ctrl+L)">
					Agent
				</button>
				<button className="btn primary" id="exportBtn" title="Export (Ctrl+E)">
					Export
				</button>
			</div>
		</header>
	);
}
