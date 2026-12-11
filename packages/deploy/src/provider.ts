/** What every host Vermilion publishes to implements. Vercel is the first (./vercel.ts). */
import type { DeployFiles } from "./files.ts";

export type DeployProgress =
	/** Asking the host which files it's missing. */
	| { phase: "preparing" }
	/** Sending the files the host doesn't have yet: `done` of `total`. */
	| { phase: "uploading"; done: number; total: number }
	/** The deployment exists and builds; `projectId` is the host's id of the site, for the next deploy. */
	| { phase: "building"; deploymentId: string; projectId: string | null; inspectUrl: string | null }
	/** New lines of build output. */
	| { phase: "log"; lines: string[] };

export interface DeployOptions {
	/** The site's stable name on the host (lowercase letters, digits and dashes). */
	name: string;
	/** The host's project id from an earlier deploy: the deploy updates that site. */
	projectId?: string | undefined;
	/** The files to upload (`collectFiles`), when the caller already has them. */
	files?: DeployFiles | undefined;
	onProgress?(event: DeployProgress): void;
	/** Aborting cancels the deploy, on the host too once the deployment exists. */
	signal?: AbortSignal | undefined;
}

export interface DeployResult {
	/** Where the site is live, e.g. "https://launch-3fa9c1.vercel.app". */
	url: string;
	/** The deployment's page on the host (build log, settings). */
	inspectUrl: string | null;
	deploymentId: string;
	projectId: string | null;
	/** `DeployFiles.fingerprint` of what went up. */
	fingerprint: string;
}

export interface DeployAccount {
	/** Who the credentials belong to, for "Connected as …". */
	name: string;
	/** The team deploys go to, when one was asked for. */
	team: string | null;
}

export interface DeployProvider {
	readonly id: string;
	/** Checks the credentials with the host; rejects with a `DeployError` ("auth") when they don't work. */
	account(signal?: AbortSignal): Promise<DeployAccount>;
	/** Uploads `dir` and waits for the build; rejects with a `DeployError`. */
	deploy(dir: string, options: DeployOptions): Promise<DeployResult>;
}
