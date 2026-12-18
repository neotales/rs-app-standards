import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_DIR = join(process.cwd(), 'src');
const SOURCE_EXTENSIONS = new Set(['.ts', '.svelte', '.css', '.html']);

/** Collect every source file below `dir`, recursively. */
function sourceFiles(dir: string): string[] {
	const files: string[] = [];
	for (const entry of readdirSync(dir)) {
		const path = join(dir, entry);
		if (statSync(path).isDirectory()) files.push(...sourceFiles(path));
		else if (SOURCE_EXTENSIONS.has(extname(entry))) files.push(path);
	}
	return files;
}

/**
 * Zero-cyan gate: no source file may declare a hex colour or an
 * hsl()/hsla() colour in the banned hue band (165-205). Colours come
 * from the shared --vael-* tokens in the generated stylesheet, which
 * lives outside this app and is the single colour source.
 */
describe('zero cyan', () => {
	it('declares no hex colours in ui source', () => {
		for (const file of sourceFiles(SRC_DIR)) {
			const text = readFileSync(file, 'utf8');
			expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
		}
	});

	it('declares no hsl colour in the banned 165-205 hue band', () => {
		for (const file of sourceFiles(SRC_DIR)) {
			const text = readFileSync(file, 'utf8');
			for (const match of text.matchAll(/hsla?\(([^)]+)\)/g)) {
				const hue = Number.parseFloat(match[1].split(/[\s,/]/)[0]);
				expect(hue, `${file}: ${match[0]}`).toBeGreaterThanOrEqual(0);
				expect(hue >= 165 && hue <= 205, `${file}: ${match[0]}`).toBe(false);
			}
		}
	});
});
