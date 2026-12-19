import { fireEvent, render, screen } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vitest';
import ExplorerView from '#lib/components/layouts/ExplorerView.svelte';
import ProjectsOverview from '#lib/components/layouts/ProjectsOverview.svelte';
import WorkbenchView from '#lib/components/layouts/WorkbenchView.svelte';
import { projectEntries } from '#lib/layouts/projects.js';

const all = projectEntries(
	{ 'README.md': '# Notes\n\nhello\n## Search\nliteral\n', 'src/main.ts': 'const x = 1;\n' },
	new Set(['README.md'])
);
const entries = all.filter((e) =>
	['README.md', 'src/main.ts', 'src/lib/search.ts'].includes(e.path)
);

describe('layouts examples', () => {
	it('includes the Go sample in the chart/layout inventory as kind GO', () => {
		const go = all.find((entry) => entry.path === 'src/lib/notes.go');
		expect(go?.kind).toBe('GO');
		expect(go?.lines).toBeGreaterThan(10);
		expect(go?.characters).toBe(go?.content.length);
	});

	it('projects overview searches real entries and toggles grid/list', async () => {
		const onOpen = vi.fn();
		render(ProjectsOverview, { props: { entries, onOpen } });
		expect(screen.getByText('Projects')).toBeTruthy();
		await fireEvent.input(screen.getByLabelText('Search sample files'), {
			target: { value: 'main.ts' }
		});
		expect(screen.queryByText('README.md')).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: /main\.ts/ }));
		expect(onOpen).toHaveBeenCalled();
		await fireEvent.click(screen.getByRole('button', { name: 'List view' }));
		expect(screen.getByRole('button', { name: 'List view' }).getAttribute('aria-pressed')).toBe(
			'true'
		);

		await fireEvent.input(screen.getByLabelText('Search sample files'), {
			target: { value: 'zzz-no-match' }
		});
		expect(screen.getByText(/No sample files match/)).toBeTruthy();
	});

	it('explorer shows only immediate files for the selected directory and opens in Editor', async () => {
		const onOpenFile = vi.fn();
		render(ExplorerView, {
			props: { entries: all, activePath: 'src/main.ts', onOpenFile }
		});
		expect(screen.getByText('Explorer')).toBeTruthy();
		// Starts in the active file's directory (src): main.ts is
		// immediate there, the src/lib files are not.
		expect(screen.getByRole('button', { name: /^src\/main\.ts$/ })).toBeTruthy();
		expect(screen.queryByRole('button', { name: /^src\/lib\/search\.ts$/ })).toBeNull();
		expect(screen.queryByRole('button', { name: /^README\.md$/ })).toBeNull();

		// Nested directories are visibly indented by their true depth.
		const libDirectory = screen.getByRole('button', { name: /^src\/lib \d/ });
		expect(libDirectory.getAttribute('style')).toContain('calc(3.5rem)');
		await fireEvent.click(libDirectory);
		expect(screen.getByRole('button', { name: /^src\/lib\/search\.ts$/ })).toBeTruthy();
		expect(screen.queryByRole('button', { name: /^src\/main\.ts$/ })).toBeNull();

		// Selecting a file row shows its real metadata inline.
		await fireEvent.click(screen.getByRole('button', { name: /^src\/lib\/search\.ts$/ }));
		expect(screen.getByText(/lines/)).toBeTruthy();

		await fireEvent.click(screen.getByRole('button', { name: 'Open src/lib/search.ts in Editor' }));
		expect(onOpenFile).toHaveBeenCalledWith('src/lib/search.ts');
	});

	it('explorer root, dirty state, filter, and empty-folder states', async () => {
		render(ExplorerView, { props: { entries: all } });
		// Root starts selected: only README.md is immediate there.
		expect(screen.getByRole('button', { name: /README\.md, unsaved changes/ })).toBeTruthy();
		expect(screen.queryByRole('button', { name: /^config\/notes\.json$/ })).toBeNull();
		expect(
			screen.getByRole('link', { name: 'Open README.md in Editor, unsaved changes' })
		).toBeTruthy();

		await fireEvent.click(screen.getByRole('button', { name: /config/ }));
		await fireEvent.input(screen.getByLabelText('Filter files in this folder'), {
			target: { value: 'workspace' }
		});
		expect(screen.getByRole('button', { name: /^config\/workspace\.json$/ })).toBeTruthy();
		expect(screen.queryByRole('button', { name: /^config\/notes\.json$/ })).toBeNull();

		await fireEvent.input(screen.getByLabelText('Filter files in this folder'), {
			target: { value: 'zzz-no-match' }
		});
		expect(screen.getByText(/No files in config match/)).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Clear file filter' }));
		expect(screen.getByRole('button', { name: /^config\/notes\.json$/ })).toBeTruthy();
	});

	it('explorer names folders with no immediate files and links into them', async () => {
		const nested = all.filter((entry) => entry.path === 'src/lib/search.ts');
		render(ExplorerView, { props: { entries: nested } });
		expect(screen.getByText(/No files directly in Workspace root\./)).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: /^src \d/ }));
		expect(screen.getByText(/No files directly in src\./)).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: /^src\/lib \d/ }));
		expect(screen.getByRole('button', { name: /^src\/lib\/search\.ts$/ })).toBeTruthy();
	});

	it('explorer falls back to a plain Editor link without a shell handler', async () => {
		render(ExplorerView, { props: { entries } });
		const open = screen.getByRole('link', { name: 'Open README.md in Editor, unsaved changes' });
		expect(open.getAttribute('href')).toBe('/');
	});

	it('explorer wide layout exposes a named keyboard separator', async () => {
		const original = window.matchMedia;
		window.matchMedia = ((query: string) =>
			({
				matches: query.includes('min-width: 768px'),
				media: query,
				onchange: null,
				addEventListener: () => undefined,
				removeEventListener: () => undefined,
				addListener: () => undefined,
				removeListener: () => undefined,
				dispatchEvent: () => false
			}) as MediaQueryList) as typeof window.matchMedia;
		try {
			render(ExplorerView, { props: { entries: all } });
			const separator = await screen.findByRole('separator', {
				name: 'Resize folder and files panes'
			});
			expect(separator).toBeTruthy();
			expect(separator.getAttribute('tabindex')).toBe('0');
		} finally {
			window.matchMedia = original;
		}
	});

	it('workbench shows outline and metadata for the selected file', async () => {
		const onSelect = vi.fn();
		render(WorkbenchView, {
			props: { entries, selectedPath: 'README.md', activity: [], onSelect }
		});
		expect(screen.getByText('Workbench')).toBeTruthy();
		expect(screen.getByText('Notes')).toBeTruthy();
		expect(screen.getByText('Search')).toBeTruthy();
		expect(screen.getByText('No activity recorded in this tab yet.')).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: /main\.ts/ }));
		expect(onSelect).toHaveBeenCalledWith('src/main.ts');
	});
});
