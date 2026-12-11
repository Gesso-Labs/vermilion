import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

/** Functional icons only (close, chevrons, check, copy), 1.5 stroke per the design system. */
function Icon({ size = 16, children, ...rest }: IconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.5}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			focusable="false"
			{...rest}
		>
			{children}
		</svg>
	);
}

/** Lucide "sparkles": the skills library. */
export const SparklesIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.14-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0L14.06 8.5a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96L15.5 14.06a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z" />
		<path d="M20 3v4M22 5h-4" />
	</Icon>
);

export const CheckIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M5 12.5l4.2 4.2L19 7" />
	</Icon>
);

export const CloseIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M6 6l12 12M18 6L6 18" />
	</Icon>
);

export const CopyIcon = (p: IconProps) => (
	<Icon {...p}>
		<rect x="9" y="9" width="11" height="11" rx="2.5" />
		<path d="M15 9V6.5A2.5 2.5 0 0 0 12.5 4h-6A2.5 2.5 0 0 0 4 6.5v6A2.5 2.5 0 0 0 6.5 15H9" />
	</Icon>
);

export const ArrowLeftIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M15 6l-6 6 6 6" />
	</Icon>
);

export const ArrowRightIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M9 6l6 6-6 6" />
	</Icon>
);

export const ChevronDownIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M6 9l6 6 6-6" />
	</Icon>
);

export const MoreIcon = (p: IconProps) => (
	<Icon {...p}>
		<circle cx="5" cy="12" r="1" />
		<circle cx="12" cy="12" r="1" />
		<circle cx="19" cy="12" r="1" />
	</Icon>
);

export const RefreshIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5" />
		<path d="M20 3.5v5h-5" />
	</Icon>
);

export const PlusIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M12 5v14M5 12h14" />
	</Icon>
);

export const MinusIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M5 12h14" />
	</Icon>
);

/** Fit to view (Lucide "scan"). */
export const FitIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
	</Icon>
);

/** An outside agent connected over MCP (Lucide "plug"). */
export const PlugIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" />
	</Icon>
);

/** Lucide "play". */
export const PlayIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M6 3l14 9-14 9V3Z" />
	</Icon>
);

/** Links that leave the studio (Lucide "external-link"). */
export const ExternalLinkIcon = (p: IconProps) => (
	<Icon {...p}>
		<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
	</Icon>
);
