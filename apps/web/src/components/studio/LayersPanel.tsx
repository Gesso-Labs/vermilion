/** Left sidebar: the layer tree (rendered by the editor engine). */
export function LayersPanel() {
	return (
		<aside className="panel ui" id="layersPanel">
			<div className="panel-head">Layers</div>
			<ul className="layer-tree" id="layerTree" />
		</aside>
	);
}
