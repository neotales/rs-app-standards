import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Layer 0 contract (vael-themes v2): the complete core generated token
 * sheet, the additive pack sheet (each <= 4096 bytes gzipped, together
 * <= 8192), and the extended boot script are inlined into the built HTML
 * head by the server hook — never imported into the application bundle and
 * never dependent on an external script request. The built output itself
 * is verified by grepping `ui/build` after `pnpm build` (see the signoff
 * evidence).
 */
describe('inline Layer 0 boot contract', () => {
	it('inlines the generated sheets and extended prepaint from the server hook', () => {
		const hook = readFileSync(join(process.cwd(), 'src/hooks.server.ts'), 'utf8');
		expect(hook).toContain('generated.css?raw');
		expect(hook).toContain('pack.css?raw');
		expect(hook).toContain('prepaint-extended.js?raw');
		expect(hook).toContain('data-vael-layer0');
		expect(hook).toContain('data-vael-pack');
		expect(hook).toContain('transformPageChunk');
	});

	it('keeps the external prepaint tag only as the hook anchor/fallback', () => {
		const template = readFileSync(join(process.cwd(), 'src/app.html'), 'utf8');
		expect(template).toContain('<script src="/theme-prepaint.js"></script>');
	});

	it('does not import the generated sheet into the application bundle', () => {
		const css = readFileSync(join(process.cwd(), 'src/app.css'), 'utf8');
		expect(css).not.toContain('builtins/generated.css');
	});

	it('gates the whole Layer 1 sheet and forced layout reset correctly', () => {
		const structure = readFileSync(join(process.cwd(), 'src/lib/theme-structure.ts'), 'utf8');
		// The selected sheet only applies when forced colors are off; the
		// browser restores it on exit without touching stored preference.
		expect(structure).toContain("link.media = '(forced-colors: none)'");
		const css = readFileSync(join(process.cwd(), 'src/app.css'), 'utf8');
		// The forced-colors workspace reset must never unhide the inert
		// workspace on non-workspace routes.
		expect(css).toContain("[data-vael-part='workspace']:not(.hidden)");
		expect(css).not.toContain("[data-vael-part='workspace'] {\n\t\tdisplay: flex !important;");
	});
});
