/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { BrandKit } from "../src/api";
import { brandContext, createBrandStore, MAX_LOGO_DATA_URL, parseBrandKit } from "../src/brand";

const kit: BrandKit = {
	name: "Acme",
	colors: ["#FF5230", "#111"],
	headingFont: "Anton",
	bodyFont: "Inter",
	logo: { dataUrl: "data:image/png;base64,iVBORw0KGgo=", name: "acme.png" },
};

function errorOf(value: unknown) {
	const result = parseBrandKit(value);
	if (result.ok) throw new Error("expected the kit to be rejected");
	return result.error;
}

describe("parseBrandKit", () => {
	test("accepts and normalizes a valid kit", () => {
		const result = parseBrandKit({ ...kit, name: "  Acme  " });
		expect(result).toEqual({ ok: true, kit: { ...kit, colors: ["#ff5230", "#111"] } });
	});

	test("accepts a kit without fonts or logo", () => {
		expect(parseBrandKit({ name: "", colors: [], headingFont: null, bodyFont: null, logo: null })).toEqual({
			ok: true,
			kit: { name: "", colors: [], headingFont: null, bodyFont: null, logo: null },
		});
	});

	test("rejects malformed kits with a readable reason", () => {
		expect(errorOf(null)).toContain("object");
		expect(errorOf([])).toContain("object");
		expect(errorOf({ ...kit, name: 4 })).toContain("name");
		expect(errorOf({ ...kit, name: "x".repeat(500) })).toContain("longer");
		expect(errorOf({ ...kit, colors: "#fff" })).toContain("list");
		expect(errorOf({ ...kit, colors: ["#fff", "red"] })).toContain('"red" is not a hex color');
		expect(errorOf({ ...kit, colors: Array(7).fill("#ffffff") })).toContain("at most 6");
		expect(errorOf({ ...kit, headingFont: 12 })).toContain("heading font");
		expect(errorOf({ ...kit, logo: { dataUrl: "https://example.com/logo.png", name: "logo.png" } })).toContain("PNG");
		expect(errorOf({ ...kit, logo: { dataUrl: "data:text/html;base64,PGgxPg==", name: "x.html" } })).toContain("PNG");
		expect(errorOf({ ...kit, logo: { name: "logo.png" } })).toContain("data URL");
		const huge = `data:image/png;base64,${"A".repeat(MAX_LOGO_DATA_URL)}`;
		expect(errorOf({ ...kit, logo: { dataUrl: huge, name: "big.png" } })).toContain("too large");
	});
});

describe("brandContext", () => {
	test("is empty without a kit", () => {
		expect(brandContext(null)).toBe("");
	});

	test("lists name, colors, fonts and the logo", () => {
		const text = brandContext({ ...kit, colors: ["#ff5230", "#111"] });
		expect(text).toContain('"Acme"');
		expect(text).toContain("#ff5230, #111");
		expect(text).toContain("heading font Anton");
		expect(text).toContain("body font Inter");
		expect(text).toContain('logo "acme.png"');
	});
});

describe("brand store", () => {
	test("notifies only on change and freezes the kit", () => {
		const store = createBrandStore();
		let calls = 0;
		store.subscribe(() => calls++);
		store.replace({ ...kit });
		const first = store.getSnapshot();
		expect(Object.isFrozen(first)).toBe(true);
		store.replace({ ...kit });
		expect(store.getSnapshot()).toBe(first);
		store.replace(null);
		expect(store.getSnapshot()).toBeNull();
		expect(calls).toBe(2);
	});
});
