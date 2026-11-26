/** Checks an Anthropic API key with one Models API call, once per key for the life of the process. */
import Anthropic, { AuthenticationError, PermissionDeniedError } from "@anthropic-ai/sdk";
import { errorText } from "@design-studio/agent-core";

export type KeyCheck = { result: "valid" } | { result: "rejected" } | { result: "unverified"; reason: string };

const CHECK_TIMEOUT_MS = 6000;

/** Definitive answers (valid, rejected) are kept; an unverified key is checked again next time. */
const checks = new Map<string, Promise<KeyCheck>>();

async function runCheck(apiKey: string): Promise<KeyCheck> {
	try {
		// The key is passed explicitly and the bearer token disabled, so no other credential from the environment is used.
		const client = new Anthropic({ apiKey, authToken: null, timeout: CHECK_TIMEOUT_MS, maxRetries: 0 });
		await client.models.list({ limit: 1 });
		return { result: "valid" };
	} catch (err) {
		if (err instanceof AuthenticationError || err instanceof PermissionDeniedError) return { result: "rejected" };
		return { result: "unverified", reason: errorText(err) };
	}
}

export function checkApiKey(apiKey: string): Promise<KeyCheck> {
	const cached = checks.get(apiKey);
	if (cached) return cached;
	const check = runCheck(apiKey).then((outcome) => {
		if (outcome.result === "unverified") checks.delete(apiKey);
		return outcome;
	});
	checks.set(apiKey, check);
	return check;
}
