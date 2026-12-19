import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DataGridRoute from '#lib/components/component-pages/DataGridRoute.svelte';
import {
	clampColumnWidth,
	clampPage,
	createWorkRecords,
	filterWorkRecords,
	nextSort,
	pageSlice,
	scrollTopForIndex,
	sortRows,
	toggleSelectedId,
	virtualWindow,
	type DataGridColumn,
	type WorkRecord
} from '#lib/components/data-grid/data-grid.js';

/** One shared 10k set for expectations; tests must not regenerate per case. */
const RECORDS: readonly WorkRecord[] = createWorkRecords();

const OWNER_COLUMN: DataGridColumn<WorkRecord> = {
	id: 'owner',
	header: 'Owner',
	value: (row) => row.owner,
	width: 150
};

/** All mounted data rows, identified by their stable row id attribute. */
function mountedRowIds(container: HTMLElement): string[] {
	return [...container.querySelectorAll<HTMLElement>('[data-grid-row]')].map(
		(row) => row.dataset.gridRow ?? ''
	);
}

/** The gridcell for a row id and display column (0 is the selection column). */
function cell(container: HTMLElement, rowId: string, columnIndex: number): HTMLElement {
	const found = container.querySelector<HTMLElement>(`[data-grid-cell="${rowId}:${columnIndex}"]`);
	if (found === null) throw new Error(`no mounted cell ${rowId}:${columnIndex}`);
	return found;
}

/** Opens a Bits select and picks an option by its visible label. */
async function pickSelectOption(triggerName: RegExp, optionName: string): Promise<void> {
	await fireEvent.click(screen.getByRole('combobox', { name: triggerName }));
	const option = await screen.findByRole('option', { name: optionName });
	await fireEvent.pointerDown(option);
	await fireEvent.pointerUp(option);
}

describe('data-grid pure helpers', () => {
	it('creates 10,000 deterministic records with unique ids', () => {
		const first = RECORDS;
		const second = createWorkRecords();
		expect(first).toHaveLength(10_000);
		expect(new Set(first.map((record) => record.id)).size).toBe(10_000);
		expect(second[0]).toEqual(first[0]);
		expect(second[9_999]).toEqual(first[9_999]);
		expect(first[0].id).toBe('work-00001');
		expect(first[9_999].id).toBe('work-10000');
		expect(first.every((record) => record.progress >= 0 && record.progress <= 100)).toBe(true);
		expect(first.every((record) => /^\d{4}-\d{2}-\d{2}$/.test(record.due))).toBe(true);
	});

	it('filters by search text and status, case-insensitively', () => {
		const records = RECORDS.slice(0, 200);
		const byOwner = filterWorkRecords(records, 'ada birch', 'all');
		expect(byOwner.length).toBeGreaterThan(0);
		expect(byOwner.every((record) => record.owner === 'Ada Birch')).toBe(true);
		const blocked = filterWorkRecords(records, '', 'Blocked');
		expect(blocked.every((record) => record.status === 'Blocked')).toBe(true);
		expect(filterWorkRecords(records, 'no-such-person', 'all')).toEqual([]);
		expect(filterWorkRecords(records, '  ', 'all')).toHaveLength(records.length);
	});

	it('sorts stably in both directions', () => {
		const records = RECORDS.slice(0, 500);
		const ascending = sortRows(records, OWNER_COLUMN, 'asc');
		for (let index = 1; index < ascending.length; index += 1) {
			expect(ascending[index].owner >= ascending[index - 1].owner).toBe(true);
		}
		// Equal keys keep input order in both directions.
		const equalInput = ascending.filter((record) => record.owner === 'Ada Birch').map((r) => r.id);
		const descending = sortRows(records, OWNER_COLUMN, 'desc');
		const equalDescending = descending
			.filter((record) => record.owner === 'Ada Birch')
			.map((r) => r.id);
		const originalEqual = records.filter((record) => record.owner === 'Ada Birch').map((r) => r.id);
		expect(equalInput).toEqual(originalEqual);
		expect(equalDescending).toEqual(originalEqual);
	});

	it('toggles the sort column and direction', () => {
		expect(nextSort(null, 'owner')).toEqual({ columnId: 'owner', direction: 'asc' });
		expect(nextSort({ columnId: 'owner', direction: 'asc' }, 'owner')).toEqual({
			columnId: 'owner',
			direction: 'desc'
		});
		expect(nextSort({ columnId: 'owner', direction: 'desc' }, 'team')).toEqual({
			columnId: 'team',
			direction: 'asc'
		});
	});

	it('slices and clamps pages, including the empty list', () => {
		const rows = Array.from({ length: 95 }, (_, index) => index);
		expect(pageSlice(rows, 1, 25).rows).toHaveLength(25);
		expect(pageSlice(rows, 4, 25)).toMatchObject({
			page: 4,
			totalPages: 4,
			rangeStart: 76,
			rangeEnd: 95
		});
		expect(pageSlice(rows, 99, 25).page).toBe(4);
		expect(pageSlice(rows, 0, 25).page).toBe(1);
		expect(pageSlice([], 3, 25)).toMatchObject({ rows: [], rangeStart: 0, rangeEnd: 0 });
		expect(clampPage(Number.NaN, 10, 25)).toBe(1);
	});

	it('bounds the virtual window and keeps spacers truthful', () => {
		const rowHeight = 36;
		const total = 10_000;
		const atTop = virtualWindow({ scrollTop: 0, viewportHeight: 480, rowHeight, total });
		expect(atTop.startIndex).toBe(0);
		expect(atTop.renderedCount).toBeLessThanOrEqual(40);
		expect(atTop.topSpacer + atTop.renderedCount * rowHeight + atTop.bottomSpacer).toBe(
			total * rowHeight
		);

		const atBottom = virtualWindow({
			scrollTop: total * rowHeight,
			viewportHeight: 480,
			rowHeight,
			total
		});
		expect(atBottom.endIndex).toBe(total);
		expect(atBottom.topSpacer + atBottom.renderedCount * rowHeight + atBottom.bottomSpacer).toBe(
			total * rowHeight
		);

		const inMiddle = virtualWindow({
			scrollTop: 100_000,
			viewportHeight: 420,
			rowHeight,
			total
		});
		expect(inMiddle.startIndex).toBeGreaterThan(0);
		expect(inMiddle.endIndex).toBeLessThan(total);
		// Unmeasured viewport (jsdom/SSR) falls back instead of mounting nothing.
		const unmeasured = virtualWindow({ scrollTop: 0, viewportHeight: 0, rowHeight, total });
		expect(unmeasured.renderedCount).toBeGreaterThan(0);
		expect(virtualWindow({ scrollTop: 0, viewportHeight: 480, rowHeight, total: 0 })).toMatchObject(
			{
				startIndex: 0,
				endIndex: 0,
				renderedCount: 0
			}
		);
	});

	it('scrolls the minimum amount to reveal a row', () => {
		expect(scrollTopForIndex(0, 50_000, 480, 36, 10_000)).toBe(0);
		expect(scrollTopForIndex(9_999, 0, 480, 36, 10_000)).toBe(10_000 * 36 - 480);
		// Already visible: no movement.
		expect(scrollTopForIndex(100, 100 * 36, 480, 36, 10_000)).toBe(100 * 36);
	});

	it('clamps column widths and toggles selection without mutating', () => {
		expect(clampColumnWidth(10)).toBe(72);
		expect(clampColumnWidth(9999)).toBe(400);
		expect(clampColumnWidth(150.4)).toBe(150);
		expect(clampColumnWidth(Number.NaN)).toBe(72);
		expect(clampColumnWidth(500, 100, 300)).toBe(300);

		const selected = new Set(['work-00001']);
		const added = toggleSelectedId(selected, 'work-00002');
		expect(selected.has('work-00002')).toBe(false);
		expect([...added].sort()).toEqual(['work-00001', 'work-00002']);
		expect(toggleSelectedId(added, 'work-00001').has('work-00001')).toBe(false);
	});
});

describe('data-grid demo page', () => {
	beforeEach(() => {
		// Bits popover/slider layers observe sizes; jsdom has no
		// ResizeObserver, so stub the no-op surface they actually call.
		vi.stubGlobal(
			'ResizeObserver',
			class {
				observe(): void {}
				unobserve(): void {}
				disconnect(): void {}
			}
		);
	});

	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it('shows the mode switch first and mounts a bounded virtual window', () => {
		const { container } = render(DataGridRoute);
		expect(screen.getByRole('heading', { name: 'Data grid', level: 1 })).toBeTruthy();
		// Shared ComponentPageHeader: no page-local heading block, no
		// redundant Index link, and no component-pages nav of its own
		// (the layout owns the persistent nav).
		expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
		expect(screen.queryByRole('navigation', { name: 'Component pages' })).toBeNull();
		expect(screen.queryByRole('link', { name: 'Index' })).toBeNull();
		expect(screen.getByText(/10,000 of 10,000 records shown/)).toBeTruthy();

		const scrolling = screen.getByRole('radio', { name: 'Scrolling' });
		const grid = screen.getByRole('grid', { name: 'Work records' });
		// The mode switch sits above the grid in DOM order.
		expect(scrolling.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		expect(scrolling.getAttribute('aria-checked')).toBe('true');

		expect(grid.getAttribute('aria-rowcount')).toBe('10001');
		expect(grid.getAttribute('aria-colcount')).toBe('9');
		const scroller = container.querySelector<HTMLElement>('[data-grid-scroller]');
		expect(scroller?.dataset.totalRows).toBe('10000');
		const rendered = Number(scroller?.dataset.renderedRows);
		expect(rendered).toBeGreaterThan(0);
		expect(rendered).toBeLessThanOrEqual(40);
		expect(mountedRowIds(container)).toHaveLength(rendered);

		// Exactly one cell is the Tab stop.
		const stops = [...container.querySelectorAll<HTMLElement>('[data-grid-cell][tabindex="0"]')];
		expect(stops).toHaveLength(1);
		expect(stops[0].dataset.gridCell).toBe('work-00001:0');
	});

	it('sorts by column header with aria-sort state', async () => {
		const { container } = render(DataGridRoute);
		const records = RECORDS;
		const expectedFirst = sortRows(records, OWNER_COLUMN, 'asc')[0];

		await fireEvent.click(screen.getByRole('button', { name: /Sort by Owner/ }));
		const ownerHeaderAsc = screen.getByRole('columnheader', { name: /Owner/ });
		expect(ownerHeaderAsc.getAttribute('aria-sort')).toBe('ascending');
		expect(mountedRowIds(container)[0]).toBe(expectedFirst.id);
		expect(screen.getByText(/sorted by Owner ascending/)).toBeTruthy();

		await fireEvent.click(screen.getByRole('button', { name: /Sort by Owner/ }));
		const ownerHeaderDesc = screen.getByRole('columnheader', { name: /Owner/ });
		expect(ownerHeaderDesc.getAttribute('aria-sort')).toBe('descending');
		const expectedLast = sortRows(records, OWNER_COLUMN, 'desc')[0];
		expect(mountedRowIds(container)[0]).toBe(expectedLast.id);
	}, 20_000);

	it('filters by search and status with a live result count', async () => {
		render(DataGridRoute);
		const records = RECORDS;
		const adaCount = filterWorkRecords(records, 'Ada Birch', 'all').length;
		await fireEvent.input(screen.getByLabelText('Search records'), {
			target: { value: 'Ada Birch' }
		});
		expect(
			screen.getByText(new RegExp(`${adaCount.toLocaleString('en-GB')} of 10,000 records shown`))
		).toBeTruthy();
		expect(screen.getByText(new RegExp(`^${adaCount.toLocaleString('en-GB')} rows`))).toBeTruthy();

		await fireEvent.input(screen.getByLabelText('Search records'), {
			target: { value: '' }
		});
		await pickSelectOption(/Status filter/, 'Blocked');
		const blockedCount = filterWorkRecords(records, '', 'Blocked').length;
		expect(
			screen.getByText(
				new RegExp(`${blockedCount.toLocaleString('en-GB')} of 10,000 records shown`)
			)
		).toBeTruthy();
	}, 20_000);

	it('shows an empty state when nothing matches', async () => {
		render(DataGridRoute);
		await fireEvent.input(screen.getByLabelText('Search records'), {
			target: { value: 'no-such-person-zzz' }
		});
		expect(screen.getByText('No rows match the current filters.')).toBeTruthy();
		expect(screen.getByRole('grid', { name: 'Work records' }).getAttribute('aria-rowcount')).toBe(
			'1'
		);
	});

	it('moves between cells with the keyboard and keeps focus on the target cell', async () => {
		const { container } = render(DataGridRoute);
		const firstCell = cell(container, 'work-00001', 0);
		firstCell.focus();
		expect(document.activeElement).toBe(firstCell);

		await fireEvent.keyDown(firstCell, { key: 'ArrowDown' });
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(cell(container, 'work-00002', 0));
		});

		await fireEvent.keyDown(cell(container, 'work-00002', 0), { key: 'ArrowRight' });
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(cell(container, 'work-00002', 1));
		});

		await fireEvent.keyDown(cell(container, 'work-00002', 1), { key: 'ArrowLeft' });
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(cell(container, 'work-00002', 0));
		});

		// Space on the selection cell selects the row.
		await fireEvent.keyDown(cell(container, 'work-00002', 0), { key: ' ' });
		expect(cell(container, 'work-00002', 0).closest('tr')?.getAttribute('aria-selected')).toBe(
			'true'
		);
		expect(screen.getByText('1 selected')).toBeTruthy();
	});

	it('jumps to the last row with Ctrl+End and keeps mounted rows bounded', async () => {
		const { container } = render(DataGridRoute);
		const firstCell = cell(container, 'work-00001', 1);
		firstCell.focus();
		await fireEvent.keyDown(firstCell, { key: 'End', ctrlKey: true });
		await vi.waitFor(() => {
			expect(document.activeElement).toBe(cell(container, 'work-10000', 1));
		});
		const lastRow = container.querySelector<HTMLElement>('[data-grid-row="work-10000"]');
		expect(lastRow?.getAttribute('aria-rowindex')).toBe('10001');
		expect(mountedRowIds(container).length).toBeLessThanOrEqual(40);
		expect(mountedRowIds(container)).toContain('work-10000');
	});

	it('keeps selection stable across sort and filter changes', async () => {
		const { container } = render(DataGridRoute);
		const firstCell = cell(container, 'work-00001', 0);
		await fireEvent.click(within(firstCell).getByRole('checkbox', { name: /Select/ }));
		expect(screen.getByText('1 selected')).toBeTruthy();

		// Sorting does not move the selection onto a different row.
		await fireEvent.click(screen.getByRole('button', { name: /Sort by Due/ }));
		expect(screen.getByText('1 selected')).toBeTruthy();

		// Filtering the row out keeps the selection; clearing brings it back checked.
		await fireEvent.input(screen.getByLabelText('Search records'), {
			target: { value: 'Ada Birch' }
		});
		expect(screen.getByText('1 selected')).toBeTruthy();
		await fireEvent.input(screen.getByLabelText('Search records'), {
			target: { value: '' }
		});
		// Sorting by Id brings the selected row back to the top of the window.
		await fireEvent.click(screen.getByRole('button', { name: /Sort by Id/ }));
		const restored = container.querySelector<HTMLElement>('[data-grid-row="work-00001"]');
		expect(restored?.getAttribute('aria-selected')).toBe('true');
		const checkbox = within(restored as HTMLElement).getByRole('checkbox', { name: /Select/ });
		expect(checkbox.getAttribute('aria-checked')).toBe('true');

		await fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
		expect(screen.queryByText('1 selected')).toBeNull();
	}, 20_000);

	it('pages with the pagination controls and rows-per-page select', async () => {
		const { container } = render(DataGridRoute);
		await fireEvent.click(screen.getByRole('radio', { name: 'Paged' }));
		expect(mountedRowIds(container)).toHaveLength(25);
		expect(screen.getByText('Rows 1–25 of 10,000')).toBeTruthy();

		await fireEvent.click(screen.getByRole('button', { name: 'Go to next page' }));
		expect(mountedRowIds(container)[0]).toBe('work-00026');
		expect(
			container
				.querySelector<HTMLElement>('[data-grid-row="work-00026"]')
				?.getAttribute('aria-rowindex')
		).toBe('27');
		expect(screen.getByText('Rows 26–50 of 10,000')).toBeTruthy();

		await pickSelectOption(/Rows per page/, '10');
		expect(mountedRowIds(container)).toHaveLength(10);
	});

	it('keeps exactly one tab stop on the new page after paging, without stealing control focus', async () => {
		const { container } = render(DataGridRoute);
		await fireEvent.click(screen.getByRole('radio', { name: 'Paged' }));
		const firstCell = cell(container, 'work-00001', 0);
		firstCell.focus();
		expect(document.activeElement).toBe(firstCell);

		const nextPage = screen.getByRole('button', { name: 'Go to next page' });
		nextPage.focus();
		await fireEvent.click(nextPage);
		await vi.waitFor(() => {
			expect(mountedRowIds(container)[0]).toBe('work-00026');
		});
		// The roving tab stop moved with the page: exactly one, on its
		// first row, so Tab can re-enter the grid here.
		const stops = [...container.querySelectorAll<HTMLElement>('[data-grid-cell][tabindex="0"]')];
		expect(stops).toHaveLength(1);
		expect(stops[0].dataset.gridCell).toBe('work-00026:0');
		// Focus stayed on the pagination control: sync never steals it.
		expect(document.activeElement).toBe(nextPage);
	}, 20_000);

	it('restores focus to the new tab stop when virtual scrolling unmounts the focused row', async () => {
		const { container } = render(DataGridRoute);
		const scroller = container.querySelector<HTMLElement>('[data-grid-scroller]');
		expect(scroller).toBeTruthy();
		const firstCell = cell(container, 'work-00001', 0);
		firstCell.focus();
		expect(document.activeElement).toBe(firstCell);

		// Pointer/wheel scrolling far down unmounts row 1 entirely.
		scroller!.scrollTop = 36 * 60;
		await fireEvent.scroll(scroller!);
		await vi.waitFor(() => {
			const stops = [...container.querySelectorAll<HTMLElement>('[data-grid-cell][tabindex="0"]')];
			expect(stops).toHaveLength(1);
			expect(mountedRowIds(container)).not.toContain('work-00001');
			// Focus was inside the grid and its cell unmounted: it lands
			// on the new tab stop instead of being stranded on <body>.
			expect(document.activeElement).toBe(stops[0]);
		});
	}, 20_000);

	it('keeps a tab stop after density and filter changes', async () => {
		const { container } = render(DataGridRoute);
		cell(container, 'work-00001', 0).focus();
		// Density change re-windows the virtual grid under a focused cell.
		await fireEvent.click(screen.getByRole('switch', { name: 'Compact rows' }));
		await vi.waitFor(() => {
			const stops = [...container.querySelectorAll<HTMLElement>('[data-grid-cell][tabindex="0"]')];
			expect(stops).toHaveLength(1);
		});
		// Filtering to a subset re-anchors the tab stop inside it.
		await fireEvent.input(screen.getByLabelText('Search records'), {
			target: { value: 'Ada Birch' }
		});
		await vi.waitFor(() => {
			const stops = [...container.querySelectorAll<HTMLElement>('[data-grid-cell][tabindex="0"]')];
			expect(stops).toHaveLength(1);
			expect(stops[0].dataset.gridCell).toMatch(/^work-/);
		});
		await fireEvent.input(screen.getByLabelText('Search records'), {
			target: { value: 'no-such-person-zzz' }
		});
		expect(container.querySelectorAll('[data-grid-cell][tabindex="0"]')).toHaveLength(0);
	}, 20_000);

	it('hides and resizes columns from the Columns popover', async () => {
		const { container } = render(DataGridRoute);
		await fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
		const teamCheckbox = await screen.findByRole('checkbox', { name: 'Show Team column' });
		expect(teamCheckbox.getAttribute('aria-checked')).toBe('true');
		await fireEvent.click(teamCheckbox);
		expect(screen.queryByRole('columnheader', { name: /Team/ })).toBeNull();
		expect(screen.getByRole('grid', { name: 'Work records' }).getAttribute('aria-colcount')).toBe(
			'8'
		);

		const slider = screen.getByRole('slider', { name: 'Owner column width' });
		expect(slider.getAttribute('aria-valuenow')).toBe('150');
		await fireEvent.keyDown(slider, { key: 'ArrowRight' });
		expect(screen.getByText('152px')).toBeTruthy();
		expect(container.querySelector('colgroup')).toBeTruthy();
	});

	it('switches row density', async () => {
		const { container } = render(DataGridRoute);
		const firstRow = () => container.querySelector<HTMLElement>('[data-grid-row="work-00001"]');
		expect(firstRow()?.style.height).toBe('36px');
		await fireEvent.click(screen.getByRole('switch', { name: 'Compact rows' }));
		expect(firstRow()?.style.height).toBe('48px');
	});

	it('does not fetch or store anything', async () => {
		const fetchFn = vi.fn(async () => {
			throw new Error('data grid must not fetch');
		});
		vi.stubGlobal('fetch', fetchFn);
		render(DataGridRoute);
		await fireEvent.click(screen.getByRole('button', { name: /Sort by Owner/ }));
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it('has no axe violations', async () => {
		const { container } = render(DataGridRoute);
		expect((await axe(container)).violations).toEqual([]);
	});
});
