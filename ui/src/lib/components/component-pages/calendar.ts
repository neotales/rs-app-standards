/**
 * Calendar date logic and synthetic events for the Calendar component page.
 *
 * Dates are handled as local calendar dates (`YYYY-MM-DD` strings built
 * from local date components) and timed events as local wall-clock
 * strings (`YYYY-MM-DDTHH:mm`), never as millisecond offsets from the
 * UTC epoch. Day arithmetic therefore stays correct across DST
 * transitions (23- and 25-hour local days): adding a day rebuilds the
 * calendar date from its components instead of adding 86,400,000 ms to
 * a local `Date`, which would drift by an hour on those days. Counting
 * whole calendar days between two `YYYY-MM-DD` values uses UTC
 * midnights of the components, which have no DST and give exact day
 * counts.
 *
 * Timed events are local wall-clock readings, not instants, with two
 * DST limitations to keep in mind: on a spring-forward day the
 * nonexistent local hour (for example 02:00–02:59 in
 * America/New_York) still occupies its place on the 24-hour wall
 * timeline, and an event spanning the gap reads as one hour longer
 * than it elapsed; on a fall-back day the repeated local hour (for
 * example 01:00–01:59) cannot be told apart — both occurrences map
 * to the same wall-clock segment, and an event spanning the repeat
 * reads as one hour shorter than it elapsed. All-day events are
 * unaffected because calendar dates always exist exactly once.
 *
 * The synthetic calendars and events are sample data anchored to the
 * day the page is opened. They are never fetched, stored, or sent
 * anywhere; add/edit/delete operate on an in-memory copy owned by the
 * route, exactly like the other component pages.
 */

/** How the calendar range is laid out. */
export type CalendarViewMode = 'day' | 'week' | 'two-week' | 'month' | 'agenda';

/** Which day a week row starts on. */
export type WeekStart = 'sunday' | 'monday';

/**
 * Which of the five shared theme chart slots a calendar uses for its
 * accent. The slots are the `--vael-chart-1` … `--vael-chart-5` theme
 * tokens: the same slot resolves to a different colour in every
 * whole theme, so a calendar's accent follows the active theme
 * automatically instead of carrying a fixed colour of its own.
 */
export type ChartSlot = 1 | 2 | 3 | 4 | 5;

/** Display label and slot number for one chart accent choice. */
export interface ChartSlotOption {
	/** Chart slot number (1–5). */
	slot: ChartSlot;
	/** Plain-language label shown in the accent choice. */
	label: string;
}

/**
 * The five accent choices, in slot order. Labels are positional on
 * purpose: slot hues are reassigned by expressive themes (chart-2 is
 * green in most themes but rose in Fantasy Christmas), so naming a
 * slot after one theme's colour would lie in another. The choice is
 * always paired with a live dot in the current theme's colour.
 */
export const CHART_SLOTS: readonly ChartSlotOption[] = [
	{ slot: 1, label: 'Accent 1' },
	{ slot: 2, label: 'Accent 2' },
	{ slot: 3, label: 'Accent 3' },
	{ slot: 4, label: 'Accent 4' },
	{ slot: 5, label: 'Accent 5' }
];

/**
 * Percentage of a calendar's chart colour mixed into the surface
 * colour for event tints. This is a contrast-derived budget, not a
 * taste choice: at 24% the secondary time/location text fell below
 * 4.5:1 on the tint in 42 theme/slot combinations across the 52
 * shipped themes (worst 2.84:1). At 8% every theme/slot keeps both
 * `--vael-text-primary` and `--vael-text-secondary` at or above
 * 4.5:1 on the tint (worst 4.71:1, pinned by an automated regression
 * over all 52 themes × 5 slots in `tests/calendar.test.ts`). Slot
 * identity does not rest on the tint alone: chips also carry a
 * small round accent dot in the full-strength chart colour beside
 * the time (see `eventChip` in CalendarRoute). Chips themselves stay
 * borderless with no edge stroke of any kind (no border, no inset
 * shadow bar), so the dot is the only saturated colour mark. Tinted chips therefore use
 * `--vael-text-secondary`, never the weaker muted token, for their
 * time/location lines.
 */
export const EVENT_TINT_PERCENT = 8;

/** The shared theme token a chart slot resolves through. */
export function chartTokenForSlot(slot: ChartSlot): string {
	return `var(--vael-chart-${slot})`;
}

/** Display label for a chart slot. */
export function chartSlotLabel(slot: ChartSlot): string {
	return CHART_SLOTS.find((option) => option.slot === slot)?.label ?? 'Accent 1';
}

/**
 * Parses a select value (`'1'` … `'5'`) into a chart slot at the UI
 * boundary, returning `null` for anything else instead of casting.
 */
export function parseChartSlot(value: string): ChartSlot | null {
	switch (value) {
		case '1':
			return 1;
		case '2':
			return 2;
		case '3':
			return 3;
		case '4':
			return 4;
		case '5':
			return 5;
		default:
			return null;
	}
}

/** One synthetic calendar whose events can be shown or hidden. */
export interface SampleCalendar {
	/** Stable sample id (never a user value). */
	id: string;
	/** Calendar name shown in the filter list and event form. */
	name: string;
	/** Default chart accent slot; the page keeps its own in-memory choices. */
	accentSlot: ChartSlot;
}

/**
 * One local sample event. Timed events store local wall-clock
 * `YYYY-MM-DDTHH:mm` bounds; all-day events store inclusive
 * `YYYY-MM-DD` bounds (the end date is its last day, unlike the
 * exclusive end used by some calendar formats).
 */
export interface SampleCalendarEvent {
	/** Stable sample id (never a user value). */
	id: string;
	/** Id of the calendar this event belongs to. */
	calendarId: string;
	/** Event title. */
	title: string;
	/** Optional place; may be empty. */
	location: string;
	/** Whether the event spans whole days with no time of day. */
	allDay: boolean;
	/** Timed: local start datetime. All-day: first date (inclusive). */
	start: string;
	/** Timed: local end datetime. All-day: last date (inclusive). */
	end: string;
}

/** Editable form values for adding or editing one event. */
export interface EventDraft {
	/** Calendar the event belongs to. */
	calendarId: string;
	/** Event title as typed. */
	title: string;
	/** Optional place as typed. */
	location: string;
	/** Whether the event is an all-day event. */
	allDay: boolean;
	/** Timed: local `datetime-local` value. All-day: `YYYY-MM-DD` start date. */
	start: string;
	/** Timed: local `datetime-local` value. All-day: inclusive end date. */
	end: string;
}

/** Field keys that can carry a validation error in the event form. */
export type EventField = 'title' | 'calendarId' | 'start' | 'end' | 'location';

/** Validation messages by field; an absent key means the field is valid. */
export type EventFieldErrors = Partial<Record<EventField, string>>;

/** One timed event placed on a single day's timeline. */
export interface TimedPlacement {
	/** The event being placed. */
	event: SampleCalendarEvent;
	/** Wall-clock minutes from local midnight where the segment starts. */
	startMinute: number;
	/** Wall-clock minutes from local midnight where the segment ends. */
	endMinute: number;
	/** Zero-based column inside the event's overlap cluster. */
	column: number;
	/** Number of columns in the event's overlap cluster. */
	columnCount: number;
}

/** Label/value pairs for the view-mode tabs, in display order. */
export const CALENDAR_VIEW_MODES: readonly { id: CalendarViewMode; label: string }[] = [
	{ id: 'day', label: 'Day' },
	{ id: 'week', label: 'Week' },
	{ id: 'two-week', label: '2 Weeks' },
	{ id: 'month', label: 'Month' },
	{ id: 'agenda', label: 'Agenda' }
];

/** Number of days listed in Agenda view, starting at the anchor date. */
export const AGENDA_DAYS = 14;

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DT_RE = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;

function pad2(value: number): string {
	return String(value).padStart(2, '0');
}

function splitYmd(ymd: string): { year: number; month: number; day: number } | null {
	const match = YMD_RE.exec(ymd);
	if (match === null) return null;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	// Round-trip through UTC components so impossible dates such as
	// 2026-02-31 (which the Date constructor would roll into March)
	// are rejected instead of silently rewritten.
	const probe = new Date(Date.UTC(year, month - 1, day));
	if (
		probe.getUTCFullYear() !== year ||
		probe.getUTCMonth() !== month - 1 ||
		probe.getUTCDate() !== day
	) {
		return null;
	}
	return { year, month, day };
}

function utcMillis(ymd: string): number {
	const parts = splitYmd(ymd);
	if (parts === null) return Number.NaN;
	return Date.UTC(parts.year, parts.month - 1, parts.day);
}

/** Local noon for a calendar date (weekday lookups only, DST-proof). */
function localNoon(ymd: string): Date {
	const parts = splitYmd(ymd);
	if (parts === null) return new Date(Number.NaN);
	return new Date(parts.year, parts.month - 1, parts.day, 12);
}

function fmt(ymd: string, options: Intl.DateTimeFormatOptions): string {
	const date = localNoon(ymd);
	if (Number.isNaN(date.getTime())) return ymd;
	return new Intl.DateTimeFormat('en-GB', options).format(date);
}

/** Whether `ymd` is a real calendar date in `YYYY-MM-DD` form. */
export function isValidYmd(ymd: string): boolean {
	return splitYmd(ymd) !== null;
}

/** Today's local calendar date as `YYYY-MM-DD` (local components). */
export function todayYmd(now: Date = new Date()): string {
	return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/**
 * The local calendar date `delta` days after (or before) `ymd`.
 * Rebuilds the date from its components, so DST transitions never
 * shift the result by an hour or a day.
 */
export function addDaysYmd(ymd: string, delta: number): string {
	const parts = splitYmd(ymd);
	if (parts === null) return ymd;
	const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + delta));
	return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(
		shifted.getUTCDate()
	)}`;
}

/** Whole calendar days from `fromYmd` to `toYmd` (negative if backwards). */
export function daysBetweenYmd(fromYmd: string, toYmd: string): number {
	return Math.round((utcMillis(toYmd) - utcMillis(fromYmd)) / 86_400_000);
}

/** The first day of the week containing `ymd` for the given week start. */
export function weekStartYmd(ymd: string, weekStart: WeekStart): string {
	const weekday = localNoon(ymd).getDay();
	const offset = weekStart === 'monday' ? (weekday + 6) % 7 : weekday;
	return addDaysYmd(ymd, -offset);
}

/**
 * The local calendar dates visible for one view. Day is the anchor
 * alone; Week and 2 Weeks are week-aligned; Month is the whole weeks
 * covering the anchor's month (35 or 42 cells); Agenda is `AGENDA_DAYS`
 * days starting at the anchor (week start does not move it).
 */
export function visibleDays(
	anchorYmd: string,
	mode: CalendarViewMode,
	weekStart: WeekStart
): string[] {
	if (!isValidYmd(anchorYmd)) return [];
	if (mode === 'day') return [anchorYmd];
	if (mode === 'agenda') {
		return Array.from({ length: AGENDA_DAYS }, (_, index) => addDaysYmd(anchorYmd, index));
	}
	const start = weekStartYmd(anchorYmd, weekStart);
	if (mode === 'week') {
		return Array.from({ length: 7 }, (_, index) => addDaysYmd(start, index));
	}
	if (mode === 'two-week') {
		return Array.from({ length: 14 }, (_, index) => addDaysYmd(start, index));
	}
	const parts = splitYmd(anchorYmd);
	if (parts === null) return [];
	const firstOfMonth = `${parts.year}-${pad2(parts.month)}-01`;
	const nextMonth = new Date(Date.UTC(parts.year, parts.month, 1));
	const nextMonthFirst = `${nextMonth.getUTCFullYear()}-${pad2(nextMonth.getUTCMonth() + 1)}-01`;
	const lastOfMonth = addDaysYmd(nextMonthFirst, -1);
	const gridStart = weekStartYmd(firstOfMonth, weekStart);
	const gridEnd = addDaysYmd(weekStartYmd(lastOfMonth, weekStart), 6);
	const count = daysBetweenYmd(gridStart, gridEnd) + 1;
	return Array.from({ length: count }, (_, index) => addDaysYmd(gridStart, index));
}

/**
 * The anchor after one prev/next step for the view: a day for Day,
 * a week for Week and Agenda (14 days), two weeks for 2 Weeks, and
 * the same day-of-month one month over for Month (clamped to the
 * target month's last day when needed).
 */
export function shiftAnchorYmd(
	anchorYmd: string,
	mode: CalendarViewMode,
	direction: -1 | 1
): string {
	if (mode === 'day') return addDaysYmd(anchorYmd, direction);
	if (mode === 'week') return addDaysYmd(anchorYmd, direction * 7);
	if (mode === 'two-week' || mode === 'agenda') return addDaysYmd(anchorYmd, direction * 14);
	const parts = splitYmd(anchorYmd);
	if (parts === null) return anchorYmd;
	const target = new Date(Date.UTC(parts.year, parts.month - 1 + direction, 1));
	const year = target.getUTCFullYear();
	const month = target.getUTCMonth() + 1;
	const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
	return `${year}-${pad2(month)}-${pad2(Math.min(parts.day, lastDay))}`;
}

/**
 * The unified anchor/selection result of one Month prev/next step.
 *
 * Month navigation is defined relative to the DISPLAYED month (the
 * anchor's year/month), not relative to wherever the selected date
 * currently sits: the target is the displayed month ±1, the day is
 * the selected date's day-of-month clamped into that target
 * year/month (Jan 31 → Feb 29 in a leap year, Feb 28 otherwise), and
 * BOTH the anchor and the selection become that one date.
 *
 * Shifting anchor and selection independently drifts: with December
 * displayed and a Nov 29 leading-filler cell selected, independent
 * steps land on Jan (heading) with Dec 29 selected, then Feb with
 * Jan 29 selected — outside the February grid and unhighlightable.
 * The unified result instead lands on Jan 29 in-month, then Feb 28.
 * The same holds for trailing fillers (a Jan 2 filler in the December
 * grid steps Prev to Nov 2, Next to Jan 2 — in-month either way).
 */
export function shiftMonthSelection(
	anchorYmd: string,
	selectedYmd: string,
	direction: -1 | 1
): string {
	const anchorParts = splitYmd(anchorYmd);
	const selectedParts = splitYmd(selectedYmd);
	if (anchorParts === null || selectedParts === null) return anchorYmd;
	const target = new Date(Date.UTC(anchorParts.year, anchorParts.month - 1 + direction, 1));
	const year = target.getUTCFullYear();
	const month = target.getUTCMonth() + 1;
	const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
	return `${year}-${pad2(month)}-${pad2(Math.min(selectedParts.day, lastDay))}`;
}

/** Long local label such as `Friday 18 December 2026`. */
export function formatYmdLong(ymd: string): string {
	return fmt(ymd, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

/** Medium local label such as `18 Dec 2026`. */
export function formatYmdShort(ymd: string): string {
	return fmt(ymd, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Short weekday label such as `Fri`. */
export function formatWeekdayShort(ymd: string): string {
	return fmt(ymd, { weekday: 'short' });
}

/** Short weekday and day label such as `Fri 18`. */
export function formatWeekdayDayShort(ymd: string): string {
	return fmt(ymd, { weekday: 'short', day: 'numeric' });
}

/** Month and year label such as `December 2026`. */
export function formatMonthYear(ymd: string): string {
	return fmt(ymd, { month: 'long', year: 'numeric' });
}

/**
 * Heading for a visible range: the full date for Day, month and year
 * for Month (taken from the anchor, since the grid spills into the
 * neighbouring months), and a compact start–end range otherwise.
 */
export function rangeLabel(
	days: readonly string[],
	mode: CalendarViewMode,
	anchorYmd?: string
): string {
	if (days.length === 0) return '';
	if (mode === 'day') return formatYmdLong(days[0]);
	if (mode === 'month') return formatMonthYear(anchorYmd ?? days[Math.floor(days.length / 2)]);
	const first = days[0];
	const last = days[days.length - 1];
	const firstParts = splitYmd(first);
	const lastParts = splitYmd(last);
	if (firstParts === null || lastParts === null) return `${first} – ${last}`;
	const sameYear = firstParts.year === lastParts.year;
	const sameMonth = sameYear && firstParts.month === lastParts.month;
	if (sameMonth) {
		return `${fmt(first, { day: 'numeric' })} – ${fmt(last, {
			day: 'numeric',
			month: 'short',
			year: 'numeric'
		})}`;
	}
	const firstLabel = fmt(first, { day: 'numeric', month: 'short' });
	if (sameYear) {
		return `${firstLabel} – ${fmt(last, { day: 'numeric', month: 'short', year: 'numeric' })}`;
	}
	return `${fmt(first, { day: 'numeric', month: 'short', year: 'numeric' })} – ${fmt(last, {
		day: 'numeric',
		month: 'short',
		year: 'numeric'
	})}`;
}

/**
 * Previous/next button label for a view, such as `Previous week`.
 * `direction` is -1 for previous and 1 for next.
 */
export function rangeStepLabel(mode: CalendarViewMode, direction: -1 | 1): string {
	const word = direction === -1 ? 'Previous' : 'Next';
	if (mode === 'day') return `${word} day`;
	if (mode === 'week') return `${word} week`;
	if (mode === 'two-week') return `${word} 2 weeks`;
	if (mode === 'month') return `${word} month`;
	return `${word} ${AGENDA_DAYS} days`;
}

/**
 * Whether `value` is a real local datetime in `YYYY-MM-DDTHH:mm` form
 * with an existing calendar date. Wall-clock values inside a DST
 * spring-forward gap still parse as typed; they are displayed and
 * ordered by their wall-clock reading.
 */
export function isValidLocalDateTime(value: string): boolean {
	const match = LOCAL_DT_RE.exec(value);
	if (match === null) return false;
	if (!isValidYmd(match[1])) return false;
	const hour = Number(value.slice(11, 13));
	const minute = Number(value.slice(14, 16));
	return hour <= 23 && minute <= 59;
}

/** Wall-clock minutes from local midnight for a local datetime value. */
export function minutesSinceMidnight(localDateTime: string): number {
	return Number(localDateTime.slice(11, 13)) * 60 + Number(localDateTime.slice(14, 16));
}

/** `HH:mm` wall-clock label of a local datetime value. */
export function timeLabel(localDateTime: string): string {
	return localDateTime.slice(11, 16);
}

/**
 * The last local date an event occupies. For all-day events this is
 * the inclusive end date. For timed events ending exactly at local
 * midnight, the event ends as the day begins, so its last occupied
 * date is the day before.
 */
export function eventLastYmd(event: SampleCalendarEvent): string {
	if (event.allDay) return event.end;
	const endDate = event.end.slice(0, 10);
	if (timeLabel(event.end) === '00:00' && event.end > event.start) {
		return addDaysYmd(endDate, -1);
	}
	return endDate;
}

/** Whether an event occupies any part of local date `ymd`. */
export function eventOccursOnYmd(event: SampleCalendarEvent, ymd: string): boolean {
	return event.start.slice(0, 10) <= ymd && ymd <= eventLastYmd(event);
}

/** Event order within a day: all-day first, then by start, end, title. */
export function compareCalendarEvents(a: SampleCalendarEvent, b: SampleCalendarEvent): number {
	return (
		a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || a.title.localeCompare(b.title)
	);
}

/**
 * Events occupying `ymd`, in display order. When `visibleCalendarIds`
 * is given, only events on those calendars are returned.
 */
export function eventsOnYmd(
	events: readonly SampleCalendarEvent[],
	ymd: string,
	visibleCalendarIds?: ReadonlySet<string>
): SampleCalendarEvent[] {
	return events
		.filter(
			(event) =>
				eventOccursOnYmd(event, ymd) &&
				(visibleCalendarIds === undefined || visibleCalendarIds.has(event.calendarId))
		)
		.sort(compareCalendarEvents);
}

/**
 * The wall-clock segment of a timed event inside local date `ymd`, in
 * minutes from midnight (0–1440), clamped at the day's edges for
 * events that start before or end after the day. Returns `null` for
 * all-day events and for events not touching the day.
 */
export function timedSegmentForYmd(
	event: SampleCalendarEvent,
	ymd: string
): { startMinute: number; endMinute: number } | null {
	if (event.allDay || !eventOccursOnYmd(event, ymd)) return null;
	const startDate = event.start.slice(0, 10);
	const startMinute = startDate < ymd ? 0 : minutesSinceMidnight(event.start);
	// An end at local midnight belongs to the next date's string but
	// closes this day at 1440; any later end date also runs to 1440.
	const endDate = event.end.slice(0, 10);
	const endMinute = endDate > ymd ? 1440 : minutesSinceMidnight(event.end);
	if (endMinute <= startMinute) return null;
	return { startMinute, endMinute };
}

/**
 * Side-by-side columns for one day's timed events. Events are grouped
 * into clusters of transitively overlapping segments; inside a
 * cluster each event takes the first column whose last event has
 * ended, so no two overlapping events share a column and the column
 * count is the day's peak concurrency inside that cluster.
 */
export function layoutTimedEvents(
	events: readonly SampleCalendarEvent[],
	ymd: string
): TimedPlacement[] {
	const segments: { event: SampleCalendarEvent; startMinute: number; endMinute: number }[] = [];
	for (const event of events) {
		const segment = timedSegmentForYmd(event, ymd);
		if (segment !== null) segments.push({ event, ...segment });
	}
	segments.sort(
		(a, b) =>
			a.startMinute - b.startMinute ||
			b.endMinute - a.endMinute ||
			a.event.title.localeCompare(b.event.title)
	);
	const placements: TimedPlacement[] = [];
	let cluster: TimedPlacement[] = [];
	let clusterEnds: number[] = [];
	let clusterEnd = -1;
	const flushCluster = (): void => {
		const columnCount = Math.max(1, clusterEnds.length);
		for (const placement of cluster) placement.columnCount = columnCount;
		cluster = [];
		clusterEnds = [];
		clusterEnd = -1;
	};
	for (const segment of segments) {
		if (cluster.length > 0 && segment.startMinute >= clusterEnd) flushCluster();
		let column = clusterEnds.findIndex((end) => end <= segment.startMinute);
		if (column === -1) {
			column = clusterEnds.length;
			clusterEnds.push(segment.endMinute);
		} else {
			clusterEnds[column] = segment.endMinute;
		}
		const placement: TimedPlacement = {
			event: segment.event,
			startMinute: segment.startMinute,
			endMinute: segment.endMinute,
			column,
			columnCount: 1
		};
		cluster.push(placement);
		placements.push(placement);
		clusterEnd = Math.max(clusterEnd, segment.endMinute);
	}
	flushCluster();
	return placements;
}

/**
 * Compact when label for an event: `All day`, an all-day range, a
 * same-day time range (`09:30 – 11:00`), or a cross-day range naming
 * the actual start and end local dates. The end label always uses
 * the event's real end date — an event ending at midnight names that
 * next date (`18 Dec 23:00 – 20 Dec 00:00`) even though it occupies
 * only up to the previous day (see `eventLastYmd` for occupancy).
 */
export function formatEventWhen(event: SampleCalendarEvent): string {
	if (event.allDay) {
		if (event.start === event.end) return 'All day';
		return `All day · ${fmt(event.start, { day: 'numeric', month: 'short' })} – ${fmt(event.end, {
			day: 'numeric',
			month: 'short',
			year: 'numeric'
		})}`;
	}
	const startDate = event.start.slice(0, 10);
	const endDate = event.end.slice(0, 10);
	if (startDate === endDate) {
		return `${timeLabel(event.start)} – ${timeLabel(event.end)}`;
	}
	return `${fmt(startDate, { day: 'numeric', month: 'short' })} ${timeLabel(event.start)} – ${fmt(
		endDate,
		{ day: 'numeric', month: 'short' }
	)} ${timeLabel(event.end)}`;
}

/**
 * Validates one event draft against the known calendars. Returns one
 * plain-language message per invalid field; length limits match the
 * form's own hints. Timed bounds are compared as wall-clock values,
 * which is the order the user typed.
 */
export function validateEventDraft(
	draft: EventDraft,
	calendars: readonly SampleCalendar[]
): EventFieldErrors {
	const errors: EventFieldErrors = {};
	if (draft.title.trim() === '') errors.title = 'Give the event a title.';
	else if (draft.title.trim().length > 80) {
		errors.title = 'Keep the title to 80 characters or fewer.';
	}
	if (!calendars.some((calendar) => calendar.id === draft.calendarId)) {
		errors.calendarId = 'Choose a calendar.';
	}
	if (draft.location.trim().length > 80) {
		errors.location = 'Keep the location to 80 characters or fewer.';
	}
	if (draft.allDay) {
		if (!isValidYmd(draft.start)) errors.start = 'Enter a valid start date.';
		if (!isValidYmd(draft.end)) errors.end = 'Enter a valid end date.';
		if (errors.start === undefined && errors.end === undefined && draft.end < draft.start) {
			errors.end = 'End date must be on or after the start date.';
		}
	} else {
		if (!isValidLocalDateTime(draft.start)) {
			errors.start = 'Enter a valid start date and time.';
		}
		if (!isValidLocalDateTime(draft.end)) errors.end = 'Enter a valid end date and time.';
		if (errors.start === undefined && errors.end === undefined && draft.end <= draft.start) {
			errors.end = 'End must be after the start.';
		}
	}
	return errors;
}

/** Form values for editing an existing event. */
export function draftFromEvent(event: SampleCalendarEvent): EventDraft {
	return {
		calendarId: event.calendarId,
		title: event.title,
		location: event.location,
		allDay: event.allDay,
		start: event.start,
		end: event.end
	};
}

/** A stored event built from a validated draft (title/location trimmed). */
export function eventFromDraft(draft: EventDraft, id: string): SampleCalendarEvent {
	return {
		id,
		calendarId: draft.calendarId,
		title: draft.title.trim(),
		location: draft.location.trim(),
		allDay: draft.allDay,
		start: draft.start,
		end: draft.end
	};
}

/**
 * The set of calendar ids currently shown, from a visibility map
 * keyed by calendar id (a missing key means shown).
 */
export function visibleCalendarIdSet(
	calendars: readonly SampleCalendar[],
	visibleByCalendar: Readonly<Record<string, boolean>>
): ReadonlySet<string> {
	return new Set(
		calendars.filter((calendar) => visibleByCalendar[calendar.id] !== false).map((c) => c.id)
	);
}

/** A fresh copy of the synthetic calendar list (reset restores this). */
export function sampleCalendars(): SampleCalendar[] {
	return [
		{ id: 'personal', name: 'Personal', accentSlot: 1 },
		{ id: 'reading-group', name: 'Reading group', accentSlot: 2 },
		{ id: 'workshop', name: 'Workshop', accentSlot: 5 }
	];
}

/**
 * Synthetic events spread around `today` so every view has something
 * to show on the day the page is opened: a multi-day all-day event, a
 * same-day overlapping pair, a cross-midnight timed event, and an
 * event ending exactly at midnight.
 */
export function sampleEvents(today: string): SampleCalendarEvent[] {
	const at = (offset: number, time: string): string => `${addDaysYmd(today, offset)}T${time}`;
	const day = (offset: number): string => addDaysYmd(today, offset);
	return [
		{
			id: 'exhibition-prep',
			calendarId: 'personal',
			title: 'Harbour light exhibition prep',
			location: 'North pier',
			allDay: true,
			start: day(-2),
			end: day(0)
		},
		{
			id: 'renew-library-books',
			calendarId: 'personal',
			title: 'Renew library books',
			location: 'Central library',
			allDay: true,
			start: day(0),
			end: day(0)
		},
		{
			id: 'market-morning-sketch',
			calendarId: 'personal',
			title: 'Market morning sketch',
			location: 'Old market square',
			allDay: false,
			start: at(-3, '08:00'),
			end: at(-3, '10:00')
		},
		{
			id: 'orchard-path-walk',
			calendarId: 'reading-group',
			title: 'Orchard path walk',
			location: 'Lower orchard',
			allDay: false,
			start: at(-1, '09:00'),
			end: at(-1, '10:00')
		},
		{
			id: 'reading-group-session',
			calendarId: 'reading-group',
			title: 'Reading group',
			location: 'Reading room',
			allDay: false,
			start: at(1, '18:30'),
			end: at(1, '20:00')
		},
		{
			id: 'binding-workshop',
			calendarId: 'workshop',
			title: 'Binding workshop',
			location: 'Workshop room',
			allDay: false,
			start: at(2, '10:00'),
			end: at(2, '12:30')
		},
		{
			id: 'tool-library-induction',
			calendarId: 'workshop',
			title: 'Tool library induction',
			location: 'Workshop room',
			allDay: false,
			start: at(3, '09:00'),
			end: at(3, '10:30')
		},
		{
			id: 'portfolio-review',
			calendarId: 'personal',
			title: 'Portfolio review',
			location: 'Studio desk',
			allDay: false,
			start: at(3, '09:30'),
			end: at(3, '11:00')
		},
		{
			id: 'night-train-deadline',
			calendarId: 'personal',
			title: 'Night train notes deadline',
			location: 'Reading room',
			allDay: false,
			start: at(4, '23:00'),
			end: at(5, '01:00')
		},
		{
			id: 'harbour-light-writeup',
			calendarId: 'workshop',
			title: 'Harbour light write-up',
			location: 'North pier',
			allDay: false,
			start: at(5, '20:00'),
			end: at(6, '00:00')
		},
		{
			id: 'greenhouse-labels-session',
			calendarId: 'workshop',
			title: 'Greenhouse labels session',
			location: 'Glasshouse row',
			allDay: false,
			start: at(6, '11:00'),
			end: at(6, '12:00')
		},
		{
			id: 'ferry-queue-notes',
			calendarId: 'personal',
			title: 'Ferry queue notes',
			location: 'South terminal',
			allDay: false,
			start: at(8, '07:30'),
			end: at(8, '08:30')
		}
	];
}
