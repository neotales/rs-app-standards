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

	it('explorer selects an entry, shows details, and dismisses them', async () => {
		render(ExplorerView, { props: { entries } });
		expect(screen.getByText('Explorer')).toBeTruthy();
		// First entry selected by default: its metadata is visible.
		expect(screen.getAllByText('README.md').length).toBeGreaterThan(0);
		const target = entries[1];
		await fireEvent.click(screen.getByRole('button', { name: new RegExp(target.title) }));
		expect(screen.getByText(new RegExp(`${target.lines}`))).toBeTruthy();
		await fireEvent.click(screen.getByRole('button', { name: 'Close details' }));
		expect(screen.getByText('Select a file to see its details.')).toBeTruthy();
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
