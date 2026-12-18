import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WorkspaceFileTree from '#lib/components/workspace/WorkspaceFileTree.svelte';
import { SAMPLE_FILES } from '#lib/workspace/files.js';

function noop(): void {}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe('workspace file tree', () => {
	it('renders real folder rows with expand/collapse over bundled paths', async () => {
		render(WorkspaceFileTree, {
			props: {
				files: SAMPLE_FILES,
				activePath: 'src/main.ts',
				selectedPath: null,
				idPrefix: 'tree-test',
				ariaLabel: 'Workspace files',
				onActivateFile: noop
			}
		});

		const srcFolder = screen.getByRole('button', { name: 'src folder' });
		expect(srcFolder.getAttribute('aria-expanded')).toBe('true');
		// Visible file text is the basename; folders are separate rows.
		const searchRow = screen.getByRole('button', { name: 'src/lib/search.ts' });
		expect(searchRow.querySelector('.truncate')?.textContent).toBe('search.ts');
		// True nesting is visible: src/lib sits inside src's indented
		// child list, not level with src.
		const libFolder = screen.getByRole('button', { name: 'src/lib folder' });
		expect(libFolder.closest('li')?.parentElement?.className).toContain('ml-5');
		expect(screen.getByRole('button', { name: 'src/lib folder' })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'config folder' })).toBeTruthy();

		await fireEvent.click(srcFolder);
		expect(srcFolder.getAttribute('aria-expanded')).toBe('false');
		expect(screen.queryByRole('button', { name: 'src/lib/search.ts' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'src/main.ts' })).toBeNull();

		await fireEvent.click(srcFolder);
		expect(screen.getByRole('button', { name: 'src/lib/search.ts' })).toBeTruthy();
	});

	it('activates files by row click and marks the active file current', async () => {
		const onActivateFile = vi.fn();
		render(WorkspaceFileTree, {
			props: {
				files: SAMPLE_FILES,
				activePath: 'config/workspace.yaml',
				selectedPath: null,
				idPrefix: 'tree-active',
				onActivateFile
			}
		});

		const active = screen.getByRole('button', { name: 'config/workspace.yaml' });
		expect(active.getAttribute('aria-current')).toBe('true');
		await fireEvent.click(screen.getByRole('button', { name: 'README.md' }));
		expect(onActivateFile).toHaveBeenCalledWith('README.md');
	});

	it('supports arrow, Home/End, expand, and collapse keyboard navigation', async () => {
		render(WorkspaceFileTree, {
			props: {
				files: SAMPLE_FILES,
				activePath: null,
				selectedPath: null,
				idPrefix: 'tree-keys',
				onActivateFile: noop
			}
		});

		const configFolder = screen.getByRole('button', { name: 'config folder' });
		configFolder.focus();
		expect(document.activeElement).toBe(configFolder);

		// ArrowDown moves to the next visible row (config's first file).
		await fireEvent.keyDown(configFolder, { key: 'ArrowDown' });
		expect(document.activeElement).toBe(screen.getByRole('button', { name: 'config/notes.json' }));

		// ArrowLeft on a file returns focus to its parent folder.
		const notesRow = screen.getByRole('button', { name: 'config/notes.json' });
		await fireEvent.keyDown(notesRow, { key: 'ArrowLeft' });
		expect(document.activeElement).toBe(configFolder);

		// ArrowLeft on the expanded folder collapses it; ArrowRight re-expands.
		await fireEvent.keyDown(configFolder, { key: 'ArrowLeft' });
		expect(configFolder.getAttribute('aria-expanded')).toBe('false');
		expect(screen.queryByRole('button', { name: 'config/notes.json' })).toBeNull();
		await fireEvent.keyDown(configFolder, { key: 'ArrowRight' });
		expect(configFolder.getAttribute('aria-expanded')).toBe('true');
		expect(screen.getByRole('button', { name: 'config/notes.json' })).toBeTruthy();

		// Home/End jump to the first/last visible rows.
		await fireEvent.keyDown(configFolder, { key: 'End' });
		expect(document.activeElement).toBe(screen.getByRole('button', { name: 'README.md' }));
		const lastRow = screen.getByRole('button', { name: 'README.md' });
		await fireEvent.keyDown(lastRow, { key: 'Home' });
		expect(document.activeElement).toBe(configFolder);
	});
});
