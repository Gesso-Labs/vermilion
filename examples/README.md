# Examples

Editable project files you can open in the studio and learn from.

## What's here

| Folder     | Contents                                                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `designs/` | The showcase designs from the [README](../README.md#made-with-the-agent): ads the design agent made from a single prompt, saved as `*.studio.json` files |

Their rendered images live in [`docs/screenshots`](../docs/screenshots) and are regenerated with [`scripts/screenshots.ts`](../scripts/screenshots.ts). The unit tests in `packages/document` migrate every file here, and the browser tests in `tests/e2e` open each one in the studio.

## Opening an example

1. Start the studio (`bun run dev`) and open it in your browser.
2. Choose **File › Open project…** (Ctrl+O) and pick a `.studio.json` file from this folder.

Opening replaces the current design, so save your work first (**File › Save project**).

## Contributing an example

Examples should show something the studio does well, and be safe to publish.

1. Build the design in the studio (by hand or with the agent) and save it with **File › Save project**.
2. Name it `NN-short-name.studio.json` (the next free number) and put it in `designs/`.
3. Use images you have the rights to share. Product photos and brand names belong to their owners: say so in the pull request.
4. Add a rendered image: `bun scripts/screenshots.ts --url <studio url> NN-short-name` writes `docs/screenshots/NN-short-name.png`.
5. If it belongs in the README showcase, add it there with the prompt, the model and the run's cost.
6. Run `bun test` and `bun run test:e2e`: both open every example.
