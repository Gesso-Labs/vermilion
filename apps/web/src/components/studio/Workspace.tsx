/** Center column: the zoomable canvas with its selection overlay, and the HTML code dock below it. */
export function Workspace() {
	return (
		<main id="center">
			<div id="viewport" tabIndex={-1}>
				<div id="world">
					<div id="artboard" />
				</div>
				<svg id="overlay" xmlns="http://www.w3.org/2000/svg" />
				<div className="statusbar ui" id="statusbar" />
			</div>
			<CodeDock />
		</main>
	);
}

function CodeDock() {
	return (
		<section id="codeDock" className="ui">
			<div className="dock-resizer" id="dockResizer" title="Drag to resize" />
			<div className="dock-head" id="codeHead">
				<button type="button" className="icon-btn" id="codeToggle" title="Show / hide code (Ctrl+J)" />
				<span className="dock-title">HTML</span>
				<button type="button" className="code-tab" data-tab="element" title="HTML of the selected layers">
					Selected layer
				</button>
				<button type="button" className="code-tab" data-tab="artboard" title="HTML of the whole artboard">
					Artboard
				</button>
				<span className="code-status" id="codeStatus" />
				<label className="check" title="Apply edits to the canvas while typing">
					<input type="checkbox" id="codeLive" />
					<span>Live</span>
				</label>
				<button type="button" className="btn small" id="codeApply" title="Apply (Ctrl+Enter)">
					Apply
				</button>
				<button type="button" className="btn small" id="codeFormat" title="Re-format the code">
					Format
				</button>
				<button type="button" className="btn small" id="codeCopy" title="Copy this code">
					Copy
				</button>
			</div>
			<div className="dock-body" id="codeBody" />
		</section>
	);
}
