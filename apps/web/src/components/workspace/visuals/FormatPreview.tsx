"use client";

import type { AppTemplate, WebsiteTemplate } from "@design-studio/workspace";
import { type CSSProperties, type ReactNode, useId } from "react";

/**
 * Miniature mock designs for the format and template cards: true aspect, drawn in SVG (no images), each with its own
 * muted palette. Colour lives inside the previews only; they depict user content, the chrome around them stays grey.
 */

const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";

/** Width/height of the SVG box: the format's aspect with the longer side 120 units. */
function box(width: number, height: number) {
	const k = 120 / Math.max(width, height);
	return { w: Math.round(width * k * 10) / 10, h: Math.round(height * k * 10) / 10 };
}

/** Fills the well's width (wide art) or height (tall art) at the art's aspect ratio. */
function fit(aspect: number, wellAspect: number): CSSProperties {
	return aspect >= wellAspect ? { aspectRatio: aspect, width: "100%" } : { aspectRatio: aspect, height: "100%" };
}

/** A text line placeholder (body copy, labels) as a rounded bar. */
function Bar({ x, y, w, h = 2.4, fill, opacity = 1 }: { x: number; y: number; w: number; h?: number; fill: string; opacity?: number }) {
	return <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={fill} opacity={opacity} />;
}

type Art = (id: string, w: number, h: number) => ReactNode;

const ARTS: Record<string, Art> = {
	"instagram-post": (id) => (
		<>
			<defs>
				<linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1">
					<stop offset="0" stopColor="#D49A7C" />
					<stop offset="1" stopColor="#9A5944" />
				</linearGradient>
			</defs>
			<rect width="96" height="120" fill="#EFE8DD" />
			<rect x="6" y="6" width="84" height="64" rx="2" fill={`url(#${id}a)`} />
			<circle cx="66" cy="28" r="11" fill="#F0CDA8" opacity="0.9" />
			<path d="M6 58 Q30 44 52 54 T90 50 V70 H6 Z" fill="#7E4636" opacity="0.55" />
			<rect x="68" y="10" width="18" height="5" rx="2.5" fill="#EFE8DD" opacity="0.85" />
			<text x="8" y="85" fontFamily={FONT} fontSize="10.5" fontWeight="800" letterSpacing="-0.4" fill="#2B211C">
				Made to move.
			</text>
			<Bar x={8} y={90} w={52} fill="#2B211C" opacity={0.35} />
			<Bar x={8} y={94.5} w={38} fill="#2B211C" opacity={0.35} />
			<rect x="8" y="102" width="30" height="10" rx="5" fill="#2B211C" />
			<text x="23" y="108.6" textAnchor="middle" fontFamily={FONT} fontSize="4.2" fontWeight="600" fill="#EFE8DD">
				Shop the drop
			</text>
			<text x="88" y="109" textAnchor="end" fontFamily={FONT} fontSize="4" fontWeight="600" fill="#2B211C" opacity="0.6">
				01 / 05
			</text>
		</>
	),
	story: (id, w) => (
		<>
			<defs>
				<linearGradient id={`${id}a`} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#22304A" />
					<stop offset="0.55" stopColor="#6E5A78" />
					<stop offset="1" stopColor="#D49C7C" />
				</linearGradient>
			</defs>
			<rect width={w} height="120" fill={`url(#${id}a)`} />
			<circle cx="44" cy="50" r="15" fill="#F2CBA4" opacity="0.85" />
			<path d={`M0 72 L14 60 L26 68 L40 54 L${w} 70 V120 H0 Z`} fill="#3A2C40" opacity="0.6" />
			{[0, 1, 2].map((i) => (
				<rect key={i} x={4 + i * 20.2} y="4" width="18.6" height="1.2" rx="0.6" fill="#FFFFFF" opacity={i === 0 ? 0.95 : 0.4} />
			))}
			<circle cx="7.5" cy="11" r="2.6" fill="#F2CBA4" />
			<Bar x={12} y={10} w={18} h={2} fill="#FFFFFF" opacity={0.75} />
			<text fontFamily={FONT} fontSize="11.5" fontWeight="800" letterSpacing="-0.4" fill="#FFFFFF">
				<tspan x="6" y="86">
					Summer
				</tspan>
				<tspan x="6" y="97">
					starts here
				</tspan>
			</text>
			<rect x="16" y="106" width={w - 32} height="7" rx="3.5" fill="#FFFFFF" opacity="0.92" />
			<text x={w / 2} y="110.9" textAnchor="middle" fontFamily={FONT} fontSize="3.6" fontWeight="700" fill="#22304A">
				Swipe up
			</text>
		</>
	),
	square: () => (
		<>
			<rect width="120" height="120" fill="#DCE3D6" />
			<circle cx="60" cy="50" r="30" fill="#C2CDBA" />
			<rect x="51" y="26" width="18" height="44" rx="6" fill="#4C6A55" />
			<rect x="55" y="20" width="10" height="8" rx="2" fill="#2F4537" />
			<rect x="51" y="42" width="18" height="12" fill="#E7DCC4" />
			<ellipse cx="60" cy="73" rx="16" ry="2.2" fill="#2F4537" opacity="0.2" />
			<text x="60" y="96" textAnchor="middle" fontFamily={FONT} fontSize="12" fontWeight="800" letterSpacing="-0.4" fill="#1F2D24">
				Fresh drop
			</text>
			<Bar x={38} y={101} w={44} fill="#1F2D24" opacity={0.35} />
			<rect x="49" y="107" width="22" height="7" rx="3.5" fill="#1F2D24" />
			<text x="60" y="111.8" textAnchor="middle" fontFamily={FONT} fontSize="3.8" fontWeight="700" fill="#DCE3D6">
				$24
			</text>
			<text x="8" y="12" fontFamily={FONT} fontSize="4.2" fontWeight="700" fill="#1F2D24" opacity="0.7">
				GROVE
			</text>
		</>
	),
	"youtube-thumbnail": () => (
		<>
			<rect width="120" height="67.5" fill="#1D2331" />
			<circle cx="94" cy="30" r="34" fill="#2A3346" />
			<ellipse cx="92" cy="70" rx="22" ry="16" fill="#3E4E68" />
			<circle cx="92" cy="34" r="13" fill="#D6AC90" />
			<path d="M79 31 Q80 18 92 18 Q105 18 105 31 Q99 24 92 25 Q84 25 79 31 Z" fill="#3A2A22" />
			<circle cx="87.5" cy="34" r="1.2" fill="#3A2A22" />
			<circle cx="96.5" cy="34" r="1.2" fill="#3A2A22" />
			<ellipse cx="92" cy="40.5" rx="3.2" ry="2.4" fill="#7A3B33" />
			<text x="7" y="26" fontFamily={FONT} fontSize="12" fontWeight="900" letterSpacing="-0.4" fill="#F3EFE6">
				I TRIED
			</text>
			<rect x="6" y="30" width="44" height="15" rx="1.5" fill="#E1B54F" />
			<text x="8" y="41.8" fontFamily={FONT} fontSize="12" fontWeight="900" letterSpacing="-0.4" fill="#1D2331">
				IT ALL
			</text>
			<Bar x={7} y={51} w={30} fill="#F3EFE6" opacity={0.45} />
			<rect x="100" y="57" width="15" height="6" rx="1" fill="#000000" opacity="0.75" />
			<text x="107.5" y="61.3" textAnchor="middle" fontFamily={FONT} fontSize="3.6" fontWeight="600" fill="#FFFFFF">
				12:04
			</text>
		</>
	),
	"linkedin-banner": () => (
		<>
			<rect width="120" height="30" fill="#1F3047" />
			{[0, 1, 2, 3, 4, 5, 6].map((i) => (
				<circle key={i} cx={6 + i * 9} cy="30" r={6 + i * 3.2} fill="none" stroke="#3A5274" strokeWidth="0.6" opacity={1 - i * 0.12} />
			))}
			<circle cx="22" cy="21" r="5" fill="#A8BCD3" opacity="0.9" />
			<text x="113" y="14" textAnchor="end" fontFamily={FONT} fontSize="5.6" fontWeight="700" letterSpacing="-0.2" fill="#E8EDF3">
				Building calm software
			</text>
			<text x="113" y="20.5" textAnchor="end" fontFamily={FONT} fontSize="3" fontWeight="500" fill="#A8BCD3">
				Product design · Systems · Research
			</text>
		</>
	),
	"ad-banner": (id) => (
		<>
			<defs>
				<linearGradient id={`${id}a`} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#4A6B84" />
					<stop offset="1" stopColor="#2E4A60" />
				</linearGradient>
			</defs>
			<rect width="120" height="62.8" fill="#F2EEE8" />
			<rect x="64" width="56" height="62.8" fill={`url(#${id}a)`} />
			<circle cx="92" cy="26" r="15" fill="#E7BC93" />
			<path d="M72 50 Q86 36 104 42 L114 50 Q100 56 72 54 Z" fill="#F2EEE8" />
			<path d="M72 50 L114 50 Q100 56 72 54 Z" fill="#1E2A36" opacity="0.5" />
			<text x="7" y="13" fontFamily={FONT} fontSize="3.4" fontWeight="700" letterSpacing="0.4" fill="#A35C3D">
				WEEKEND SALE
			</text>
			<text fontFamily={FONT} fontSize="9" fontWeight="800" letterSpacing="-0.3" fill="#1E2A36">
				<tspan x="7" y="24">
					Built for
				</tspan>
				<tspan x="7" y="33">
					the bold
				</tspan>
			</text>
			<Bar x={7} y={38} w={40} fill="#1E2A36" opacity={0.35} />
			<rect x="7" y="45" width="26" height="8" rx="2" fill="#1E2A36" />
			<text x="20" y="50.3" textAnchor="middle" fontFamily={FONT} fontSize="3.4" fontWeight="700" fill="#F2EEE8">
				Claim offer
			</text>
		</>
	),
	"email-header": () => (
		<>
			<rect width="120" height="48" fill="#E7E2EF" />
			<circle cx="96" cy="24" r="18" fill="#C6B9DF" />
			<circle cx="106" cy="32" r="11" fill="#8C7BB8" />
			<rect x="82" y="16" width="12" height="16" rx="2" fill="#F6F3FA" />
			<circle cx="9" cy="9" r="2.4" fill="#2D2440" />
			<Bar x={13} y={7.8} w={12} fill="#2D2440" opacity={0.7} />
			<text x="7" y="27" fontFamily={FONT} fontSize="8.2" fontWeight="800" letterSpacing="-0.3" fill="#2D2440">
				The May edition
			</text>
			<Bar x={7} y={31.5} w={36} fill="#2D2440" opacity={0.35} />
			<text x="7" y="41" fontFamily={FONT} fontSize="3.2" fontWeight="600" fill="#6B5B92">
				ISSUE 24 · MAY 2026
			</text>
		</>
	),
	slide: () => (
		<>
			<rect width="120" height="67.5" fill="#15171C" />
			<text x="8" y="11" fontFamily={FONT} fontSize="3.2" fontWeight="600" letterSpacing="0.4" fill="#8E96A3">
				BOARD UPDATE
			</text>
			<text x="8" y="22" fontFamily={FONT} fontSize="8" fontWeight="700" letterSpacing="-0.3" fill="#F2F2F0">
				Quarterly review
			</text>
			<Bar x={8} y={26} w={38} fill="#F2F2F0" opacity={0.3} />
			<text x="8" y="48" fontFamily={FONT} fontSize="13" fontWeight="800" letterSpacing="-0.5" fill="#93C4B8">
				+38%
			</text>
			<Bar x={8} y={52} w={22} fill="#93C4B8" opacity={0.5} />
			<line x1="62" y1="57.5" x2="112" y2="57.5" stroke="#3A3F48" strokeWidth="0.5" />
			{[10, 14, 12, 19, 24, 33].map((v, i) => (
				<rect key={v} x={64 + i * 8} y={57 - v} width="5.5" height={v} rx="0.8" fill={i === 5 ? "#93C4B8" : "#38534F"} />
			))}
			<text x="112" y="63.5" textAnchor="end" fontFamily={FONT} fontSize="2.8" fill="#6B7280">
				01 / 12
			</text>
		</>
	),
	poster: () => (
		<>
			<rect width="84.8" height="120" fill="#BE5A3F" />
			<circle cx="58" cy="38" r="27" fill="#E8B46D" />
			<circle cx="58" cy="38" r="17" fill="none" stroke="#BE5A3F" strokeWidth="0.8" opacity="0.6" />
			<text x="6" y="11" fontFamily={FONT} fontSize="3.4" fontWeight="700" letterSpacing="0.5" fill="#F7EBDC">
				LIVE MUSIC · VOL. 3
			</text>
			<text fontFamily={FONT} fontSize="16" fontWeight="900" letterSpacing="-0.8" fill="#F7EBDC">
				<tspan x="5" y="80">
					LIVE AT
				</tspan>
				<tspan x="5" y="94">
					THE LIGHT
				</tspan>
			</text>
			<line x1="6" y1="101" x2="78.8" y2="101" stroke="#F7EBDC" strokeWidth="0.4" opacity="0.6" />
			<text x="6" y="108" fontFamily={FONT} fontSize="3.4" fontWeight="600" fill="#F7EBDC">
				FRI 14 MARCH
			</text>
			<text x="78.8" y="108" textAnchor="end" fontFamily={FONT} fontSize="3.4" fontWeight="600" fill="#F7EBDC">
				DOORS 8 PM
			</text>
			<Bar x={6} y={112} w={26} h={2} fill="#F7EBDC" opacity={0.5} />
		</>
	),
	"business-card": () => (
		<>
			<rect width="120" height="68.6" fill="#EEE9DF" />
			<rect width="46" height="68.6" fill="#2B302C" />
			<text x="23" y="39" textAnchor="middle" fontFamily={FONT} fontSize="15" fontWeight="800" letterSpacing="-0.6" fill="#E9E2D2">
				am
			</text>
			<circle cx="34" cy="28.5" r="1.8" fill="#C98F5C" />
			<text x="54" y="27" fontFamily={FONT} fontSize="7" fontWeight="700" letterSpacing="-0.2" fill="#2B302C">
				Alex Morgan
			</text>
			<text x="54" y="33" fontFamily={FONT} fontSize="3.4" fontWeight="500" fill="#7B7466">
				Creative director
			</text>
			<Bar x={54} y={45} w={36} h={2} fill="#2B302C" opacity={0.45} />
			<Bar x={54} y={49.5} w={28} h={2} fill="#2B302C" opacity={0.45} />
			<Bar x={54} y={54} w={32} h={2} fill="#2B302C" opacity={0.45} />
		</>
	),
	"web-hero": (id) => (
		<>
			<defs>
				<linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1">
					<stop offset="0" stopColor="#E4E7F6" />
					<stop offset="1" stopColor="#C9CFEE" />
				</linearGradient>
			</defs>
			<rect width="120" height="75" fill="#F6F5F2" />
			<BrowserChrome w={120} tone="light" />
			<circle cx="9" cy="14.5" r="2" fill="#1B1B1F" />
			<Bar x={12.5} y={13.3} w={10} fill="#1B1B1F" opacity={0.8} />
			{[0, 1, 2].map((i) => (
				<Bar key={i} x={62 + i * 11} y={13.5} w={8} h={2} fill="#1B1B1F" opacity={0.4} />
			))}
			<rect x="98" y="11.5" width="15" height="6" rx="3" fill="#1B1B1F" />
			<text fontFamily={FONT} fontSize="7.6" fontWeight="800" letterSpacing="-0.3" fill="#1B1B1F">
				<tspan x="8" y="33">
					Design that
				</tspan>
				<tspan x="8" y="41.5">
					ships itself
				</tspan>
			</text>
			<Bar x={8} y={46} w={44} fill="#1B1B1F" opacity={0.3} />
			<Bar x={8} y={50} w={34} fill="#1B1B1F" opacity={0.3} />
			<rect x="8" y="56" width="20" height="7" rx="3.5" fill="#4F5BB0" />
			<text x="18" y="60.7" textAnchor="middle" fontFamily={FONT} fontSize="3.2" fontWeight="700" fill="#FFFFFF">
				Start free
			</text>
			<rect x="30.5" y="56.25" width="19" height="6.5" rx="3.25" fill="none" stroke="#1B1B1F" strokeWidth="0.5" opacity="0.5" />
			<rect x="62" y="24" width="51" height="42" rx="3" fill={`url(#${id}a)`} />
			<rect x="67" y="29" width="41" height="32" rx="2" fill="#FFFFFF" />
			<Bar x={71} y={33} w={16} fill="#1B1B1F" opacity={0.6} />
			{[0, 1, 2].map((i) => (
				<rect key={i} x={71 + i * 12.3} y="39" width="10" height="9" rx="1.2" fill={["#E4E7F6", "#E9E1D6", "#DDE8E2"][i]} />
			))}
			<Bar x={71} y={52} w={33} fill="#1B1B1F" opacity={0.18} />
			<Bar x={71} y={56} w={24} fill="#1B1B1F" opacity={0.18} />
		</>
	),
	"app-screen": () => (
		<>
			<rect width="55.5" height="120" rx="8" fill="#1A1A1D" />
			<rect x="2.2" y="2.2" width="51.1" height="115.6" rx="6.2" fill="#F2EFE9" />
			<rect x="20.5" y="4.6" width="14.5" height="3.6" rx="1.8" fill="#1A1A1D" />
			<text x="6" y="19" fontFamily={FONT} fontSize="2.8" fontWeight="500" fill="#7A746A">
				Tuesday
			</text>
			<text x="6" y="25" fontFamily={FONT} fontSize="5" fontWeight="800" letterSpacing="-0.2" fill="#1F1D1A">
				Good morning
			</text>
			<circle cx="47" cy="21.5" r="3.4" fill="#D7A98A" />
			<rect x="6" y="30" width="43.5" height="25" rx="3.5" fill="#2F4A3A" />
			<circle cx="42" cy="38" r="9" fill="#46664F" />
			<text x="9.5" y="38" fontFamily={FONT} fontSize="2.8" fontWeight="600" fill="#BFD6C5">
				TODAY
			</text>
			<text x="9.5" y="45" fontFamily={FONT} fontSize="5.2" fontWeight="800" fill="#F2EFE9">
				3 sessions
			</text>
			<rect x="9.5" y="48" width="14" height="4" rx="2" fill="#F2EFE9" />
			{["#E3B58E", "#A9BBD6", "#C9B4D9"].map((c, i) => (
				<g key={c} transform={`translate(6 ${61 + i * 13})`}>
					<rect width="43.5" height="10.5" rx="2.5" fill="#FFFFFF" />
					<rect x="2" y="2" width="6.5" height="6.5" rx="1.6" fill={c} />
					<Bar x={11} y={2.6} w={18 - i * 3} h={1.8} fill="#1F1D1A" opacity={0.75} />
					<Bar x={11} y={6} w={12} h={1.6} fill="#1F1D1A" opacity={0.3} />
				</g>
			))}
			<rect x="2.2" y="103" width="51.1" height="0.4" fill="#1F1D1A" opacity="0.1" />
			{[0, 1, 2, 3].map((i) => (
				<circle key={i} cx={11 + i * 11.2} cy="109.5" r="1.8" fill="#1F1D1A" opacity={i === 0 ? 0.85 : 0.25} />
			))}
		</>
	),
};

/** Mac-style window bar with three dots and an address pill. */
function BrowserChrome({ w, tone }: { w: number; tone: "light" | "dark" }) {
	const bar = tone === "light" ? "#E4E2DD" : "#2A2A2F";
	const dot = tone === "light" ? "#B9B6AF" : "#4A4A52";
	return (
		<>
			<rect width={w} height="7.5" fill={bar} />
			{[0, 1, 2].map((i) => (
				<circle key={i} cx={4.5 + i * 3.6} cy="3.75" r="1.1" fill={dot} />
			))}
			<rect x={w / 2 - 18} y="1.9" width="36" height="3.7" rx="1.85" fill={tone === "light" ? "#F6F5F2" : "#1F1F23"} />
		</>
	);
}

/** A custom size: a neutral artboard with its dimensions. */
function customArt(w: number, h: number, width: number, height: number): ReactNode {
	return (
		<>
			<rect width={w} height={h} fill="#26262B" />
			<line x1="0" y1="0" x2={w} y2={h} stroke="#3A3A40" strokeWidth="0.5" />
			<line x1={w} y1="0" x2="0" y2={h} stroke="#3A3A40" strokeWidth="0.5" />
			<rect x={w / 2 - 20} y={h / 2 - 5} width="40" height="10" rx="2" fill="#1F1F23" />
			<text x={w / 2} y={h / 2 + 1.6} textAnchor="middle" fontFamily={FONT} fontSize="4.4" fontWeight="600" fill="#A1A1AA">
				{width} × {height}
			</text>
		</>
	);
}

/** A stable, url()-safe id prefix for gradients (several previews share a page). */
function useArtId() {
	return `vx${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
}

interface FormatPreviewProps {
	formatId: string;
	width: number;
	height: number;
	/** The aspect ratio of the box the preview sits in, to fill its width or its height. */
	wellAspect?: number;
}

/** The mock design of a format, at its true aspect ratio. */
export function FormatPreview({ formatId, width, height, wellAspect = 4 / 3 }: FormatPreviewProps) {
	const id = useArtId();
	const { w, h } = box(width, height);
	const art = Object.hasOwn(ARTS, formatId) ? ARTS[formatId] : null;
	return (
		<svg
			className="vx-art"
			viewBox={`0 0 ${w} ${h}`}
			style={fit(width / height, wellAspect)}
			aria-hidden="true"
			focusable="false"
			data-art={art ? formatId : "custom"}
		>
			<clipPath id={`${id}clip`}>
				<rect width={w} height={h} rx={formatId === "app-screen" ? 8 : 2} />
			</clipPath>
			<g clipPath={`url(#${id}clip)`}>{art ? art(id, w, h) : customArt(w, h, width, height)}</g>
		</svg>
	);
}

/** Website templates: a browser window with the template's first page. */
export function WebsitePreview({ template, wellAspect = 4 / 3 }: { template: WebsiteTemplate; wellAspect?: number }) {
	const id = useArtId();
	const [w, h] = [120, 80];
	return (
		<svg
			className="vx-art"
			viewBox={`0 0 ${w} ${h}`}
			style={fit(w / h, wellAspect)}
			aria-hidden="true"
			focusable="false"
			data-art={template}
		>
			<clipPath id={`${id}clip`}>
				<rect width={w} height={h} rx="3" />
			</clipPath>
			<g clipPath={`url(#${id}clip)`}>{template === "landing" ? landingArt(id) : blankArt()}</g>
		</svg>
	);
}

function landingArt(id: string): ReactNode {
	return (
		<>
			<defs>
				<radialGradient id={`${id}a`} cx="0.5" cy="0.3" r="0.7">
					<stop offset="0" stopColor="#E7E1F6" />
					<stop offset="0.6" stopColor="#F4ECE6" />
					<stop offset="1" stopColor="#FAFAF8" />
				</radialGradient>
			</defs>
			<rect width="120" height="80" fill="#FAFAF8" />
			<rect y="7.5" width="120" height="44" fill={`url(#${id}a)`} />
			<BrowserChrome w={120} tone="light" />
			<circle cx="8" cy="13.5" r="1.8" fill="#18181B" />
			<Bar x={11} y={12.4} w={9} h={2.2} fill="#18181B" opacity={0.8} />
			{[0, 1, 2].map((i) => (
				<Bar key={i} x={50 + i * 9} y={12.6} w={6.5} h={1.8} fill="#18181B" opacity={0.4} />
			))}
			<rect x="100" y="11" width="14" height="5" rx="2.5" fill="#18181B" />
			<rect x="47" y="21" width="26" height="4" rx="2" fill="#FFFFFF" stroke="#18181B" strokeOpacity="0.12" strokeWidth="0.4" />
			<text x="60" y="35" textAnchor="middle" fontFamily={FONT} fontSize="7.4" fontWeight="800" letterSpacing="-0.3" fill="#18181B">
				Launch faster
			</text>
			<Bar x={38} y={38.5} w={44} h={2} fill="#18181B" opacity={0.3} />
			<rect x="43" y="43" width="16" height="5.5" rx="2.75" fill="#18181B" />
			<rect x="61" y="43.2" width="16" height="5.1" rx="2.55" fill="none" stroke="#18181B" strokeOpacity="0.4" strokeWidth="0.4" />
			{[0, 1, 2].map((i) => (
				<g key={i} transform={`translate(${8 + i * 35.3} 56)`}>
					<rect width="33" height="20" rx="2" fill="#FFFFFF" stroke="#18181B" strokeOpacity="0.1" strokeWidth="0.4" />
					<rect x="3" y="3" width="5.5" height="5.5" rx="1.4" fill={["#C9C0EA", "#EBCBB7", "#BFD8CC"][i]} />
					<Bar x={3} y={11} w={18} h={1.8} fill="#18181B" opacity={0.7} />
					<Bar x={3} y={14.6} w={24} h={1.5} fill="#18181B" opacity={0.25} />
				</g>
			))}
		</>
	);
}

function blankArt(): ReactNode {
	return (
		<>
			<rect width="120" height="80" fill="#FFFFFF" />
			<BrowserChrome w={120} tone="light" />
			<text x="60" y="44" textAnchor="middle" fontFamily={MONO} fontSize="3.6" fill="#9A9AA2">
				app/page.tsx
			</text>
			<rect x="73.5" y="40.5" width="0.6" height="4.6" fill="#18181B" opacity="0.6" />
		</>
	);
}

export const WEBSITE_TEMPLATES: readonly { template: WebsiteTemplate; name: string; description: string }[] = [
	{ template: "landing", name: "Landing page", description: "Hero, features, pricing and FAQ, ready to restyle." },
	{ template: "blank", name: "Blank site", description: "An empty Next.js page for your agent to build on." },
];

/** Web app templates: a browser window with the app's shell (sidebar) and its first screen. */
export function AppPreview({ template, wellAspect = 4 / 3 }: { template: AppTemplate; wellAspect?: number }) {
	const id = useArtId();
	const [w, h] = [120, 80];
	return (
		<svg
			className="vx-art"
			viewBox={`0 0 ${w} ${h}`}
			style={fit(w / h, wellAspect)}
			aria-hidden="true"
			focusable="false"
			data-art={`app-${template}`}
		>
			<clipPath id={`${id}clip`}>
				<rect width={w} height={h} rx="3" />
			</clipPath>
			<g clipPath={`url(#${id}clip)`}>
				<rect width="120" height="80" fill="#FAFAF8" />
				<BrowserChrome w={120} tone="light" />
				<rect y="7.5" width="24" height="72.5" fill="#F1F0EC" />
				<rect x="24" y="7.5" width="0.4" height="72.5" fill="#18181B" opacity="0.1" />
				<circle cx="6" cy="13.5" r="1.8" fill="#18181B" />
				<Bar x={9} y={12.4} w={10} h={2.2} fill="#18181B" opacity={0.8} />
				{[0, 1, 2, 3].map((i) => (
					<g key={i}>
						{i === 0 && <rect x="3" y={19.5} width="18" height="5" rx="1.4" fill="#18181B" opacity="0.08" />}
						<rect x="5" y={21.2 + i * 7} width="1.8" height="1.8" rx="0.5" fill="#18181B" opacity={i === 0 ? 0.8 : 0.35} />
						<Bar x={8.5} y={21.4 + i * 7} w={[9, 11, 8, 10][i]} h={1.5} fill="#18181B" opacity={i === 0 ? 0.8 : 0.35} />
					</g>
				))}
				{template === "dashboard" ? dashboardArt(id) : crmArt()}
			</g>
		</svg>
	);
}

function dashboardArt(id: string): ReactNode {
	return (
		<>
			<Bar x={29} y={12.5} w={18} h={2.6} fill="#18181B" opacity={0.85} />
			{[0, 1, 2].map((i) => (
				<g key={i} transform={`translate(${29 + i * 29.7} 19)`}>
					<rect width="27.3" height="14" rx="1.6" fill="#FFFFFF" stroke="#18181B" strokeOpacity="0.1" strokeWidth="0.4" />
					<Bar x={2.5} y={3} w={11} h={1.4} fill="#18181B" opacity={0.35} />
					<Bar x={2.5} y={7.2} w={14} h={3} fill="#18181B" opacity={0.85} />
				</g>
			))}
			<defs>
				<linearGradient id={`${id}fill`} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0" stopColor="#18181B" stopOpacity="0.14" />
					<stop offset="1" stopColor="#18181B" stopOpacity="0" />
				</linearGradient>
			</defs>
			<rect x="29" y="36.5" width="56" height="38" rx="1.6" fill="#FFFFFF" stroke="#18181B" strokeOpacity="0.1" strokeWidth="0.4" />
			<path d="M32 66 L39 61 L46 63 L53 55 L60 57 L67 49 L74 51 L82 44 L82 71 L32 71 Z" fill={`url(#${id}fill)`} />
			<path
				d="M32 66 L39 61 L46 63 L53 55 L60 57 L67 49 L74 51 L82 44"
				fill="none"
				stroke="#18181B"
				strokeWidth="0.9"
				strokeLinejoin="round"
			/>
			<rect x="88" y="36.5" width="26.5" height="38" rx="1.6" fill="#FFFFFF" stroke="#18181B" strokeOpacity="0.1" strokeWidth="0.4" />
			{[0, 1, 2, 3, 4].map((i) => (
				<g key={i}>
					<circle cx="91.5" cy={42 + i * 6.6} r="1.4" fill="#18181B" opacity="0.2" />
					<Bar x={94.5} y={41.3 + i * 6.6} w={[15, 12, 16, 11, 14][i]} h={1.4} fill="#18181B" opacity={0.4} />
				</g>
			))}
		</>
	);
}

function crmArt(): ReactNode {
	const columns = [
		{ col: 0, cards: [0, 1, 2] },
		{ col: 1, cards: [0, 1] },
		{ col: 2, cards: [0, 1, 2] },
		{ col: 3, cards: [0] },
	];
	return (
		<>
			<Bar x={29} y={12.5} w={16} h={2.6} fill="#18181B" opacity={0.85} />
			<rect x="100" y="11.2" width="14" height="5" rx="1.5" fill="#18181B" />
			{columns.map(({ col, cards }) => (
				<g key={col} transform={`translate(${29 + col * 22.2} 20)`}>
					<rect width="20.6" height="56" rx="1.6" fill="#F1F0EC" />
					<Bar x={2} y={2.6} w={9} h={1.5} fill="#18181B" opacity={0.55} />
					{cards.map((j) => (
						<g key={j} transform={`translate(1.6 ${7 + j * 12.5})`}>
							<rect width="17.4" height="11" rx="1.2" fill="#FFFFFF" stroke="#18181B" strokeOpacity="0.1" strokeWidth="0.4" />
							<Bar x={2} y={2.4} w={11} h={1.5} fill="#18181B" opacity={0.75} />
							<Bar x={2} y={6.2} w={7} h={1.3} fill="#18181B" opacity={0.3} />
						</g>
					))}
				</g>
			))}
		</>
	);
}

export const APP_TEMPLATES: readonly { template: AppTemplate; name: string; description: string }[] = [
	{ template: "dashboard", name: "Dashboard", description: "Overview, customers, orders and settings, with local data." },
	{ template: "crm", name: "CRM", description: "A deals pipeline, contacts and deal detail, with local data." },
];
