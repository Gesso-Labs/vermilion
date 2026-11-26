/** Floating layers: toasts, menus and dialogs (contents rendered by the editor engine). */
export function Overlays() {
	return (
		<>
			<div id="toasts" className="ui" />
			<div id="menuLayer" className="ui" />
			<dialog id="exportDialog" className="ui" />
			<dialog id="shortcutsDialog" className="ui" />
		</>
	);
}
