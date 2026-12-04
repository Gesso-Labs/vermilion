import type { ReactNode } from "react";

/** Inside of a format/template card: the preview well, the name and a quiet detail line. */
export function TileBody({ art, name, detail }: { art: ReactNode; name: string; detail: string }) {
	return (
		<>
			<span className="vx-well" aria-hidden="true">
				{art}
			</span>
			<span className="vx-meta">
				<span className="vx-name">{name}</span>
				<span className="vx-detail">{detail}</span>
			</span>
		</>
	);
}

/** "1080 × 1350", or the format's own note ("297 × 420 mm"). */
export const sizeDetail = (format: { width: number; height: number; note?: string }) => format.note ?? `${format.width} × ${format.height}`;
