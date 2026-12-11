/** Why a deploy didn't happen, for choosing what the studio offers next. */
export type DeployErrorCode =
	/** The token is missing, wrong, expired, or can't use the team. */
	| "auth"
	/** The account ran into a rate limit or a plan limit. */
	| "limit"
	/** The host wants a payment method first. */
	| "payment"
	/** The site was uploaded but its build failed; `detail` has the first error lines. */
	| "build"
	/** The user (or a shutdown) stopped it. */
	| "canceled"
	/** The project's files can't be deployed as they are (none, too many, too large, changed meanwhile). */
	| "files"
	/** The host couldn't be reached. */
	| "network"
	/** The host refused or failed for another reason; the message says which. */
	| "host";

/** A failed deploy, with a message a non-developer can act on. Never contains the token. */
export class DeployError extends Error {
	override name = "DeployError";
	constructor(
		readonly code: DeployErrorCode,
		message: string,
		/** More to show under the message: the first lines of a build error. */
		readonly detail: string | null = null,
	) {
		super(message);
	}
}
