/**
 * Inline Layer 0 + boot in the document head (vael-themes v2, Three layers).
 *
 * The complete generated token sheet (all 22 themes plus the bare-root
 * `system` fallback, ≤ 4096 bytes gzipped) and the generated prepaint boot
 * script are inlined into every served/prerendered HTML page before first
 * paint, in both the server and static builds: no external requests, no
 * script stall, no colour flash. Per-theme Layer 1 structure loads lazily
 * on selection (`lib/theme-structure.ts`); Layer 2 art follows its own gates.
 *
 * The external `/theme-prepaint.js` tag in `app.html` stays as the anchor
 * this hook replaces (and as a graceful fallback if a chunk boundary ever
 * split the tag) — the shipped static copy is generated from the same
 * registry and drift-checked against the snapshot in tests.
 */
import type { Handle } from '@sveltejs/kit/hooks';
import generatedCss from '../../app-standards-themes/src/builtins/generated.css?raw';
import prepaintJs from '../../app-standards-themes/src/builtins/prepaint.js?raw';

const EXTERNAL_PREPAINT = '<script src="/theme-prepaint.js"></script>';

export const handle: Handle = async ({ event, resolve }) => {
	return resolve(event, {
		transformPageChunk: ({ html }) =>
			html
				// Function replacers: the generated text may contain `$`
				// sequences that String.replace would otherwise interpret.
				.replace(EXTERNAL_PREPAINT, () => `<script>${prepaintJs}</script>`)
				.replace('</head>', () => `<style data-vael-layer0>\n${generatedCss}</style>\n</head>`)
	});
};
