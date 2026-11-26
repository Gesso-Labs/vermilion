/** Top bar: brand, menus and tools (filled by the editor engine), zoom, agent toggle and export. */
export function TopBar() {
	return (
		<header className="topbar ui">
			<div className="brand">
				{/* biome-ignore lint/performance/noImgElement: a static 18px SVG logo needs no Next.js image optimisation */}
				<img className="brand-mark" src="/icon.svg" width={18} height={18} alt="" />
				<span>Vermilion</span>
			</div>
			<nav className="menubar" id="menubar" />
			<div className="tools" id="tools" />
			<div className="topbar-right">
				<div className="zoom-control">
					<button type="button" id="zoomOut" title="Zoom out (Ctrl+-)">
						−
					</button>
					<button type="button" id="zoomLabel" title="Zoom to fit (Shift+1)">
						100%
					</button>
					<button type="button" id="zoomIn" title="Zoom in (Ctrl+=)">
						+
					</button>
				</div>
				<button type="button" className="btn agent-toggle" id="agentToggle" title="Design agent (Ctrl+L)">
					Agent
				</button>
				<button type="button" className="btn primary" id="exportBtn" title="Export (Ctrl+E)">
					Export
				</button>
			</div>
		</header>
	);
}
