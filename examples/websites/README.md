# Websites made with Vermilion's agent

Each folder is a complete Next.js + Tailwind CSS site, exactly as the agent left it. To run one on its own:

```sh
cd examples/websites/mons
bun install
bun run dev
```

Or copy the folder into a workspace (`~/Vermilion/<workspace>/`) and open it in the studio to keep working on it with the agent.

| Site | How it was made | Model |
| --- | --- | --- |
| [`mons`](mons) | One prompt: build the page from [`BRIEF.md`](mons/BRIEF.md), a detailed recreation brief for a techwear product hero (WebGL unmask trail, magnetic parallax, pixel loader, spec cards). The agent saved both model images into the site, generated the contour texture, wrote the WebGL shader and checked the layout at 320 to 2560 px. | Claude Opus 5.5, thinking high: 54 tool calls, 15 min, $3.85 |
| [`blendy-smoothies`](blendy-smoothies) | Two prompts: a landing page for a cold-pressed smoothie brand in the style of award-winning sites (giant wordmark hero, a GSAP-pinned benefits section, a flavour slider), then "replace the drawn bottles with real photos". Image generation wasn't set up, so the agent used free stock photos from Pexels. | Claude Sonnet 5.5, thinking medium: 85 tool calls, $0.69 |
| [`vermilion-landing`](vermilion-landing) | One prompt: a landing page for Vermilion itself, with the real product shown above the fold as a code-built studio mockup, short headline, proof next to claims, monochrome with one vermilion accent. | Claude Sonnet 5.5, thinking medium: 39 tool calls, 2 min |

The clips in the main README and on the studio's Home are screen recordings of these sites in a browser (`apps/web/public/showcase`).
