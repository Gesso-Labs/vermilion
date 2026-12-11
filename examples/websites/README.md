# Websites made with Vermilion's agent

Each folder is a complete Next.js + Tailwind CSS site, exactly as the agent left it. To run one on its own:

```sh
cd examples/websites/mons
bun install
bun run dev
```

Or copy the folder into a workspace (`~/Vermilion/<workspace>/`) and open it in the studio to keep working on it with the agent.

| Site | How it was made |
| --- | --- |
| [`mons`](mons) | One prompt: build the page from [`BRIEF.md`](mons/BRIEF.md), a detailed recreation brief for a techwear product hero (WebGL unmask trail, magnetic parallax, pixel loader, spec cards). The agent saved both model images into the site, generated the contour texture, wrote the WebGL shader and checked the layout at 320 to 2560 px. |
| [`blendy-smoothies`](blendy-smoothies) | Two prompts: a landing page for a cold-pressed smoothie brand (giant wordmark hero, a pinned benefits section, a flavour slider), then "replace the drawn bottles with real photos". The agent found free stock photos and saved them into the site. |
| [`vermilion-landing`](vermilion-landing) | One prompt: a landing page for Vermilion itself, with the real product shown above the fold as a code-built studio mockup, short headline, proof next to claims, monochrome with one vermilion accent. |
| [`hiven`](hiven) | One prompt: build the page from [`BRIEF.md`](hiven/BRIEF.md), a recreation brief for a raw-honey brand where one jar stays on screen through four scenes (misty lake, ingredients ring, a hand with three benefits, a dark kitchen), each wheel flick playing one timed transition. The agent saved the photos and the looping water video into the site and checked it with screenshots at three widths. |
| [`gelato-lab`](gelato-lab) | Two prompts: build the page from [`BRIEF.md`](gelato-lab/BRIEF.md), a marble lazy-susan of five gelato bowls that turns every 1.9 s while the background, title and flavour name change; then "look at it with screenshots at 1440, 834 and 390, compare it with the brief and fix everything that's off". |

The clips in the main README and on the studio's Home are screen recordings of these sites in a browser (`apps/web/public/showcase`).
