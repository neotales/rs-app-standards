/**
 * Sample notebook entries for the Lists & dialogs component page.
 *
 * The entries are fixed sample data shipped with the page — they are
 * never fetched, stored, or sent anywhere. Filtering, sorting, status
 * changes, deletion, and reset all operate on an in-memory copy owned
 * by the route, so the sample index behaves like a working page while
 * leaving no trace in browser storage, logs, or the network.
 */

/** Filing status of one sample entry. */
export type EntryStatus = 'draft' | 'ready' | 'filed';

/** Status filter tab on the Lists & dialogs page (`all` shows every entry). */
export type EntryTab = 'all' | EntryStatus;

/** One row of the sample notebook index. */
export interface SampleEntry {
	/** Stable sample id (never a user value). */
	id: string;
	/** Entry title shown in the index. */
	title: string;
	/** Contributor name shown beside the avatar fallback. */
	author: string;
	/** Where the entry was written. */
	place: string;
	/** Notebook category label. */
	category: string;
	/** Current filing status. */
	status: EntryStatus;
	/** ISO date used for sorting. */
	updatedIso: string;
	/** Human-readable updated date shown in the index. */
	updatedLabel: string;
	/** One-sentence summary shown in the detail sheet. */
	summary: string;
}

/** Plain-language label for each filing status. */
export const ENTRY_STATUS_LABELS: Record<EntryStatus, string> = {
	draft: 'Draft',
	ready: 'Ready to file',
	filed: 'Filed'
};

/** Columns the index table can sort by. */
export type EntrySortKey = 'title' | 'place' | 'updated';

/** Sort direction for the index table. */
export type EntrySortDirection = 'asc' | 'desc';

const SAMPLE_ENTRIES: readonly SampleEntry[] = [
	{
		id: 'harbour-light',
		title: 'Harbour light at dusk',
		author: 'Maya Chen',
		place: 'North pier',
		category: 'Field note',
		status: 'draft',
		updatedIso: '2026-12-17',
		updatedLabel: '17 Dec 2026',
		summary: 'The lamp came on before the boats settled; three gulls stood on the rail.'
	},
	{
		id: 'orchard-path',
		title: 'Orchard path after rain',
		author: 'Tom Okafor',
		place: 'Lower orchard',
		category: 'Field note',
		status: 'ready',
		updatedIso: '2026-12-14',
		updatedLabel: '14 Dec 2026',
		summary: 'Fallen apples along the fence line, and the gate latch still stiff with rust.'
	},
	{
		id: 'reading-room',
		title: 'Reading room, second visit',
		author: 'Ruth Alvarez',
		place: 'Central library',
		category: 'Reading',
		status: 'filed',
		updatedIso: '2026-12-09',
		updatedLabel: '9 Dec 2026',
		summary: 'Finished the atlas of night trains; notes on the margin sketches are filed.'
	},
	{
		id: 'market-morning',
		title: 'Market morning',
		author: 'Sam Patel',
		place: 'Old market square',
		category: 'Sketch',
		status: 'draft',
		updatedIso: '2026-12-05',
		updatedLabel: '5 Dec 2026',
		summary: 'Stalls opening in order of shade; the spice stall always first, the books last.'
	},
	{
		id: 'hill-path',
		title: 'Hill path above the harbour',
		author: 'June Park',
		place: 'Hills above the harbour',
		category: 'Field note',
		status: 'ready',
		updatedIso: '2026-11-28',
		updatedLabel: '28 Nov 2026',
		summary: 'Wind from the west, grass flattened in bands; the shortcut cairn has moved.'
	},
	{
		id: 'greenhouse',
		title: 'Greenhouse labels',
		author: 'Alex Novak',
		place: 'Glasshouse row',
		category: 'Meeting notes',
		status: 'filed',
		updatedIso: '2026-11-19',
		updatedLabel: '19 Nov 2026',
		summary: 'Agreed the winter labels stay handwritten until the new cards arrive in spring.'
	},
	{
		id: 'ferry-queue',
		title: 'Ferry queue notes',
		author: 'Maya Chen',
		place: 'South terminal',
		category: 'Field note',
		status: 'filed',
		updatedIso: '2026-11-11',
		updatedLabel: '11 Nov 2026',
		summary: 'Everyone knew the wind would hold the boat; nobody left the queue early.'
	},
	{
		id: 'workshop-shelf',
		title: 'Workshop shelf, winter list',
		author: 'Tom Okafor',
		place: 'Workshop',
		category: 'Reading',
		status: 'draft',
		updatedIso: '2026-11-03',
		updatedLabel: '3 Nov 2026',
		summary: 'A short list of repairs for the long evenings: hinge, drawer runner, lamp shade.'
	}
];

/** A fresh in-memory copy of the sample index (reset restores this). */
export function sampleEntries(): SampleEntry[] {
	return SAMPLE_ENTRIES.map((entry) => ({ ...entry }));
}

/**
 * Entries matching one status tab and a case-insensitive search over
 * title, author, place, and category. An empty query matches all.
 */
export function filterEntries(
	entries: readonly SampleEntry[],
	query: string,
	tab: EntryTab
): SampleEntry[] {
	const needle = query.trim().toLowerCase();
	return entries.filter((entry) => {
		if (tab !== 'all' && entry.status !== tab) return false;
		if (needle === '') return true;
		const haystack =
			`${entry.title} ${entry.author} ${entry.place} ${entry.category}`.toLowerCase();
		return haystack.includes(needle);
	});
}

/** A sorted copy of `entries` (the input order is never mutated). */
export function sortEntries(
	entries: readonly SampleEntry[],
	key: EntrySortKey,
	direction: EntrySortDirection
): SampleEntry[] {
	const factor = direction === 'asc' ? 1 : -1;
	return [...entries].sort((a, b) => {
		const result =
			key === 'updated' ? a.updatedIso.localeCompare(b.updatedIso) : a[key].localeCompare(b[key]);
		return result * factor || a.title.localeCompare(b.title);
	});
}
