import { describe, expect, test } from "bun:test";
import { extractPageImages } from "../src/server/page-images.ts";

const BASE = "https://shop.example.com/products/samba";

describe("extractPageImages", () => {
	test("ranks product data first, then share images, then large page images", () => {
		const html = `
			<title>Samba OG &amp; friends</title>
			<script type="application/ld+json">{"@type":"Product","name":"Samba","image":["https://cdn.example.com/samba-side.jpg"]}</script>
			<meta property="og:image" content="/img/samba-og.jpg">
			<img src="/img/samba-gallery.jpg" width="1200" alt="Side view">`;
		const { title, images } = extractPageImages(html, BASE);
		expect(title).toBe("Samba OG & friends");
		expect(images.map((i) => [i.source, i.url])).toEqual([
			["product-data", "https://cdn.example.com/samba-side.jpg"],
			["og", "https://shop.example.com/img/samba-og.jpg"],
			["img", "https://shop.example.com/img/samba-gallery.jpg"],
		]);
		expect(images[2].alt).toBe("Side view");
	});

	test("finds Product images nested in a JSON-LD @graph", () => {
		const html = `<script type="application/ld+json">{"@graph":[{"@type":"WebPage"},{"@type":["Product"],"image":{"url":"https://cdn.example.com/a.png"}}]}</script>`;
		expect(extractPageImages(html, BASE).images[0].url).toBe("https://cdn.example.com/a.png");
	});

	test("takes the widest srcset candidate and skips small or decorative images", () => {
		const html = `
			<img srcset="/s.jpg 400w, /l.jpg 1600w, /m.jpg 800w">
			<img src="/thumb.jpg" width="120">
			<img src="/assets/logo-main.png" width="800">
			<img src="/sprite.svg">`;
		const { images } = extractPageImages(html, BASE);
		expect(images).toHaveLength(1);
		expect(images[0]).toMatchObject({ url: "https://shop.example.com/l.jpg", width: 1600 });
	});

	test("deduplicates repeated URLs and tolerates broken JSON-LD", () => {
		const html = `
			<script type="application/ld+json">{ not json</script>
			<meta name="twitter:image" content="https://cdn.example.com/x.jpg">
			<meta property="og:image" content="https://cdn.example.com/x.jpg">`;
		expect(extractPageImages(html, BASE).images).toHaveLength(1);
	});
});
