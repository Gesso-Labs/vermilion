/**
 * `.gitignore` rules, enough of git's syntax for a site's own ignore files: comments, `!` negation, a trailing `/` for
 * folders only, a leading or inner `/` anchoring the pattern to its folder, `*`, `?`, `[a-z]` and `**`.
 */

export interface IgnoreRule {
	negate: boolean;
	/** The pattern ended with `/`: it only matches folders. */
	dirOnly: boolean;
	/** Tested against the POSIX path relative to the folder of the `.gitignore`. */
	regex: RegExp;
}

/** The rules of one `.gitignore` file, in order (later rules win). */
export interface IgnoreFile {
	/** POSIX path of the folder the file is in, relative to the project ("" for the root). */
	base: string;
	rules: IgnoreRule[];
}

const SPECIAL = /[.*+?^${}()|[\]\\/]/;

/** A glob without its anchoring as a regex source: `*` and `?` stay inside one path segment, `**` crosses them. */
function globSource(glob: string): string {
	let out = "";
	for (let i = 0; i < glob.length; i++) {
		const c = glob.charAt(i);
		if (c === "*") {
			if (glob[i + 1] !== "*") {
				out += "[^/]*";
				continue;
			}
			const startsSegment = i === 0 || glob[i - 1] === "/";
			let end = i;
			while (glob[end + 1] === "*") end++;
			if (startsSegment && glob[end + 1] === "/") {
				// "**/": any number of folders, including none.
				out += "(?:.*/)?";
				i = end + 1;
			} else {
				// "/**" at the end (everything inside), or "**" inside a name.
				out += ".*";
				i = end;
			}
		} else if (c === "?") out += "[^/]";
		else if (c === "[") {
			const close = glob.indexOf("]", i + 2);
			if (close === -1) out += "\\[";
			else {
				const body = glob.slice(i + 1, close).replace(/\\/g, "\\\\");
				out += `[${body.startsWith("!") ? `^${body.slice(1)}` : body}]`;
				i = close;
			}
		} else if (c === "\\" && i + 1 < glob.length) {
			const next = glob.charAt(++i);
			out += SPECIAL.test(next) ? `\\${next}` : next;
		} else out += SPECIAL.test(c) ? `\\${c}` : c;
	}
	return out;
}

export function parseGitignore(text: string): IgnoreRule[] {
	const rules: IgnoreRule[] = [];
	for (const raw of text.split(/\r?\n/)) {
		// Trailing spaces don't count unless escaped.
		let line = raw.replace(/(?<!\\)\s+$/, "");
		if (!line || line.startsWith("#")) continue;
		const negate = line.startsWith("!");
		if (negate) line = line.slice(1);
		const dirOnly = line.endsWith("/");
		if (dirOnly) line = line.slice(0, -1);
		if (!line) continue;
		const anchored = line.includes("/");
		if (line.startsWith("/")) line = line.slice(1);
		try {
			rules.push({ negate, dirOnly, regex: new RegExp(`^${anchored ? "" : "(?:.*/)?"}${globSource(line)}$`) });
		} catch {
			// A pattern that isn't a valid glob (an unbalanced range, say) matches nothing, as in git.
		}
	}
	return rules;
}

/**
 * Whether the ignore files exclude `rel` (a POSIX path relative to the project). `files` runs from the project root
 * down to the path's folder; the last matching rule decides, so deeper files and later lines win. Callers don't descend
 * into ignored folders, which is also git's rule that a file can't be re-included once its folder is excluded.
 */
export function isIgnored(files: readonly IgnoreFile[], rel: string, isDir: boolean): boolean {
	let ignored = false;
	for (const file of files) {
		if (file.base && !rel.startsWith(`${file.base}/`)) continue;
		const local = file.base ? rel.slice(file.base.length + 1) : rel;
		for (const rule of file.rules) {
			if (rule.dirOnly && !isDir) continue;
			if (rule.regex.test(local)) ignored = !rule.negate;
		}
	}
	return ignored;
}
