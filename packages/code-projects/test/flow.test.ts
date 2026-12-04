import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ScreenFlow } from "@design-studio/workspace";
import { createCodeProjects } from "../src/index.ts";

const code = createCodeProjects();
const pairs = (flow: ScreenFlow) => flow.links.map((l) => `${l.from} -> ${l.to}`);
const link = (flow: ScreenFlow, from: string, to: string) => flow.links.find((l) => l.from === from && l.to === to);

describe("screen flow", () => {
	let dir: string;
	const put = async (file: string, content: string) => {
		await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
		await writeFile(path.join(dir, file), content);
	};

	beforeEach(async () => {
		dir = await mkdtemp(path.join(tmpdir(), "vermilion-flow-"));
	});
	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	test("links from pages, imported components and the layouts above them; dynamic targets map to their route", async () => {
		await put("tsconfig.json", '{\n  // aliases\n  "compilerOptions": { "paths": { "~/*": ["./src/*"], }, },\n}\n');
		await put(
			"app/layout.tsx",
			'import { Nav } from "~/nav";\nexport default function RootLayout({ children }) {\n  return <html><body><Nav />{children}</body></html>;\n}\n',
		);
		await put(
			"src/nav.tsx",
			[
				'import Link from "next/link";',
				'import { items } from "./items";',
				"export function Nav() {",
				'  // <Link href="/secret">Old</Link>',
				'  return <nav><Link href="/" aria-label="Home page"><Logo /></Link>{items.map((i) => <Link key={i.href} href={i.href}>{i.label}</Link>)}</nav>;',
				"}",
			].join("\n"),
		);
		await put("src/items.ts", 'export const items = [\n  { href: "/about", label: "About" },\n];\n');
		await put(
			"app/page.tsx",
			[
				'import Link from "next/link";',
				'export const metadata = { title: "Home" };',
				"export default function Page() {",
				"  return (",
				"    <main>",
				'      <a href="/blog/hello-world#top">Read <b>the</b> post</a>',
				// biome-ignore lint/suspicious/noTemplateCurlyInString: source text of a page with a template-literal link
				"      {posts.map((post) => <Link href={`/blog/${post.slug}`}>{post.title}</Link>)}",
				'      <Link href="/missing">Broken</Link>',
				'      <Link href="/logo.svg">Logo</Link>',
				// biome-ignore lint/suspicious/noTemplateCurlyInString: source text of a page with a template-literal link
				"      <Link href={`/users/${id}`}>User</Link>",
				'      <a href="https://example.com/x">Out</a>',
				'      <a href="mailto:a@b.c">Mail</a>',
				"    </main>",
				"  );",
				"}",
			].join("\n"),
		);
		await put(
			"app/about/page.tsx",
			'"use client";\nexport default function About() {\n  const router = useRouter();\n  return <><h1>About {" "}us</h1><button onClick={() => router.push(saved ? "/dashboard/settings?tab=1" : "/")}>Go</button></>;\n}\n',
		);
		await put(
			"app/blog/[slug]/page.tsx",
			'import { redirect } from "next/navigation";\nexport async function generateMetadata() { return { title: "x" }; }\nexport default function Post({ post }) {\n  if (!post) redirect("/");\n  return <h1>{post.title}</h1>;\n}\n',
		);
		await put(
			"app/dashboard/layout.tsx",
			'import { Side } from "./side";\nexport default function L({ children }) { return <><Side />{children}</>; }\n',
		);
		await put("app/dashboard/side.tsx", 'export function Side() { return <a href="/dashboard/settings">Settings</a>; }\n');
		await put("app/dashboard/page.tsx", "export default function D() { return <h1>Dashboard</h1>; }\n");
		await put("app/dashboard/settings/page.tsx", "export default function S() { return <p>Settings</p>; }\n");

		const flow = await code.listFlow(dir);
		expect(flow.screens).toEqual([
			{ route: "/", file: "app/page.tsx", title: "Home" },
			{ route: "/about", file: "app/about/page.tsx", title: "About us" },
			{ route: "/blog/[slug]", file: "app/blog/[slug]/page.tsx", title: null },
			{ route: "/dashboard", file: "app/dashboard/page.tsx", title: "Dashboard" },
			{ route: "/dashboard/settings", file: "app/dashboard/settings/page.tsx", title: null },
		]);
		expect(pairs(flow)).toEqual([
			"/ -> /about",
			"/ -> /blog/[slug]",
			"/ -> /missing",
			"/about -> /",
			"/about -> /dashboard/settings",
			"/blog/[slug] -> /",
			"/blog/[slug] -> /about",
			"/dashboard -> /",
			"/dashboard -> /about",
			"/dashboard -> /dashboard/settings",
			"/dashboard/settings -> /",
			"/dashboard/settings -> /about",
		]);
		// Labels: static text (tags dropped), nav-array labels, aria-label; a labeled link wins over an unlabeled duplicate.
		expect(link(flow, "/", "/blog/[slug]")).toEqual({ from: "/", to: "/blog/[slug]", label: "Read the post", at: "app/page.tsx:6" });
		expect(link(flow, "/", "/about")).toEqual({ from: "/", to: "/about", label: "About", at: "src/items.ts:2" });
		expect(link(flow, "/blog/[slug]", "/")?.label).toBe("Home page");
		expect(link(flow, "/about", "/dashboard/settings")).toEqual({
			from: "/about",
			to: "/dashboard/settings",
			label: null,
			at: "app/about/page.tsx:4",
		});
		expect(link(flow, "/dashboard", "/dashboard/settings")?.at).toBe("app/dashboard/side.tsx:1");
	});

	test("a project without pages has an empty flow", async () => {
		await put("components/a.tsx", 'export const A = () => <a href="/x">x</a>;\n');
		expect(await code.listFlow(dir)).toEqual({ screens: [], links: [] });
	});

	for (const template of ["dashboard", "crm"] as const) {
		test(`${template} template: every screen, every screen reachable from the first`, async () => {
			await code.scaffold(dir, template, "Flow check");
			const flow = await code.listFlow(dir);
			const screens = flow.screens.map((s) => s.route);
			const reached = new Set(["/"]);
			for (let grew = true; grew; ) {
				grew = false;
				for (const l of flow.links) {
					if (reached.has(l.from) && !reached.has(l.to)) {
						reached.add(l.to);
						grew = true;
					}
				}
			}
			expect([...reached].sort()).toEqual([...screens].sort());
			// Every link leads to a screen of the app.
			for (const l of flow.links) expect(screens).toContain(l.to);
		});
	}

	test("dashboard template flow", async () => {
		await code.scaffold(dir, "dashboard", "Acme");
		const flow = await code.listFlow(dir);
		expect(flow.screens).toEqual([
			{ route: "/", file: "app/page.tsx", title: "Overview" },
			{ route: "/customers", file: "app/customers/page.tsx", title: "Customers" },
			{ route: "/customers/[id]", file: "app/customers/[id]/page.tsx", title: null },
			{ route: "/orders", file: "app/orders/page.tsx", title: "Orders" },
			{ route: "/settings", file: "app/settings/page.tsx", title: "Settings" },
		]);
		expect(pairs(flow)).toEqual([
			"/ -> /customers",
			"/ -> /customers/[id]",
			"/ -> /orders",
			"/ -> /settings",
			"/customers -> /",
			"/customers -> /customers/[id]",
			"/customers -> /orders",
			"/customers -> /settings",
			"/customers/[id] -> /",
			"/customers/[id] -> /customers",
			"/customers/[id] -> /orders",
			"/customers/[id] -> /settings",
			"/orders -> /",
			"/orders -> /customers",
			"/orders -> /customers/[id]",
			"/orders -> /settings",
			"/settings -> /",
			"/settings -> /customers",
			"/settings -> /orders",
		]);
		// The sidebar (rendered by the layout) links every screen; the detail page links back to its list.
		expect(link(flow, "/settings", "/")).toMatchObject({ label: "Overview", at: expect.stringMatching(/^components\/sidebar\.tsx:\d+$/) });
		expect(link(flow, "/customers/[id]", "/customers")).toMatchObject({
			label: "Customers",
			at: expect.stringMatching(/^app\/customers\/\[id\]\/page\.tsx:\d+$/),
		});
		expect(link(flow, "/customers", "/customers/[id]")?.at).toMatch(/^components\/customers-table\.tsx:\d+$/);
	});

	test("crm template flow", async () => {
		await code.scaffold(dir, "crm", "Acme");
		const flow = await code.listFlow(dir);
		expect(flow.screens).toEqual([
			{ route: "/", file: "app/page.tsx", title: "Pipeline" },
			{ route: "/contacts", file: "app/contacts/page.tsx", title: "Contacts" },
			{ route: "/contacts/[id]", file: "app/contacts/[id]/page.tsx", title: null },
			{ route: "/deals/[id]", file: "app/deals/[id]/page.tsx", title: null },
			{ route: "/settings", file: "app/settings/page.tsx", title: "Settings" },
		]);
		expect(pairs(flow)).toEqual([
			"/ -> /contacts",
			"/ -> /deals/[id]",
			"/ -> /settings",
			"/contacts -> /",
			"/contacts -> /contacts/[id]",
			"/contacts -> /settings",
			"/contacts/[id] -> /",
			"/contacts/[id] -> /contacts",
			"/contacts/[id] -> /deals/[id]",
			"/contacts/[id] -> /settings",
			"/deals/[id] -> /",
			"/deals/[id] -> /contacts",
			"/deals/[id] -> /contacts/[id]",
			"/deals/[id] -> /settings",
			"/settings -> /",
			"/settings -> /contacts",
		]);
		expect(link(flow, "/", "/deals/[id]")?.at).toMatch(/^components\/pipeline-board\.tsx:\d+$/);
		expect(link(flow, "/deals/[id]", "/")).toMatchObject({
			label: "Pipeline",
			at: expect.stringMatching(/^app\/deals\/\[id\]\/page\.tsx:\d+$/),
		});
		expect(link(flow, "/", "/contacts")).toMatchObject({ label: "View contacts", at: expect.stringMatching(/^app\/page\.tsx:\d+$/) });
	});
});
