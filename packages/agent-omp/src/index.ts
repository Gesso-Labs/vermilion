/**
 * The omp (oh-my-pi) agent adapter: runs the design agent on your installed omp, with your models,
 * credentials, retries, compaction, todo planning, web search and image generation.
 */
import { type AgentProvider, errorText } from "@design-studio/agent-core";
import { loadOmp, type OmpModelRegistry, type OmpSdk } from "./sdk.ts";
import { createOmpSession } from "./session.ts";

interface OmpConnection {
	sdk: OmpSdk;
	source: string;
	authStorage: unknown;
	modelRegistry: OmpModelRegistry;
}

let connecting: Promise<OmpConnection> | undefined;

/** Loads the SDK and the user's credentials and models once; a failure is retried on the next call. */
function connect(): Promise<OmpConnection> {
	connecting ??= (async () => {
		const { sdk, source } = await loadOmp();
		const authStorage = await sdk.discoverAuthStorage();
		const modelRegistry = new sdk.ModelRegistry(authStorage);
		await modelRegistry.refresh();
		return { sdk, source, authStorage, modelRegistry };
	})().catch((err: unknown) => {
		connecting = undefined;
		throw err;
	});
	return connecting;
}

const NO_MODELS = "No authenticated models found. Run `omp` and log in to a provider (/login) first.";

export const ompProvider: AgentProvider = {
	id: "omp",
	name: "omp",
	description: "Runs on your omp setup: any provider you're logged in to, including local models.",
	async detect() {
		try {
			const { sdk, source, modelRegistry } = await connect();
			if (!modelRegistry.getAvailable().length) return { available: false, detail: NO_MODELS };
			return { available: true, detail: `${sdk.VERSION ?? "unknown version"} from ${source}` };
		} catch (err) {
			return { available: false, detail: errorText(err) };
		}
	},
	async createSession(options) {
		const { sdk, authStorage, modelRegistry } = await connect();
		if (!modelRegistry.getAvailable().length) throw new Error(NO_MODELS);
		return createOmpSession(sdk, authStorage, modelRegistry, options);
	},
};
