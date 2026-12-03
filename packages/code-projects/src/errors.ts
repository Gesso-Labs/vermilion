/** Failures the HTTP layer turns into `ApiError` responses (the code is the `ApiError` code). */
export class CodeProjectError extends Error {
	override name = "CodeProjectError";
	constructor(
		readonly code: "invalid" | "not_found" | "conflict" | "too_large",
		message: string,
	) {
		super(message);
	}
}

/** A path that is malformed or would leave the project folder (400). */
export class CodePathError extends CodeProjectError {
	override name = "CodePathError";
	constructor(message: string) {
		super("invalid", message);
	}
}

/** A write based on a stale version of the file (409). */
export class ConflictError extends CodeProjectError {
	override name = "ConflictError";
	constructor(message: string) {
		super("conflict", message);
	}
}

export function isNotFound(err: unknown): boolean {
	return err instanceof Error && "code" in err && (err.code === "ENOENT" || err.code === "ENOTDIR");
}
