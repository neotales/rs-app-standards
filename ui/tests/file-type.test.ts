import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Editor from '../src/lib/components/workspace/Editor.svelte';
import Navigator from '../src/lib/components/workspace/Navigator.svelte';
import {
	bundledFileIconId,
	bundledFileIconSrc,
	fileTypeIcon,
	type BundledFileIconId
} from '#lib/workspace/file-type.js';

describe('fileTypeIcon', () => {
	it('distinguishes the common file types', () => {
		expect(fileTypeIcon('src/main.ts')).toBe('code');
		expect(fileTypeIcon('src/App.svelte')).toBe('code');
		expect(fileTypeIcon('index.html')).toBe('code');
		expect(fileTypeIcon('styles/app.css')).toBe('style');
		expect(fileTypeIcon('styles/theme.scss')).toBe('style');
		expect(fileTypeIcon('README.md')).toBe('markdown');
		expect(fileTypeIcon('docs/guide.mdx')).toBe('markdown');
		expect(fileTypeIcon('Cargo.toml')).toBe('config');
		expect(fileTypeIcon('config/notes.yaml')).toBe('config');
		expect(fileTypeIcon('.env')).toBe('config');
		expect(fileTypeIcon('.env.local')).toBe('config');
		expect(fileTypeIcon('.gitignore')).toBe('config');
		expect(fileTypeIcon('package.json')).toBe('config');
		expect(fileTypeIcon('tsconfig.app.json')).toBe('config');
		expect(fileTypeIcon('data/results.json')).toBe('json');
		expect(fileTypeIcon('data/feed.xml')).toBe('json');
		expect(fileTypeIcon('data/export.csv')).toBe('spreadsheet');
		expect(fileTypeIcon('db/schema.sql')).toBe('database');
		expect(fileTypeIcon('assets/logo.png')).toBe('image');
		expect(fileTypeIcon('assets/photo.JPEG')).toBe('image');
		expect(fileTypeIcon('dist/app.tar.gz')).toBe('archive');
		expect(fileTypeIcon('dist/bundle.zip')).toBe('archive');
		expect(fileTypeIcon('notes/')).toBe('folder');
	});

	it('prefers lockfiles over the data types their names suggest', () => {
		expect(fileTypeIcon('package-lock.json')).toBe('lock');
		expect(fileTypeIcon('pnpm-lock.yaml')).toBe('lock');
		expect(fileTypeIcon('Cargo.lock')).toBe('lock');
		expect(fileTypeIcon('yarn.lock')).toBe('lock');
	});

	it('falls back to the generic file icon', () => {
		expect(fileTypeIcon('notes.txt')).toBe('file');
		expect(fileTypeIcon('LICENSE')).toBe('file');
		expect(fileTypeIcon('')).toBe('file');
		expect(fileTypeIcon('src/lib/theme.ts')).toBe('code');
		expect(fileTypeIcon('config/notes.json')).toBe('json');
	});
});

describe('bundledFileIconId', () => {
	it('maps the bundled language types', () => {
		const expectations: [string, BundledFileIconId][] = [
			['src/main.ts', 'typescript'],
			['src/lib.cts', 'typescript'],
			['src/lib.mts', 'typescript'],
			['src/types.d.ts', 'typescript-def'],
			['src/types.d.cts', 'typescript-def'],
			['src/types.d.mts', 'typescript-def'],
			['src/App.tsx', 'react-ts'],
			['src/app.js', 'javascript'],
			['src/app.mjs', 'javascript'],
			['src/app.cjs', 'javascript'],
			['src/App.jsx', 'react'],
			['data/results.json', 'json'],
			['data/results.jsonc', 'json'],
			['data/results.json5', 'json'],
			['config/workspace.yaml', 'yaml'],
			['config/workspace.yml', 'yaml'],
			['README.md', 'markdown'],
			['docs/guide.markdown', 'markdown'],
			['docs/guide.mdx', 'markdown'],
			['styles/app.css', 'css'],
			['index.html', 'html'],
			['index.htm', 'html'],
			['src/App.svelte', 'svelte'],
			['src/App.vue', 'vue'],
			['src/main.rs', 'rust'],
			['src/lib/notes.go', 'go'],
			['SRC/MAIN.TS', 'typescript']
		];
		for (const [path, id] of expectations) {
			expect(bundledFileIconId(path), path).toBe(id);
		}
	});

	it('keeps lockfiles and named config files on the Lucide fallback', () => {
		// The visual lookup must not cover the glyphs `fileTypeIcon`
		// already classifies as lock/config.
		expect(bundledFileIconId('package-lock.json')).toBeNull();
		expect(bundledFileIconId('pnpm-lock.yaml')).toBeNull();
		expect(bundledFileIconId('Cargo.lock')).toBeNull();
		expect(bundledFileIconId('package.json')).toBeNull();
		expect(bundledFileIconId('tsconfig.json')).toBeNull();
		expect(bundledFileIconId('tsconfig.app.json')).toBeNull();
	});

	it('returns null for types without bundled artwork', () => {
		expect(bundledFileIconId('notes.txt')).toBeNull();
		expect(bundledFileIconId('LICENSE')).toBeNull();
		expect(bundledFileIconId('')).toBeNull();
		expect(bundledFileIconId('notes/')).toBeNull();
		expect(bundledFileIconId('.env')).toBeNull();
		// TOML's upstream grey letter fails the zero-cyan gate, and the
		// scss/sass artwork is not legible at 16px; both stay Lucide.
		expect(bundledFileIconId('Cargo.toml')).toBeNull();
		expect(bundledFileIconId('styles/app.scss')).toBeNull();
		expect(bundledFileIconId('styles/app.less')).toBeNull();
	});

	it('builds same-origin static URLs only', () => {
		expect(bundledFileIconSrc('typescript')).toBe('/file-icons/typescript.svg');
		expect(bundledFileIconSrc('typescript-def')).toBe('/file-icons/typescript-def.svg');
		expect(bundledFileIconSrc('react-ts')).toBe('/file-icons/react-ts.svg');
	});
});

/** HSL hue in degrees for a `#RRGGBB` colour. */
function hslHue(hex: string): number {
	const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
	const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
	const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
	const max = Math.max(r, g, b);
	const min = Math.min(r, g, b);
	if (max === min) return 0;
	const delta = max - min;
	let hue: number;
	if (max === r) hue = 60 * (((g - b) / delta) % 6);
	else if (max === g) hue = 60 * ((b - r) / delta + 2);
	else hue = 60 * ((r - g) / delta + 4);
	return (hue + 360) % 360;
}

/** OKLCH hue in degrees for a `#RRGGBB` colour (sRGB linearised, then OKLab). */
function oklchHue(hex: string): number {
	const linear = (channel: number): number => {
		const c = channel / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	const r = linear(Number.parseInt(hex.slice(1, 3), 16));
	const g = linear(Number.parseInt(hex.slice(3, 5), 16));
	const b = linear(Number.parseInt(hex.slice(5, 7), 16));
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
	const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
	return (Math.atan2(bb, a) * (180 / Math.PI) + 360) % 360;
}

const FILE_ICONS_DIR = join(process.cwd(), 'static/file-icons');
const EXPECTED_ICON_FILES = [
	'css.svg',
	'go.svg',
	'html.svg',
	'javascript.svg',
	'json.svg',
	'markdown.svg',
	'react-ts.svg',
	'react.svg',
	'rust.svg',
	'svelte.svg',
	'typescript-def.svg',
	'typescript.svg',
	'vue.svg',
	'yaml.svg'
];

describe('bundled file icon assets', () => {
	it('ships exactly the reviewed subset', () => {
		expect(readdirSync(FILE_ICONS_DIR).sort()).toEqual(EXPECTED_ICON_FILES);
	});

	it('contains no scripts, event handlers, or external references', () => {
		for (const file of EXPECTED_ICON_FILES) {
			const svg = readFileSync(join(FILE_ICONS_DIR, file), 'utf8');
			expect(svg, file).toMatch(/^<svg\b/);
			expect(svg, file).toContain('viewBox=');
			expect(svg, file).not.toMatch(/<script|foreignObject|\son\w+\s*=|href\s*=|data:/i);
			// The only allowed URL is the SVG namespace declaration.
			expect(svg.replace('http://www.w3.org/2000/svg', ''), file).not.toContain('http');
		}
	});

	it('declares no fill in the banned cyan hue bands', () => {
		for (const file of EXPECTED_ICON_FILES) {
			const svg = readFileSync(join(FILE_ICONS_DIR, file), 'utf8');
			const fills = [...new Set(svg.match(/#[0-9a-fA-F]{6}\b/g) ?? [])];
			expect(fills.length, file).toBeGreaterThan(0);
			for (const fill of fills) {
				const hsl = hslHue(fill);
				expect(hsl >= 165 && hsl <= 205, `${file} ${fill} hsl ${hsl}`).toBe(false);
				const oklch = oklchHue(fill);
				expect(oklch >= 172 && oklch <= 238, `${file} ${fill} oklch ${oklch}`).toBe(false);
			}
		}
	});

	it('uses the official TypeScript blue and no banned source fills', () => {
		for (const file of ['typescript.svg', 'typescript-def.svg', 'react-ts.svg']) {
			const svg = readFileSync(join(FILE_ICONS_DIR, file), 'utf8');
			expect(svg, file).toContain('#3178C6');
			expect(svg, file).not.toContain('#0288d1');
		}
		const react = readFileSync(join(FILE_ICONS_DIR, 'react.svg'), 'utf8');
		expect(react).toContain('#7e57c2');
		expect(react).not.toContain('#00bcd4');
	});

	it('records the upstream provenance and licence texts in the notices', () => {
		const notices = readFileSync(join(process.cwd(), 'static/THIRD_PARTY_NOTICES.md'), 'utf8');
		expect(notices).toContain('8d12ab25bf8ba6ba0de82496c8e0462f3538875c');
		expect(notices).toContain('Copyright (c) 2025 Material Extensions');
		expect(notices).toContain('Apache License');
		expect(notices).toContain('#3178C6');
		expect(notices).toContain('No vscode-icons artwork is shipped');
	});
});

const FILES = [
	{ path: 'README.md', dirty: false },
	{ path: 'config/notes.json', dirty: false },
	{ path: 'src/main.ts', dirty: true },
	{ path: 'styles/app.css', dirty: false }
];

function noop(): void {}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe('navigator file icons', () => {
	it('renders a decorative fixed-column icon per file with the filename intact', () => {
		render(Navigator, {
			props: {
				files: FILES,
				activePath: 'src/main.ts',
				query: '',
				hits: [],
				idPrefix: 'test',
				onOpenFile: noop,
				onJump: noop
			}
		});

		const expectations: [string, string, string][] = [
			['README.md', 'markdown', 'markdown'],
			['config/notes.json', 'json', 'json'],
			['src/main.ts, unsaved changes', 'code', 'typescript'],
			['styles/app.css', 'style', 'css']
		];
		for (const [name, kind, bundled] of expectations) {
			const button = screen.getByRole('button', { name });
			const icon = button.querySelector(`[data-file-icon="${kind}"]`);
			expect(icon, name).not.toBeNull();
			expect(icon?.getAttribute('aria-hidden')).toBe('true');
			expect(icon?.className).toContain('w-4');
			// The long-standing kind is preserved; the artwork is the
			// bundled same-origin language icon at a fixed 16px.
			expect(icon?.getAttribute('data-bundled-file-icon')).toBe(bundled);
			const img = icon?.querySelector('img');
			expect(img?.getAttribute('src'), name).toBe(`/file-icons/${bundled}.svg`);
			expect(img?.getAttribute('alt')).toBe('');
			expect(img?.getAttribute('aria-hidden')).toBe('true');
			expect(img?.getAttribute('width')).toBe('16');
			expect(img?.getAttribute('height')).toBe('16');
			expect(img?.className).toContain('size-4');
			// Visible text is the basename only (the folder is a real
			// parent row, not a slash prefix on the file row); the full
			// path stays in the accessible name above.
			const basename = name.split(',')[0].split('/').pop();
			expect(button.textContent).toContain(basename);
			expect(button.querySelector('.truncate')?.textContent).toBe(basename);
			expect(button.querySelector('.truncate')).not.toBeNull();
		}
	});

	it('uses the Lucide glyph when no bundled artwork exists', () => {
		render(Navigator, {
			props: {
				files: [
					{ path: 'Cargo.toml', dirty: false },
					{ path: 'notes.txt', dirty: false },
					{ path: 'styles/app.scss', dirty: false }
				],
				activePath: 'Cargo.toml',
				query: '',
				hits: [],
				idPrefix: 'test-fallback',
				onOpenFile: noop,
				onJump: noop
			}
		});

		const expectations: [string, string][] = [
			['Cargo.toml', 'config'],
			['notes.txt', 'file'],
			['styles/app.scss', 'style']
		];
		for (const [name, kind] of expectations) {
			const button = screen.getByRole('button', { name });
			const icon = button.querySelector(`[data-file-icon="${kind}"]`);
			expect(icon, name).not.toBeNull();
			expect(icon?.hasAttribute('data-bundled-file-icon')).toBe(false);
			expect(icon?.querySelector('img')).toBeNull();
			const svg = icon?.querySelector('svg');
			expect(svg?.getAttribute('aria-hidden')).toBe('true');
			expect(svg?.getAttribute('stroke-width')).toBe('2');
			expect(svg?.className.baseVal ?? svg?.getAttribute('class')).toContain('size-4');
		}
	});

	it('uses the selected foreground token only on the active file icon', () => {
		render(Navigator, {
			props: {
				files: FILES,
				activePath: 'src/main.ts',
				query: '',
				hits: [],
				idPrefix: 'test',
				onOpenFile: noop,
				onJump: noop
			}
		});

		const active = screen
			.getByRole('button', { name: 'src/main.ts, unsaved changes' })
			.querySelector('[data-file-icon="code"]');
		expect(active?.className).toContain('text-accent-foreground');
		const inactive = screen
			.getByRole('button', { name: 'styles/app.css' })
			.querySelector('[data-file-icon="style"]');
		expect(inactive?.className).toContain('text-muted-foreground');
	});

	it('keeps keyboard focus styling and 44px coarse-pointer targets', () => {
		render(Navigator, {
			props: {
				files: FILES,
				activePath: 'README.md',
				query: '',
				hits: [],
				idPrefix: 'test',
				onOpenFile: noop,
				onJump: noop
			}
		});

		for (const file of FILES) {
			const button = screen.getByRole('button', {
				name: file.dirty ? `${file.path}, unsaved changes` : file.path
			}) as HTMLButtonElement;
			expect(button.className).toContain('focus-visible:ring-2');
			expect(button.className).toContain('[@media(pointer:coarse)]:min-h-11');
			button.focus();
			expect(document.activeElement).toBe(button);
		}
	});

	it('opens the file when its row is activated', async () => {
		const onOpenFile = vi.fn();
		render(Navigator, {
			props: {
				files: FILES,
				activePath: 'README.md',
				query: '',
				hits: [],
				idPrefix: 'test',
				onOpenFile,
				onJump: noop
			}
		});

		await fireEvent.click(screen.getByRole('button', { name: 'styles/app.css' }));
		expect(onOpenFile).toHaveBeenCalledWith('styles/app.css');
	});

	it('shows the file-type icon on search result filenames', async () => {
		const hit = {
			path: 'styles/app.css',
			line: 3,
			text: 'color: needle;',
			offset: 4,
			matchLength: 6
		};
		const onJump = vi.fn();
		render(Navigator, {
			props: {
				files: FILES,
				activePath: 'README.md',
				query: 'needle',
				hits: [hit],
				idPrefix: 'test',
				onOpenFile: noop,
				onJump
			}
		});

		await fireEvent.click(screen.getByRole('tab', { name: 'Search' }));
		const results = screen.getByRole('list', { name: 'Search results' });
		const button = within(results).getByRole('button');
		expect(button.textContent).toContain('styles/app.css:3');
		expect(button.querySelector('[data-file-icon="style"]')).not.toBeNull();
		expect(button.className).toContain('[@media(pointer:coarse)]:min-h-11');

		await fireEvent.click(button);
		expect(onJump).toHaveBeenCalledWith(hit);
	});
});

describe('editor path icon', () => {
	it('renders a decorative icon beside the explicit active path', () => {
		const { container } = render(Editor, {
			props: {
				path: 'src/lib/search.ts',
				content: 'const x = 1;\n',
				dirty: false,
				caretLine: 1,
				handle: null,
				onContent: noop,
				onCaret: noop,
				onSave: noop,
				onReset: noop
			}
		});

		const icon = container.querySelector('[data-file-icon="code"]');
		expect(icon).not.toBeNull();
		expect(icon?.getAttribute('aria-hidden')).toBe('true');
		expect(icon?.className).toContain('text-foreground');
		expect(icon?.getAttribute('data-bundled-file-icon')).toBe('typescript');
		expect(icon?.querySelector('img')?.getAttribute('src')).toBe('/file-icons/typescript.svg');
		expect(screen.getByText('src/lib/search.ts')).toBeTruthy();
		// The textarea label still names the file without the decorative glyph.
		expect(screen.getByLabelText('Editing src/lib/search.ts')).toBeTruthy();
	});
});
