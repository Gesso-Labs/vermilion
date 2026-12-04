/** CodeMirror MIME modes by file extension (the modes are loaded in ./codemirror). */
const MODE_BY_EXTENSION: Record<string, string> = {
	tsx: "text/typescript-jsx",
	jsx: "text/jsx",
	ts: "text/typescript",
	mts: "text/typescript",
	cts: "text/typescript",
	js: "text/javascript",
	mjs: "text/javascript",
	cjs: "text/javascript",
	json: "application/json",
	css: "text/css",
	md: "text/x-markdown",
	mdx: "text/x-markdown",
	html: "text/html",
	svg: "text/html",
};

/** The CodeMirror mode for a project file. */
export const modeFor = (path: string) => MODE_BY_EXTENSION[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "text/plain";
