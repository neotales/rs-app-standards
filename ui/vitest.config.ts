import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	// Same build-time capability define as vite.config.ts (default
	// server), so component tests exercise the server-mode components;
	// static-mode tests inject the mode explicitly instead of relying
	// on the process environment.
	define: {
		__APP_STANDARDS_BACKEND_MODE__: JSON.stringify(
			process.env.APP_STANDARDS_BACKEND_MODE === 'static' ? 'static' : 'server'
		)
	},
	plugins: [svelte()],
	resolve: {
		// Component tests mount in jsdom, so resolve the browser build of svelte.
		conditions: ['browser'],
		alias: [
			{
				find: /^#lib\/(.+)\.js$/,
				replacement: fileURLToPath(new URL('./src/lib/$1', import.meta.url))
			},
			{
				find: /^#lib\/(.*)$/,
				replacement: fileURLToPath(new URL('./src/lib/$1', import.meta.url))
			},
			{
				find: /^#lib$/,
				replacement: fileURLToPath(new URL('./src/lib/index.ts', import.meta.url))
			}
		]
	},
	test: {
		environment: 'jsdom',
		globals: true,
		include: ['tests/**/*.test.ts'],
		setupFiles: ['./tests/setup.ts'],
		// The controls/chart/a11y additions pushed several pre-existing
		// heavy tests past the 5s default under parallel load (they pass
		// in isolation); give the suite deterministic headroom.
		testTimeout: 20_000
	}
});
