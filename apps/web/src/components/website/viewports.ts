/** The device widths the website editor previews (CSS pixels). */
export const DEVICES = [
	{ id: "mobile", label: "Mobile", width: 390 },
	{ id: "tablet", label: "Tablet", width: 834 },
	{ id: "desktop", label: "Desktop", width: 1440 },
] as const;

export type Device = (typeof DEVICES)[number];
export type DeviceId = Device["id"];
/** One device, or all three side by side. */
export type Viewport = DeviceId | "all";

export const VIEWPORT_OPTIONS: readonly { value: Viewport; label: string }[] = [
	...DEVICES.map((d) => ({ value: d.id, label: d.label })),
	{ value: "all", label: "All three" },
];

export const isViewport = (value: unknown): value is Viewport => VIEWPORT_OPTIONS.some((o) => o.value === value);

export const devicesFor = (viewport: Viewport): readonly Device[] =>
	viewport === "all" ? DEVICES : DEVICES.filter((d) => d.id === viewport);

/** "Desktop (1440 px)", or the three widths for "All three": for the agent's prompt context. */
export const describeViewport = (viewport: Viewport) =>
	devicesFor(viewport)
		.map((d) => `${d.label} (${d.width} px)`)
		.join(", ");
