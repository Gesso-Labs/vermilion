/**
 * Finds the real images on a web page (typically a product page), so the agent can place an actual product
 * photo instead of guessing image URLs. Sources, best first: JSON-LD Product images, Open Graph / Twitter
 * card images, preload hints, then large <img>/<source> candidates. The top candidates can be returned as
 * small preview thumbnails so the agent can pick the right shot by looking at it.
 */
import sharp from "sharp";

export const BROWSER_HEADERS = {
	"user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
	accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
	"accept-language": "en-US,en;q=0.9",
};

export interface PageImage {
	url: string;
	source: "product-data" | "og" | "preload" | "img";
	alt?: string;
	width?: number;
}

const decode = (s: string) =>
	s
		.replace(/&amp;/g, "&")
		.replace(/&quot;/g, '"')
		.replace(/&#39;/g, "'")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/\\u002F/g, "/");

const attr = (tag: string, name: string) => {
	const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
	return m ? decode(m[2] ?? m[3] ?? m[4] ?? "") : undefined;
};

/** Picks the widest candidate from a srcset. */
function bestFromSrcset(srcset: string): { url: string; width?: number } | undefined {
	let best: { url: string; width?: number } | undefined;
	for (const part of srcset.split(",")) {
		const [url, descriptor] = part.trim().split(/\s+/);
		if (!url) continue;
		const width = descriptor?.endsWith("w") ? Number.parseInt(descriptor, 10) : undefined;
		if (!best || (width ?? 0) > (best.width ?? 0)) best = { url, width };
	}
	return best;
}

function jsonLdImages(html: string): string[] {
	const out: string[] = [];
	const visit = (node: unknown) => {
		if (!node || typeof node !== "object") return;
		if (Array.isArray(node)) return node.forEach(visit);
		const obj = node as Record<string, unknown>;
		const type = obj["@type"];
		const isProduct = type === "Product" || (Array.isArray(type) && type.includes("Product"));
		if (isProduct) {
			const img = obj.image;
			for (const i of Array.isArray(img) ? img : [img]) {
				if (typeof i === "string") out.push(i);
				else if (i && typeof i === "object" && typeof (i as Record<string, unknown>).url === "string")
					out.push((i as Record<string, string>).url);
			}
		}
		for (const v of Object.values(obj)) if (v && typeof v === "object") visit(v);
	};
	for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
		try {
			visit(JSON.parse(m[1]));
		} catch {
			// malformed JSON-LD is common; skip it
		}
	}
	return out;
}

const LOOKS_DECORATIVE = /(logo|icon|sprite|favicon|avatar|badge|flag|payment|placeholder|spinner|loader|pixel|tracking|\.svg(\?|$)|1x1)/i;

/**
 * Loads a page's HTML. Many retail sites block non-browser clients (HTTP 403/429/503), so blocked pages
 * are retried through the r.jina.ai reader, which renders the page and returns its HTML.
 */
async function loadPage(pageUrl: string, signal?: AbortSignal): Promise<{ html: string; base: string } | { image: string }> {
	const limit = (ms: number) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));
	const res = await fetch(pageUrl, { signal: limit(20_000), redirect: "follow", headers: BROWSER_HEADERS });
	if ((res.headers.get("content-type") ?? "").startsWith("image/")) return { image: res.url };
	if (res.ok) return { html: await res.text(), base: res.url };
	if (![401, 403, 429, 503].includes(res.status)) throw new Error(`Opening the page failed with HTTP ${res.status}.`);
	const viaReader = await fetch(`https://r.jina.ai/${pageUrl}`, { signal: limit(45_000), headers: { "x-return-format": "html" } }).catch(
		() => null,
	);
	const html = viaReader?.ok ? await viaReader.text() : "";
	if (html.length < 20_000) {
		throw new Error(
			`The site blocks automated access (HTTP ${res.status}). Try the same product on a retailer page instead (e.g. GOAT, StockX, END., Foot Locker, Zalando).`,
		);
	}
	return { html, base: pageUrl };
}

export async function findPageImages(pageUrl: string, signal?: AbortSignal): Promise<{ title?: string; images: PageImage[] }> {
	const page = await loadPage(pageUrl, signal);
	if ("image" in page) return { images: [{ url: page.image, source: "img" }] };
	return extractPageImages(page.html, page.base);
}

/** Lists a page's product images from its HTML (best candidates first). `base` resolves relative URLs. */
export function extractPageImages(html: string, base: string): { title?: string; images: PageImage[] } {
	const abs = (u: string) => {
		try {
			return new URL(decode(u.trim()), base).href;
		} catch {
			return undefined;
		}
	};

	const found = new Map<string, PageImage>();
	const add = (raw: string | undefined, source: PageImage["source"], extra: Partial<PageImage> = {}) => {
		const url = raw && abs(raw);
		if (!url || !/^https?:/.test(url) || found.has(url)) return;
		if (source === "img" && LOOKS_DECORATIVE.test(url)) return;
		found.set(url, { url, source, ...extra });
	};

	for (const u of jsonLdImages(html)) add(u, "product-data");
	for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
		const key = (attr(tag, "property") ?? attr(tag, "name") ?? "").toLowerCase();
		if (/^(og:image(:secure_url|:url)?|twitter:image(:src)?)$/.test(key)) add(attr(tag, "content"), "og");
	}
	for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
		if (/rel=["']?preload/i.test(tag) && /as=["']?image/i.test(tag)) {
			const set = attr(tag, "imagesrcset");
			add(set ? bestFromSrcset(set)?.url : attr(tag, "href"), "preload");
		}
	}
	for (const tag of html.match(/<(img|source)\b[^>]*>/gi) ?? []) {
		const set = attr(tag, "srcset") ?? attr(tag, "data-srcset");
		const fromSet = set ? bestFromSrcset(set) : undefined;
		const src = fromSet?.url ?? attr(tag, "data-src") ?? attr(tag, "data-zoom-image") ?? attr(tag, "src");
		const width = fromSet?.width ?? (Number.parseInt(attr(tag, "width") ?? "", 10) || undefined);
		if (width !== undefined && width < 300) continue;
		add(src, "img", { alt: attr(tag, "alt")?.slice(0, 100), width });
	}

	const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim();
	return { title: title ? decode(title).slice(0, 150) : undefined, images: [...found.values()].slice(0, 25) };
}

export interface ImagePreview {
	url: string;
	width: number;
	height: number;
	/** Share of near-white pixels along the border: high means a studio shot on white. */
	whiteBorder: number;
	data: string;
}

/** Downloads an image and returns a ≤320px JPEG preview plus its real size. */
export async function previewImage(url: string, signal?: AbortSignal): Promise<ImagePreview> {
	const res = await fetch(url, {
		signal,
		redirect: "follow",
		headers: { ...BROWSER_HEADERS, accept: "image/avif,image/webp,image/*,*/*;q=0.8" },
	});
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	const input = Buffer.from(await res.arrayBuffer());
	const meta = await sharp(input, { failOn: "none" }).metadata();
	const { data, info } = await sharp(input, { failOn: "none" })
		.resize(64, 64, { fit: "fill" })
		.flatten({ background: "#ffffff" })
		.raw()
		.toBuffer({ resolveWithObject: true });
	let white = 0;
	let edge = 0;
	for (let y = 0; y < info.height; y++) {
		for (let x = 0; x < info.width; x++) {
			if (x > 1 && y > 1 && x < info.width - 2 && y < info.height - 2) continue;
			const i = (y * info.width + x) * info.channels;
			edge++;
			if (data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) white++;
		}
	}
	const thumb = await sharp(input, { failOn: "none" })
		.resize(320, 320, { fit: "inside" })
		.flatten({ background: "#ffffff" })
		.jpeg({ quality: 70 })
		.toBuffer();
	return { url: res.url, width: meta.width ?? 0, height: meta.height ?? 0, whiteBorder: white / edge, data: thumb.toString("base64") };
}
