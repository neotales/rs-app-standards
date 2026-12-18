/**
 * Built-artifact gate for the Layer 0/boot contract (vael-themes v2).
 *
 * Runs against a completed `pnpm build` / `pnpm build:static` output:
 * every prerendered HTML page must inline the complete generated Layer 0
 * sheet (<= 4096 bytes gzipped, including the bare-root system fallback)
 * and the generated boot script, with no external prepaint request.
 * Exits non-zero listing every offending page.
 *
 * Usage: node eng/verify-built-head.mjs [build-dir]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const buildDir = process.argv[2] ?? 'build';
const MAX_LAYER0_GZIP = 4096;

function htmlFiles(dir) {
	const out = [];
	for (const entry of readdirSync(dir)) {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) out.push(...htmlFiles(path));
		else if (entry.endsWith('.html')) out.push(path);
	}
	return out;
}

const files = htmlFiles(buildDir);
const failures = [];
if (files.length === 0) failures.push('no prerendered HTML pages found in build output');
for (const file of files) {
	const html = readFileSync(file, 'utf8');
	const rel = file.slice(buildDir.length + 1);
	const match = html.match(/<style data-vael-layer0>\n([\s\S]*?)\n<\/style>/);
	if (!match) {
		failures.push(`${rel}: no inline Layer 0 style`);
		continue;
	}
	const gzipped = gzipSync(match[1]).length;
	if (gzipped > MAX_LAYER0_GZIP) {
		failures.push(`${rel}: Layer 0 gzips to ${gzipped} bytes (> ${MAX_LAYER0_GZIP})`);
	}
	if (!match[1].includes('@media (prefers-color-scheme: light)')) {
		failures.push(`${rel}: Layer 0 missing the bare-root light fallback`);
	}
	if (!html.includes('"winter-yuletide": "dark"')) {
		failures.push(`${rel}: inline boot script missing its theme map`);
	}
	if (html.includes('<script src="/theme-prepaint.js">')) {
		failures.push(`${rel}: external prepaint script still referenced`);
	}
}

if (failures.length > 0) {
	console.error(`built-head verification FAILED (${files.length} pages checked):`);
	for (const failure of failures) console.error(`  ${failure}`);
	process.exit(1);
}
console.log(
	`built-head verification ok: ${files.length} pages inline Layer 0 (<= ${MAX_LAYER0_GZIP} gzip) + boot, no external prepaint`
);
