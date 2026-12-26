import { build } from "esbuild";
import { copyFile, chmod } from "node:fs/promises";
await build({
	entryPoints: ["src/widget.ts"],
	bundle: true,
	format: "iife",
	platform: "browser",
	target: "es2022",
	outfile: "dist/widget.js",
	loader: { ".css": "text" },
	minify: true,
});
await copyFile("public/index.html", "dist/index.html");
await chmod("dist/cli.js", 0o755);
