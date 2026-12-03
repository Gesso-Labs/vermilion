import { FORMATS } from "../../onboarding/formats";
import { FormatPreview } from "./FormatPreview";

const COLLAGE = ["story", "instagram-post", "slide"].flatMap((id) => FORMATS.filter((f) => f.id === id));

/** No projects yet: three small mock designs, overlapping like prints on a table. */
export function EmptyCollage() {
	return (
		<span className="vx-collage" aria-hidden="true">
			{COLLAGE.map((f) => (
				<span key={f.id} className="vx-collage-item" data-format={f.id}>
					<FormatPreview formatId={f.id} width={f.width} height={f.height} wellAspect={f.width / f.height} />
				</span>
			))}
		</span>
	);
}

/** No search results: empty, monochrome artboards. */
export function EmptyFrames() {
	return (
		<svg className="vx-frames" viewBox="0 0 96 56" aria-hidden="true" focusable="false">
			<rect x="6.5" y="12.5" width="26" height="34" rx="2" fill="#18181B" stroke="#3A3A40" />
			<rect x="38.5" y="6.5" width="30" height="40" rx="2" fill="#1F1F23" stroke="#4A4A52" />
			<rect x="44" y="12" width="12" height="2.4" rx="1.2" fill="#4A4A52" />
			<rect x="44" y="17" width="19" height="2" rx="1" fill="#3A3A40" />
			<rect x="74.5" y="18.5" width="16" height="28" rx="2" fill="#18181B" stroke="#3A3A40" />
			<line x1="4" y1="50.5" x2="92" y2="50.5" stroke="#2E2E33" />
		</svg>
	);
}
