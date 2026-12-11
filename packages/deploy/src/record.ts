/**
 * What a project remembers about its site on the host: `.vermilion/deploy.json` in the project folder. Its stable name
 * and the host's project id make publishing again update the same site; the fingerprint tells whether the project
 * changed since. A duplicated project doesn't inherit it (the workspace store doesn't copy `.vermilion/`).
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const DeployRecord = z.object({
	provider: z.literal("vercel"),
	/** The site's name on the host: the project's slug and a short id. */
	name: z.string().min(1).max(100),
	/** The host's id of the site, known once a deployment was created. */
	projectId: z.string().nullable(),
	/** The team the site belongs to (null: the token owner's own account). */
	teamId: z.string().nullable(),
	/** The last successful deployment. */
	deploymentId: z.string().nullable(),
	url: z.string().url().nullable(),
	inspectUrl: z.string().url().nullable(),
	publishedAt: z.string().datetime({ offset: true }).nullable(),
	/** `DeployFiles.fingerprint` of what is live. */
	fingerprint: z.string().nullable(),
});
export type DeployRecord = z.infer<typeof DeployRecord>;

const recordPath = (dir: string) => path.join(dir, ".vermilion", "deploy.json");

/**
 * A stable site name: the slug (lowercase letters, digits, dashes; at most 40 characters) and six hex characters
 * derived from `seed`, so two projects with the same slug don't share a site.
 */
export function deployName(slug: string, seed: string): string {
	const clean =
		slug
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.slice(0, 40)
			.replace(/-+$/, "") || "site";
	return `${clean}-${createHash("sha1").update(seed).digest("hex").slice(0, 6)}`;
}

/** The project's record, or null when it was never published (or the file is unreadable). */
export async function readDeployRecord(dir: string): Promise<DeployRecord | null> {
	let text: string;
	try {
		text = await readFile(recordPath(dir), "utf8");
	} catch {
		return null;
	}
	try {
		const parsed = DeployRecord.safeParse(JSON.parse(text));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

export async function writeDeployRecord(dir: string, record: DeployRecord): Promise<void> {
	const file = recordPath(dir);
	await mkdir(path.dirname(file), { recursive: true });
	const temp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
	try {
		await writeFile(temp, `${JSON.stringify(DeployRecord.parse(record), null, "\t")}\n`);
		// Windows refuses to replace a file another reader has open for a moment (the studio polls the status): retry.
		for (let attempt = 1; ; attempt++) {
			try {
				await rename(temp, file);
				break;
			} catch (err) {
				const busy = err instanceof Error && "code" in err && (err.code === "EPERM" || err.code === "EBUSY" || err.code === "EACCES");
				if (!busy || attempt >= 8) throw err;
				await Bun.sleep(25 * attempt);
			}
		}
	} catch (err) {
		await rm(temp, { force: true }).catch(() => {});
		throw err;
	}
}
