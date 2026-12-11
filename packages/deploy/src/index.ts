/**
 * Publishing code projects (websites and web apps) to a host. A provider uploads a project folder and waits for the
 * host to build it; Vercel is the first. See ./vercel.ts for the API calls and ./files.ts for what is uploaded.
 */
export { DeployError, type DeployErrorCode } from "./errors.ts";
export {
	collectFiles,
	type DeployFile,
	type DeployFiles,
	FREE_PLAN_BYTES,
	filesProblem,
	formatBytes,
	type HashCache,
	MAX_DEPLOY_BYTES,
	MAX_DEPLOY_FILES,
} from "./files.ts";
export { type IgnoreFile, type IgnoreRule, isIgnored, parseGitignore } from "./gitignore.ts";
export type { DeployAccount, DeployOptions, DeployProgress, DeployProvider, DeployResult } from "./provider.ts";
export { DeployRecord, deployName, readDeployRecord, writeDeployRecord } from "./record.ts";
export { createVercelProvider, type Fetch, firstBuildError, VERCEL_API_URL, VERCEL_TOKENS_URL, type VercelOptions } from "./vercel.ts";
