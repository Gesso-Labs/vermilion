# {{name}}

A [Next.js](https://nextjs.org) web app (App Router, TypeScript, Tailwind CSS v4), created with Vermilion from the CRM template. It runs with no backend: data comes from local JSON files and what you change is saved in the browser.

## Screens

- `/`: the pipeline, a board of deals by stage; drag cards between columns (or focus a card's handle and press ← / →)
- `/deals/[id]`: one deal, with its stage, contact, activity timeline and notes you can add
- `/contacts`: everyone you sell to, with search and filters by role and owner
- `/contacts/[id]`: one contact, with their deals and recent activity
- `/settings`: your profile and board preferences, plus a reset for the pipeline

## Structure

- `app/layout.tsx`: the app shell (sidebar navigation and top bar from `components/app-shell.tsx`)
- `app/loading.tsx`, `app/error.tsx`, `app/not-found.tsx`: loading, error and not-found states
- `components/`: the screens' building blocks; client components start with `"use client"`
- `lib/data/*.json`: the seed data (contacts, deals, activities, team); `lib/data.ts` checks it and exposes typed accessors
- `lib/store.ts`: small typed stores persisted to localStorage: deal stages and notes (on top of the seed data) and settings
- `lib/format.ts`: number and date formatting

## Run it yourself

```bash
bun install
bun run dev
```

Then open http://localhost:3000. `bun run build` makes a production build.
