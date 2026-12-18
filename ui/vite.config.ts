import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
	resolve: {
		alias: [
			// yaml-language-server's browser graph imports the Node
			// `path` builtin; alias it to the browser build so the
			// schema services bundle for the browser (no fs needed).
			{ find: /^path$/, replacement: 'path-browserify' }
		]
	},
	worker: {
		format: 'es'
	},
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({ fallback: 'index.html', strict: false })
		})
	],
	server: {
		port: 4187,
		strictPort: true,
		// The shared theme stylesheet lives in the sibling theme crate;
		// the dev server must be allowed to read it from the repo root.
		fs: {
			allow: [fileURLToPath(new URL('..', import.meta.url))]
		}
	},
	preview: {
		port: 4187,
		strictPort: true
	}
});
