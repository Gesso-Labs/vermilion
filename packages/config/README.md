# @design-studio/config

Shared TypeScript presets. Extend one in a package's `tsconfig.json` and add `"@design-studio/config": "workspace:*"` to its `devDependencies`.

| Preset                                     | For                                                    |
| ------------------------------------------ | ------------------------------------------------------ |
| `@design-studio/config/tsconfig/base.json` | Strict defaults every preset builds on                 |
| `@design-studio/config/tsconfig/bun.json`  | Code that runs on Bun (servers, agent adapters, tests) |
| `@design-studio/config/tsconfig/dom.json`  | Code that runs in the browser                          |
