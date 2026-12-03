import { AgentStatusBadge } from "../agent/AgentStatusBadge";
import { HomeLink, ProjectTitle } from "./ProjectTitle";

/** Top bar: Home link, project name and save state, menus and tools (filled by the editor engine), zoom, agent status, agent toggle and export. */
export function TopBar() {
	return (
		<header className="topbar ui">
			<div className="brand">
				<HomeLink />
				<ProjectTitle />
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
				<AgentStatusBadge />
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
