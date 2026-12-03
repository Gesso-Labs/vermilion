/** Server side of the workspace package: the folder store behind the `/api` routes (Bun / Node only). */
export { WorkspaceError } from "./files.ts";
export { createWorkspaceStore, type WorkspaceStore, type WorkspaceStoreOptions } from "./store.ts";
