/**
 * Pure logic for the reusable data grid: deterministic sample records,
 * filtering, stable sorting, pagination, virtual-window arithmetic, and
 * selection helpers. Everything here is DOM-free so it can be unit-tested
 * without a browser and reused by any Vael* or Kardenhaus `ui/` app that
 * copies this local component in (see README.md in this folder).
 */

/** Display mode: windowed scrolling, or one page of rows at a time. */
export type DataGridMode = 'virtual' | 'paged';

/** Row density. `compact` default keeps dense work lists scannable. */
export type DataGridDensity = 'compact' | 'comfortable';

/** Sort direction for a column header. */
export type SortDirection = 'asc' | 'desc';

/**
 * Row height in CSS pixels per density. The grid component renders cells
 * with matching vertical padding (compact `p-2`, comfortable `py-3.5` on a
 * `text-sm` line), so these heights are the real rendered heights the
 * virtual window maths relies on.
 */
export const DATA_GRID_ROW_HEIGHTS: Readonly<Record<DataGridDensity, number>> = {
	compact: 36,
	comfortable: 48
};

/** Extra rows rendered beyond each edge of the viewport in virtual mode. */
export const DATA_GRID_OVERSCAN = 8;

/** Viewport height assumed before the scroller is measured (jsdom, SSR). */
export const DATA_GRID_FALLBACK_VIEWPORT_HEIGHT = 480;

/** Column width bounds enforced by the column-width controls. */
export const DATA_GRID_MIN_COLUMN_WIDTH = 72;
export const DATA_GRID_MAX_COLUMN_WIDTH = 400;

/**
 * A typed grid column. `value` is the sortable/searchable raw value;
 * `format` only changes what is displayed (for example `42` as `42%`).
 */
export interface DataGridColumn<Row> {
	/** Stable column id, also the key in width/visibility state. */
	id: string;
	/** Visible header text and the basis of its accessible name. */
	header: string;
	/** Raw value used for sorting and for default display. */
	value: (row: Row) => string | number;
	/** Optional display formatter; sorting still uses `value`. */
	format?: (row: Row) => string;
	/** Whether the header offers sorting. Defaults to true. */
	sortable?: boolean;
	/** Initial width in CSS pixels. */
	width: number;
	/** Minimum width in CSS pixels. Defaults to {@link DATA_GRID_MIN_COLUMN_WIDTH}. */
	minWidth?: number;
	/** Maximum width in CSS pixels. Defaults to {@link DATA_GRID_MAX_COLUMN_WIDTH}. */
	maxWidth?: number;
	/** Cell text alignment. Defaults to `left`. */
	align?: 'left' | 'right' | 'center';
}

/** Active sort: one column plus a direction, or none (input order). */
export interface DataGridSort {
	columnId: string;
	direction: SortDirection;
}

/** One work record in the deterministic sample set. */
export interface WorkRecord {
	/** Stable unique id, e.g. `work-00412`. Selection keys off this. */
	id: string;
	title: string;
	owner: string;
	team: string;
	status: WorkRecordStatus;
	priority: WorkRecordPriority;
	/** ISO date (`yyyy-mm-dd`) the work is due. */
	due: string;
	/** Completion percentage, an integer from 0 to 100. */
	progress: number;
}

export type WorkRecordStatus = 'Open' | 'In progress' | 'Blocked' | 'Done';
export type WorkRecordPriority = 'Low' | 'Normal' | 'High' | 'Urgent';

/** Status filter values offered by the demo toolbar. */
export const WORK_RECORD_STATUSES: readonly WorkRecordStatus[] = [
	'Open',
	'In progress',
	'Blocked',
	'Done'
];

const WORK_TEAMS: readonly string[] = [
	'Platform',
	'Workspace',
	'Data',
	'Design systems',
	'Console',
	'Docs'
];

const WORK_OWNERS: readonly string[] = [
	'Ada Birch',
	'Ben Calder',
	'Cleo Duffy',
	'Dan Mercer',
	'Elena Ruiz',
	'Finn Okafor',
	'Grete Lind',
	'Hugo Marek',
	'Ines Duarte',
	'Jonas Feld',
	'Kira Solberg',
	'Liam Hart',
	'Mara Voss',
	'Nils Berger',
	'Ola Nyman',
	'Priya Shah',
	'Quinn Doyle',
	'Ruth Adler',
	'Soren Holm',
	'Tara Weiss'
];

const WORK_TITLES: readonly string[] = [
	'Review import queue',
	'Fix date picker overflow',
	'Write release notes',
	'Audit empty states',
	'Renew certificate inventory',
	'Check grid keyboard order',
	'Label chart legends',
	'Trim oversized bundles',
	'Plan migration rehearsal',
	'Summarise support themes',
	'Verify offline reload',
	'Chase blocked vendor reply',
	'Port table findings',
	'Polish narrow layout',
	'Count stale work items',
	'Draft onboarding steps',
	'Test forced-colours pass',
	'Close duplicate reports',
	'Measure first paint',
	'Archive finished sprint'
];

/**
 * Mulberry32 PRNG. The sample set must be byte-identical on every load
 * (server prerender and client hydration included), so generation uses a
 * seeded PRNG rather than `Math.random`.
 */
function mulberry32(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Format a UTC date as `yyyy-mm-dd` without locale surprises. */
function isoDateUtc(year: number, monthIndex: number, day: number): string {
	const date = new Date(Date.UTC(year, monthIndex, day));
	const month = `${date.getUTCMonth() + 1}`.padStart(2, '0');
	const dateOfMonth = `${date.getUTCDate()}`.padStart(2, '0');
	return `${date.getUTCFullYear()}-${month}-${dateOfMonth}`;
}

/**
 * Build `count` deterministic synthetic work records (default 10,000).
 * The same seed always yields the same records in the same order.
 */
export function createWorkRecords(count = 10_000, seed = 0xc0ffee): WorkRecord[] {
	const random = mulberry32(seed);
	const records: WorkRecord[] = [];
	for (let index = 0; index < count; index += 1) {
		const roll = random();
		const status: WorkRecordStatus =
			roll < 0.34 ? 'Open' : roll < 0.58 ? 'In progress' : roll < 0.74 ? 'Blocked' : 'Done';
		const priorityRoll = random();
		const priority: WorkRecordPriority =
			priorityRoll < 0.18
				? 'Low'
				: priorityRoll < 0.62
					? 'Normal'
					: priorityRoll < 0.87
						? 'High'
						: 'Urgent';
		const dueDayOffset = Math.floor(random() * 365);
		const due = isoDateUtc(2026, 0, 5 + dueDayOffset);
		records.push({
			id: `work-${`${index + 1}`.padStart(5, '0')}`,
			title: WORK_TITLES[Math.floor(random() * WORK_TITLES.length)],
			owner: WORK_OWNERS[Math.floor(random() * WORK_OWNERS.length)],
			team: WORK_TEAMS[Math.floor(random() * WORK_TEAMS.length)],
			status,
			priority,
			due,
			progress: Math.floor(random() * 101)
		});
	}
	return records;
}

/**
 * Filter records by a case-insensitive search over id, title, owner, and
 * team, optionally restricted to one status. An empty query matches all.
 */
export function filterWorkRecords(
	records: readonly WorkRecord[],
	query: string,
	status: WorkRecordStatus | 'all'
): WorkRecord[] {
	const needle = query.trim().toLowerCase();
	return records.filter((record) => {
		if (status !== 'all' && record.status !== status) return false;
		if (needle === '') return true;
		const haystack = `${record.id} ${record.title} ${record.owner} ${record.team}`.toLowerCase();
		return haystack.includes(needle);
	});
}

/** Compare two raw cell values: numbers numerically, everything else as text. */
export function compareCellValues(a: string | number, b: string | number): number {
	if (typeof a === 'number' && typeof b === 'number') return a - b;
	return `${a}`.localeCompare(`${b}`);
}

/**
 * Stably sort rows by one column. Array sorting in modern engines is
 * stable, so rows that compare equal keep their input order — selection
 * and relative order do not shuffle when the user reverses direction.
 */
export function sortRows<Row>(
	rows: readonly Row[],
	column: DataGridColumn<Row>,
	direction: SortDirection
): Row[] {
	const factor = direction === 'asc' ? 1 : -1;
	return [...rows].sort((a, b) => factor * compareCellValues(column.value(a), column.value(b)));
}

/**
 * Next sort after a header activation: a new column starts ascending;
 * activating the active column toggles its direction.
 */
export function nextSort(current: DataGridSort | null, columnId: string): DataGridSort {
	if (current !== null && current.columnId === columnId) {
		return { columnId, direction: current.direction === 'asc' ? 'desc' : 'asc' };
	}
	return { columnId, direction: 'asc' };
}

/** Clamp a 1-based page number into the valid range for `total` rows. */
export function clampPage(page: number, total: number, perPage: number): number {
	const totalPages = Math.max(1, Math.ceil(total / perPage));
	if (!Number.isFinite(page)) return 1;
	return Math.min(Math.max(1, Math.floor(page)), totalPages);
}

/** Result of slicing one page out of a row list. */
export interface PageSlice<Row> {
	rows: Row[];
	/** Effective 1-based page after clamping into range. */
	page: number;
	totalPages: number;
	/** 1-based index of the first shown row, or 0 when the slice is empty. */
	rangeStart: number;
	/** 1-based index of the last shown row, or 0 when the slice is empty. */
	rangeEnd: number;
}

/** Slice `rows` into one page, clamping the requested page into range. */
export function pageSlice<Row>(
	rows: readonly Row[],
	page: number,
	perPage: number
): PageSlice<Row> {
	const effectivePerPage = Math.max(1, Math.floor(perPage));
	const totalPages = Math.max(1, Math.ceil(rows.length / effectivePerPage));
	const effectivePage = clampPage(page, rows.length, effectivePerPage);
	const start = (effectivePage - 1) * effectivePerPage;
	const slice = rows.slice(start, start + effectivePerPage);
	return {
		rows: slice,
		page: effectivePage,
		totalPages,
		rangeStart: slice.length === 0 ? 0 : start + 1,
		rangeEnd: slice.length === 0 ? 0 : start + slice.length
	};
}

/** Input describing the virtual scroller's current geometry. */
export interface VirtualWindowInput {
	scrollTop: number;
	/** Measured viewport height; non-positive values use the fallback. */
	viewportHeight: number;
	rowHeight: number;
	total: number;
	/** Rows kept mounted beyond each viewport edge. Defaults to {@link DATA_GRID_OVERSCAN}. */
	overscan?: number;
}

/** The slice of rows to mount, plus spacer heights replacing the rest. */
export interface VirtualWindow {
	/** Index of the first mounted row (inclusive). */
	startIndex: number;
	/** Index past the last mounted row (exclusive). */
	endIndex: number;
	/** Mounted row count; bounded by viewport size plus overscan. */
	renderedCount: number;
	/** Pixel height of the spacer above the mounted rows. */
	topSpacer: number;
	/** Pixel height of the spacer below the mounted rows. */
	bottomSpacer: number;
}

/**
 * Compute the bounded window of rows to mount for a scroll position.
 * `topSpacer + renderedCount * rowHeight + bottomSpacer` always equals
 * `total * rowHeight`, so the scrollbar tells the truth about the full
 * list while only a viewport-plus-overscan slice is in the DOM.
 */
export function virtualWindow(input: VirtualWindowInput): VirtualWindow {
	const { scrollTop, rowHeight, total } = input;
	const overscan = input.overscan ?? DATA_GRID_OVERSCAN;
	const viewportHeight =
		input.viewportHeight > 0 ? input.viewportHeight : DATA_GRID_FALLBACK_VIEWPORT_HEIGHT;
	const safeTotal = Math.max(0, Math.floor(total));
	const safeRowHeight = Math.max(1, rowHeight);
	const maxScrollTop = Math.max(0, safeTotal * safeRowHeight - viewportHeight);
	const clampedScrollTop = Math.min(Math.max(0, scrollTop), maxScrollTop);
	const firstVisible = Math.floor(clampedScrollTop / safeRowHeight);
	const pastLastVisible = Math.ceil((clampedScrollTop + viewportHeight) / safeRowHeight);
	const startIndex = Math.max(0, firstVisible - overscan);
	const endIndex = Math.min(safeTotal, pastLastVisible + overscan);
	return {
		startIndex,
		endIndex,
		renderedCount: Math.max(0, endIndex - startIndex),
		topSpacer: startIndex * safeRowHeight,
		bottomSpacer: Math.max(0, safeTotal - endIndex) * safeRowHeight
	};
}

/**
 * Scroll offset that brings `index` into view inside the virtual
 * scroller, scrolling as little as possible. Used to keep the focused
 * row mounted and visible after keyboard navigation.
 */
export function scrollTopForIndex(
	index: number,
	currentScrollTop: number,
	viewportHeight: number,
	rowHeight: number,
	total: number
): number {
	const viewport = viewportHeight > 0 ? viewportHeight : DATA_GRID_FALLBACK_VIEWPORT_HEIGHT;
	const rowTop = index * rowHeight;
	const rowBottom = rowTop + rowHeight;
	const maxScrollTop = Math.max(0, total * rowHeight - viewport);
	if (rowTop < currentScrollTop) return Math.min(rowTop, maxScrollTop);
	if (rowBottom > currentScrollTop + viewport) {
		return Math.min(rowBottom - viewport, maxScrollTop);
	}
	return Math.min(Math.max(0, currentScrollTop), maxScrollTop);
}

/** Clamp a requested column width into the column's min/max bounds. */
export function clampColumnWidth(
	width: number,
	minWidth: number = DATA_GRID_MIN_COLUMN_WIDTH,
	maxWidth: number = DATA_GRID_MAX_COLUMN_WIDTH
): number {
	if (!Number.isFinite(width)) return minWidth;
	return Math.round(Math.min(Math.max(width, minWidth), maxWidth));
}

/**
 * Return a new selection set with `id` toggled. Selection is keyed by row
 * id, never by position, so it survives sorting, filtering, paging, and
 * virtual scrolling without pointing at the wrong row.
 */
export function toggleSelectedId(selected: ReadonlySet<string>, id: string): Set<string> {
	const next = new Set(selected);
	if (next.has(id)) {
		next.delete(id);
	} else {
		next.add(id);
	}
	return next;
}

/** Format a row count with thousands separators, e.g. `10,000`. */
export function formatRowCount(count: number): string {
	return count.toLocaleString('en-GB');
}
