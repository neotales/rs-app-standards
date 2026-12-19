# Data grid (local component)

A reusable, typed data grid for Vael\* and Kardenhaus SvelteKit `ui/` apps.
This is an internal, copy-in component — not a published package. Copy
`DataGrid.svelte` and `data-grid.ts` into the consuming app and keep the
controls on the shadcn-svelte primitives already there (`Table`,
`Pagination`, `Checkbox`, `Popover`, `Select`, `Slider`, `Button`).
The demo lives at `/components/data-grid` in this app.

## Usage

```svelte
<DataGrid
	label="Work records"
	columns={COLUMNS}
	rows={filteredRows}
	getRowId={(row) => row.id}
	rowLabel={(row) => `${row.title}, ${row.owner}`}
	bind:mode
	bind:density
	bind:selectedIds
/>
```

Ownership split, deliberately small:

- The **caller** owns the data: fetching or generating rows, filtering
  (search text, status pickers), loading/error states before rows exist,
  and any server round-trips. Pass already-filtered rows in `rows`.
- The **grid** owns presentation state: sorting (one column, toggled by
  its header button), paging or virtual scrolling, column widths and
  visibility, the active cell, and selection.
- Selection is a `Set<string>` of row ids from `getRowId`. Because it is
  keyed by identity rather than position, it survives sorting,
  filtering, paging, and scrolling unchanged.

## Modes

Both modes render the same rows, counts, and keyboard behaviour; they
differ only in how many rows are mounted.

- **Scrolling (`virtual`)** mounts a bounded window: the rows visible in
  the 420px scroller plus `DATA_GRID_OVERSCAN` (8) on each side — roughly
  30 rows — with spacer rows above and below standing in for the rest of
  the list. The scroller height is the full list height, so the scrollbar
  stays truthful over 10,000 rows.
- **Paged (`paged`)** mounts exactly one page (10/25/50/100, default 25)
  with shadcn-svelte `Pagination` controls. This is also the simpler
  fallback for assistive technology: a short, complete page with real
  page navigation instead of a windowed slice.

`aria-rowcount`, `aria-rowindex`, `aria-colcount`, and `aria-colindex`
always describe the full filtered list, never just the mounted slice.

## Keyboard

Cells use a roving tabindex: exactly one cell is a Tab stop.

| Key                            | Action                                    |
| ------------------------------ | ----------------------------------------- |
| Arrow keys                     | Move the active cell                      |
| `Home` / `End`                 | First / last cell in the row              |
| `Ctrl+Home` / `Ctrl+End`       | First / last row                          |
| `PageUp` / `PageDown`          | Jump by a page (or a viewport, scrolling) |
| `Space` / `Enter` (first cell) | Toggle selection of the active row        |

Moving the active cell scrolls it into view and moves focus to the same
cell in the newly mounted window, so focus is never stranded on an
unmounted row. Header buttons sort; the `aria-sort` state lives on the
column header.

## Columns and density

The Columns popover (in the grid toolbar) shows or hides each column —
hiding is refused for the last visible column — and sets each column
width with a slider clamped to the column's min/max (72–400px unless the
column definition overrides). Widths apply through a `<colgroup>` with
`table-fixed`; the grid scrolls horizontally inside its own container on
narrow screens so the page never overflows.

`density="compact"` (default) uses 36px rows; `"comfortable"` uses 48px.
The row heights in `data-grid.ts` match the rendered cell padding, which
is what makes the virtual spacer maths exact.

## Data helpers (`data-grid.ts`)

Pure, DOM-free functions: `createWorkRecords` (deterministic seeded
sample data), `filterWorkRecords`, `sortRows` (stable), `nextSort`,
`pageSlice`/`clampPage`, `virtualWindow`/`scrollTopForIndex`,
`clampColumnWidth`, and `toggleSelectedId`. They are exported for tests
and for callers that need the same maths outside the component.

## States

- `loading` renders a single “Loading records…” row with `aria-busy`.
- An empty row list renders `emptyMessage` (default: “No rows match the
  current filters.”).
- Fetch errors are the caller's concern: pass no rows and keep `loading`
  off, or render the error outside the grid.
