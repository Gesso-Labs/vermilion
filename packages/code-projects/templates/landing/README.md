# {{name}}

A [Next.js](https://nextjs.org) site (App Router, TypeScript, Tailwind CSS v4), created with Vermilion from the Landing page template.

## Structure

- `app/page.tsx`: the home page, assembled from the sections in `components/`
- `app/pricing/page.tsx`: the pricing page
- `app/layout.tsx`, `app/globals.css`: the shared layout and global styles
- `lib/site.ts`: the site name, tagline, description and contact email used across pages

## Run it yourself

```bash
bun install
bun run dev
```

Then open http://localhost:3000. `bun run build` makes a production build.
