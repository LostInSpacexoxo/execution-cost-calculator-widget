import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = await mkdtemp(join(tmpdir(), "calculator-"));
const name = "execution-cost-calculator-widget";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const run = (cmd, args, cwd = dir) =>
	execFileSync(cmd, args, {
		cwd,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "inherit"],
	});
try {
	await writeFile(
		join(dir, "package.json"),
		JSON.stringify({ private: true, type: "module" }),
	);
	const [packed] = JSON.parse(
		run(
			npm,
			["pack", "--json", "--ignore-scripts", "--pack-destination", dir],
			process.cwd(),
		),
	);
	const files = packed.files.map((f) => f.path);
	for (const required of [
		"package.json",
		"README.md",
		"LICENSE",
		"dist/index.js",
		"dist/index.d.ts",
		"dist/cli.js",
		"dist/widget.js",
		"dist/index.html",
	])
		assert.ok(files.includes(required), required);
	for (const path of files)
		assert.match(
			path,
			/^(?:package\.json|README\.md|LICENSE|dist\/[a-z-]+\.(?:js|d\.ts|html))$/,
		);
	run(npm, [
		"install",
		"--ignore-scripts",
		"--no-fund",
		"--no-audit",
		join(dir, packed.filename),
	]);
	const root = join(dir, "node_modules", name);
	const local =
		/(?:file:\/\/|\/(?:home|Users|workspace|tmp|private|root)\/|[a-z]:\\\\)/i;
	const sensitive =
		/(?:-----BEGIN [\w ]*PRIVATE KEY|\b(?:api[_-]?key|secret|password|token)\s*["']?\s*[:=]\s*["'][^"']+|\b(?:github_pat_|ghp_|npm_)[\w-]{25,}|:\/\/[^/\s]+:[^/\s]+@)/i;
	for (const file of files) {
		const contents = await readFile(join(root, file), "utf8");
		for (const pattern of [local, sensitive])
			assert.ok(
				!pattern.test(contents),
				`Unexpected private content in ${file}`,
			);
		if (file === "dist/widget.js")
			assert.doesNotMatch(
				contents,
				/node:|process\.|require\(|api[_-]?key|api[_-]?secret|privatekey|@siebly\//i,
			);
		if (file === "dist/index.html")
			assert.match(contents, /src="\.\/widget.js"/);
	}
	const cli = join(dir, "node_modules", ".bin", name);
	const help =
		process.platform === "win32"
			? run(process.execPath, [join(root, "dist", "cli.js"), "--help"])
			: run(cli, ["--help"]);
	assert.match(help, /snapshot --symbol/);
	run(process.execPath, [
		"--input-type=module",
		"-e",
		`
 import {exchanges,snapshot,calculate} from '${name}'
 import {format} from '${name}/core'
 if(exchanges.length!==10||typeof snapshot!=='function'||typeof calculate!=='function'||format(1)!=='1.00')process.exit(1)
 `,
	]);
	console.log(
		`Verified ${packed.filename} (${files.length} files), installed CLI, ESM exports, browser bundle and iframe.`,
	);
} finally {
	await rm(dir, { recursive: true, force: true });
}
