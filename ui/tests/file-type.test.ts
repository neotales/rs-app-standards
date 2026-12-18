import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Editor from '../src/lib/components/workspace/Editor.svelte';
import Navigator from '../src/lib/components/workspace/Navigator.svelte';
import { fileTypeIcon } from '#lib/workspace/file-type.js';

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

		const expectations: [string, string][] = [
			['README.md', 'markdown'],
			['config/notes.json', 'json'],
			['src/main.ts, unsaved changes', 'code'],
			['styles/app.css', 'style']
		];
		for (const [name, kind] of expectations) {
			const button = screen.getByRole('button', { name });
			const icon = button.querySelector(`[data-file-icon="${kind}"]`);
			expect(icon, name).not.toBeNull();
			expect(icon?.getAttribute('aria-hidden')).toBe('true');
			expect(icon?.className).toContain('w-4');
			const svg = icon?.querySelector('svg');
			expect(svg?.getAttribute('aria-hidden')).toBe('true');
			expect(svg?.getAttribute('stroke-width')).toBe('2');
			expect(svg?.className.baseVal ?? svg?.getAttribute('class')).toContain('size-4');
			// Filename stays explicit and truncates inside the row.
			expect(button.textContent).toContain(name.split(',')[0]);
			expect(button.querySelector('.truncate')).not.toBeNull();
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
		expect(icon?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
		expect(screen.getByText('src/lib/search.ts')).toBeTruthy();
		// The textarea label still names the file without the decorative glyph.
		expect(screen.getByLabelText('Editing src/lib/search.ts')).toBeTruthy();
	});
});
