# {{name}}

A [Next.js](https://nextjs.org) web app (App Router, TypeScript, Tailwind CSS v4), created with Vermilion from the Dashboard template. It runs with no backend: data comes from local JSON files and what you change is saved in the browser.

## Screens

- `/`: overview with headline numbers, a revenue chart (SVG) and recent activity
- `/customers`: searchable, sortable customer table with pagination
- `/customers/[id]`: one customer, with tabs for the account, orders and activity
- `/orders`: every order, filtered by status
- `/settings`: profile, list preferences and notifications, saved to localStorage

## Structure

- `app/layout.tsx`: the app shell (sidebar navigation and top bar from `components/app-shell.tsx`)
- `app/loading.tsx`, `app/error.tsx`, `app/not-found.tsx`: loading, error and not-found states
- `components/`: the screens' building blocks; client components start with `"use client"`
- `lib/data/*.json`: the seed data; `lib/data.ts` checks it and exposes typed accessors
- `lib/store.ts`: a small typed store persisted to localStorage (the settings)
- `lib/format.ts`: number and date formatting

## Run it yourself

```bash
bun install
bun run dev
```

Then open http://localhost:3000. `bun run build` makes a production build.
