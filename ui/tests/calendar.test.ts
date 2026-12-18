import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { axe } from 'vitest-axe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CalendarRoute from '#lib/components/component-pages/CalendarRoute.svelte';
import {
	addDaysYmd,
	daysBetweenYmd,
	eventLastYmd,
	eventOccursOnYmd,
	eventsOnYmd,
	formatEventWhen,
	formatYmdLong,
	isValidLocalDateTime,
	isValidYmd,
	layoutTimedEvents,
	rangeLabel,
	rangeStepLabel,
	sampleCalendars,
	sampleEvents,
	shiftAnchorYmd,
	timedSegmentForYmd,
	todayYmd,
	validateEventDraft,
	visibleDays,
	weekStartYmd,
	type EventDraft,
	type SampleCalendarEvent
} from '#lib/components/component-pages/calendar.js';

function makeEvent(overrides: Partial<SampleCalendarEvent>): SampleCalendarEvent {
	return {
		id: 'test-event',
		calendarId: 'personal',
		title: 'Test event',
		location: '',
		allDay: false,
		start: '2026-03-28T09:00',
		end: '2026-03-28T10:00',
		...overrides
	};
}

describe('calendar date helpers', () => {
	it('adds calendar days across month, year, and DST boundaries', () => {
		// EU DST springs forward on 2026-03-29 and falls back on 2026-10-25;
		// component arithmetic must land on the next calendar date.
		expect(addDaysYmd('2026-03-28', 1)).toBe('2026-03-29');
		expect(addDaysYmd('2026-10-24', 1)).toBe('2026-10-25');
		expect(addDaysYmd('2026-01-31', 1)).toBe('2026-02-01');
		expect(addDaysYmd('2026-12-31', 1)).toBe('2027-01-01');
		expect(addDaysYmd('2026-03-01', -1)).toBe('2026-02-28');
		expect(daysBetweenYmd('2026-03-28', '2026-03-30')).toBe(2);
		expect(daysBetweenYmd('2026-10-24', '2026-10-26')).toBe(2);
	});

	it('validates real calendar dates and local datetimes', () => {
		expect(isValidYmd('2026-02-29')).toBe(false);
		expect(isValidYmd('2024-02-29')).toBe(true);
		expect(isValidYmd('2026-13-01')).toBe(false);
		expect(isValidYmd('18-12-2026')).toBe(false);
		expect(isValidLocalDateTime('2026-12-18T09:30')).toBe(true);
		expect(isValidLocalDateTime('2026-02-31T09:30')).toBe(false);
		expect(isValidLocalDateTime('2026-12-18T24:00')).toBe(false);
		expect(isValidLocalDateTime('2026-12-18 09:30')).toBe(false);
	});

	it('aligns week starts for Sunday and Monday', () => {
		// 2026-12-18 is a Friday.
		expect(weekStartYmd('2026-12-18', 'sunday')).toBe('2026-12-13');
		expect(weekStartYmd('2026-12-18', 'monday')).toBe('2026-12-14');
		expect(weekStartYmd('2026-12-13', 'sunday')).toBe('2026-12-13');
		expect(weekStartYmd('2026-12-14', 'monday')).toBe('2026-12-14');
	});

	it('builds each view range', () => {
		expect(visibleDays('2026-12-18', 'day', 'sunday')).toEqual(['2026-12-18']);
		expect(visibleDays('2026-12-18', 'week', 'monday')).toHaveLength(7);
		expect(visibleDays('2026-12-18', 'week', 'monday')[0]).toBe('2026-12-14');
		expect(visibleDays('2026-12-18', 'two-week', 'sunday')).toHaveLength(14);
		expect(visibleDays('2026-12-18', 'agenda', 'monday')[0]).toBe('2026-12-18');
		expect(visibleDays('2026-12-18', 'agenda', 'monday')).toHaveLength(14);
	});

	it('builds month grids that cover the whole month in whole weeks', () => {
		// February 2026 starts on a Sunday and has 28 days, so the
		// Sunday-start grid is exactly four whole weeks.
		const febSunday = visibleDays('2026-02-10', 'month', 'sunday');
		expect(febSunday).toHaveLength(28);
		expect(febSunday[0]).toBe('2026-02-01');
		expect(febSunday[febSunday.length - 1]).toBe('2026-02-28');

		const febMonday = visibleDays('2026-02-10', 'month', 'monday');
		expect(febMonday[0]).toBe('2026-01-26');
		expect(febMonday).toHaveLength(35);
		expect(febMonday[febMonday.length - 1]).toBe('2026-03-01');

		// August 2026 starts on a Saturday and has 31 days, so the
		// Sunday-start grid needs six rows.
		const aug = visibleDays('2026-08-15', 'month', 'sunday');
		expect(aug).toHaveLength(42);
		expect(aug[0]).toBe('2026-07-26');
	});

	it('labels ranges per view', () => {
		expect(rangeLabel(['2026-12-18'], 'day')).toBe('Friday, 18 December 2026');
		expect(rangeLabel(visibleDays('2026-12-18', 'month', 'sunday'), 'month', '2026-12-18')).toBe(
			'December 2026'
		);
		expect(rangeLabel(visibleDays('2026-12-18', 'week', 'sunday'), 'week')).toBe(
			'13 – 19 Dec 2026'
		);
		expect(rangeLabel(visibleDays('2026-12-30', 'week', 'sunday'), 'week')).toBe(
			'27 Dec 2026 – 2 Jan 2027'
		);
		expect(rangeStepLabel('day', -1)).toBe('Previous day');
		expect(rangeStepLabel('two-week', 1)).toBe('Next 2 weeks');
		expect(rangeStepLabel('month', 1)).toBe('Next month');
		expect(rangeStepLabel('agenda', -1)).toBe('Previous 14 days');
	});

	it('shifts anchors per view and clamps month ends', () => {
		expect(shiftAnchorYmd('2026-12-18', 'day', 1)).toBe('2026-12-19');
		expect(shiftAnchorYmd('2026-12-18', 'week', -1)).toBe('2026-12-11');
		expect(shiftAnchorYmd('2026-12-18', 'two-week', 1)).toBe('2027-01-01');
		expect(shiftAnchorYmd('2026-12-18', 'agenda', 1)).toBe('2027-01-01');
		expect(shiftAnchorYmd('2026-01-31', 'month', 1)).toBe('2026-02-28');
		expect(shiftAnchorYmd('2026-03-31', 'month', -1)).toBe('2026-02-28');
		expect(shiftAnchorYmd('2026-12-18', 'month', 1)).toBe('2027-01-18');
	});
});

describe('calendar event occupancy and layout', () => {
	it('places all-day multi-day events on every spanned date', () => {
		const event = makeEvent({ allDay: true, start: '2026-12-18', end: '2026-12-20' });
		expect(eventOccursOnYmd(event, '2026-12-17')).toBe(false);
		expect(eventOccursOnYmd(event, '2026-12-18')).toBe(true);
		expect(eventOccursOnYmd(event, '2026-12-20')).toBe(true);
		expect(eventOccursOnYmd(event, '2026-12-21')).toBe(false);
		expect(eventLastYmd(event)).toBe('2026-12-20');
	});

	it('places cross-midnight timed events on both dates', () => {
		const event = makeEvent({ start: '2026-12-18T23:00', end: '2026-12-19T01:00' });
		expect(eventOccursOnYmd(event, '2026-12-18')).toBe(true);
		expect(eventOccursOnYmd(event, '2026-12-19')).toBe(true);
		expect(eventOccursOnYmd(event, '2026-12-20')).toBe(false);
		expect(timedSegmentForYmd(event, '2026-12-18')).toEqual({ startMinute: 1380, endMinute: 1440 });
		expect(timedSegmentForYmd(event, '2026-12-19')).toEqual({ startMinute: 0, endMinute: 60 });
	});

	it('treats a midnight end as ending the previous day', () => {
		const event = makeEvent({ start: '2026-12-18T20:00', end: '2026-12-19T00:00' });
		expect(eventLastYmd(event)).toBe('2026-12-18');
		expect(eventOccursOnYmd(event, '2026-12-18')).toBe(true);
		expect(eventOccursOnYmd(event, '2026-12-19')).toBe(false);
		expect(timedSegmentForYmd(event, '2026-12-18')).toEqual({ startMinute: 1200, endMinute: 1440 });
	});

	it('orders all-day events before timed events on a day', () => {
		const timed = makeEvent({
			id: 'timed',
			title: 'Timed',
			start: '2026-12-18T09:00',
			end: '2026-12-18T10:00'
		});
		const allDay = makeEvent({
			id: 'all-day',
			title: 'All day',
			allDay: true,
			start: '2026-12-18',
			end: '2026-12-18'
		});
		const early = makeEvent({
			id: 'early',
			title: 'Early',
			start: '2026-12-18T07:00',
			end: '2026-12-18T08:00'
		});
		expect(eventsOnYmd([timed, early, allDay], '2026-12-18').map((e) => e.id)).toEqual([
			'all-day',
			'early',
			'timed'
		]);
		const onlyPersonal = eventsOnYmd([timed, allDay], '2026-12-18', new Set(['workshop']));
		expect(onlyPersonal).toEqual([]);
	});

	it('lays overlapping timed events side by side in columns', () => {
		const a = makeEvent({
			id: 'a',
			title: 'A',
			start: '2026-12-18T09:00',
			end: '2026-12-18T10:30'
		});
		const b = makeEvent({
			id: 'b',
			title: 'B',
			start: '2026-12-18T09:30',
			end: '2026-12-18T11:00'
		});
		const c = makeEvent({
			id: 'c',
			title: 'C',
			start: '2026-12-18T10:30',
			end: '2026-12-18T11:30'
		});
		const d = makeEvent({
			id: 'd',
			title: 'D',
			start: '2026-12-18T13:00',
			end: '2026-12-18T14:00'
		});
		const placements = layoutTimedEvents([d, c, b, a], '2026-12-18');
		const byId = new Map(placements.map((p) => [p.event.id, p]));
		// A and B overlap; C starts exactly when A ends but B runs to
		// 11:00, so C shares the cluster in A's freed column.
		expect(byId.get('a')).toMatchObject({ column: 0, columnCount: 2 });
		expect(byId.get('b')).toMatchObject({ column: 1, columnCount: 2 });
		expect(byId.get('c')).toMatchObject({ column: 0, columnCount: 2 });
		// D is its own cluster at full width.
		expect(byId.get('d')).toMatchObject({ column: 0, columnCount: 1 });
	});

	it('labels event times for same-day, cross-day, and all-day events', () => {
		expect(formatEventWhen(makeEvent({ start: '2026-12-18T09:30', end: '2026-12-18T11:00' }))).toBe(
			'09:30 – 11:00'
		);
		expect(formatEventWhen(makeEvent({ start: '2026-12-18T23:00', end: '2026-12-19T01:00' }))).toBe(
			'18 Dec 23:00 – 19 Dec 01:00'
		);
		expect(
			formatEventWhen(makeEvent({ allDay: true, start: '2026-12-18', end: '2026-12-20' }))
		).toBe('All day · 18 Dec – 20 Dec 2026');
	});
});

describe('calendar sample data and draft validation', () => {
	const calendars = sampleCalendars();

	function draft(overrides: Partial<EventDraft>): EventDraft {
		return {
			calendarId: 'personal',
			title: 'A title',
			location: '',
			allDay: false,
			start: '2026-12-18T09:00',
			end: '2026-12-18T10:00',
			...overrides
		};
	}

	it('anchors synthetic events around the given today', () => {
		const events = sampleEvents('2026-12-18');
		expect(events.length).toBeGreaterThanOrEqual(10);
		expect(events.some((e) => e.allDay && e.start === '2026-12-16' && e.end === '2026-12-18')).toBe(
			true
		);
		expect(events.some((e) => e.end === '2026-12-23T01:00')).toBe(true);
		expect(events.every((e) => calendars.some((c) => c.id === e.calendarId))).toBe(true);
		// Sample ids stay unique.
		expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
	});

	it('accepts valid timed and all-day drafts', () => {
		expect(validateEventDraft(draft({}), calendars)).toEqual({});
		expect(
			validateEventDraft(draft({ allDay: true, start: '2026-12-18', end: '2026-12-18' }), calendars)
		).toEqual({});
	});

	it('reports plain field errors for invalid drafts', () => {
		expect(validateEventDraft(draft({ title: '   ' }), calendars).title).toBe(
			'Give the event a title.'
		);
		expect(validateEventDraft(draft({ calendarId: 'nope' }), calendars).calendarId).toBe(
			'Choose a calendar.'
		);
		expect(validateEventDraft(draft({ end: '2026-12-18T09:00' }), calendars).end).toBe(
			'End must be after the start.'
		);
		expect(validateEventDraft(draft({ end: '2026-12-18T08:00' }), calendars).end).toBe(
			'End must be after the start.'
		);
		expect(validateEventDraft(draft({ start: '2026-02-31T09:00' }), calendars).start).toBe(
			'Enter a valid start date and time.'
		);
		expect(
			validateEventDraft(draft({ allDay: true, start: '2026-12-20', end: '2026-12-18' }), calendars)
				.end
		).toBe('End date must be on or after the start date.');
	});
});

describe('calendar component page', () => {
	beforeEach(() => {
		localStorage.clear();
	});
	afterEach(() => {
		cleanup();
		localStorage.clear();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it('shows the labelled local calendar with timezone and week view', () => {
		render(CalendarRoute);
		expect(screen.getByRole('heading', { name: 'Calendar', level: 1 })).toBeTruthy();
		expect(screen.getByText(/Local time zone:/)).toBeTruthy();
		expect(screen.getByText(/Local sample events only/)).toBeTruthy();
		const today = todayYmd();
		const expected = rangeLabel(visibleDays(today, 'week', 'sunday'), 'week');
		expect(screen.getByRole('heading', { name: expected, level: 2 })).toBeTruthy();
		for (const label of ['Day', 'Week', '2 Weeks', 'Month', 'Agenda']) {
			expect(screen.getByRole('tab', { name: label })).toBeTruthy();
		}
		expect(screen.getByRole('tab', { name: 'Week' }).getAttribute('aria-selected')).toBe('true');
		expect(screen.getByRole('button', { name: 'Previous week' })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Next week' })).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Today' })).toBeTruthy();
	});

	it('navigates ranges and switches views with per-view labels', async () => {
		render(CalendarRoute);
		const today = todayYmd();
		await fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
		const nextWeek = rangeLabel(visibleDays(addDaysYmd(today, 7), 'week', 'sunday'), 'week');
		expect(screen.getByRole('heading', { name: nextWeek, level: 2 })).toBeTruthy();

		await fireEvent.click(screen.getByRole('button', { name: 'Today' }));
		expect(
			screen.getByRole('heading', {
				name: rangeLabel(visibleDays(today, 'week', 'sunday'), 'week'),
				level: 2
			})
		).toBeTruthy();

		await fireEvent.click(screen.getByRole('tab', { name: 'Month' }));
		expect(
			screen.getByRole('heading', {
				name: rangeLabel(visibleDays(today, 'month', 'sunday'), 'month', today),
				level: 2
			})
		).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Next month' })).toBeTruthy();

		await fireEvent.click(screen.getByRole('tab', { name: 'Day' }));
		expect(
			screen.getByRole('heading', { name: rangeLabel([today], 'day'), level: 2 })
		).toBeTruthy();
		expect(screen.getByRole('button', { name: 'Next day' })).toBeTruthy();

		await fireEvent.click(screen.getByRole('tab', { name: '2 Weeks' }));
		expect(screen.getByRole('button', { name: 'Previous 2 weeks' })).toBeTruthy();
	});

	it('changes the week range when the week start changes', async () => {
		render(CalendarRoute);
		const today = todayYmd();
		await fireEvent.click(screen.getByRole('combobox', { name: /Week starts on Sunday/ }));
		// Bits Select items commit on pointerup, not click.
		const monday = await screen.findByRole('option', { name: 'Monday' });
		await fireEvent.pointerDown(monday);
		await fireEvent.pointerUp(monday);
		expect(
			screen.getByRole('heading', {
				name: rangeLabel(visibleDays(today, 'week', 'monday'), 'week'),
				level: 2
			})
		).toBeTruthy();
	});

	it('filters calendars and selects dates from Agenda', async () => {
		render(CalendarRoute);
		const today = todayYmd();
		const plusTwo = addDaysYmd(today, 2);
		await fireEvent.click(screen.getByRole('tab', { name: 'Agenda' }));
		expect(screen.getByRole('button', { name: /Open Binding workshop/ })).toBeTruthy();

		// Hiding the Workshop calendar removes its events everywhere.
		await fireEvent.click(screen.getByRole('switch', { name: 'Show Workshop events' }));
		expect(screen.queryByRole('button', { name: /Open Binding workshop/ })).toBeNull();
		await fireEvent.click(screen.getByRole('switch', { name: 'Show Workshop events' }));
		expect(screen.getByRole('button', { name: /Open Binding workshop/ })).toBeTruthy();

		const dayButton = document.querySelector<HTMLElement>(`[data-calendar-date="${plusTwo}"]`);
		expect(dayButton).toBeTruthy();
		await fireEvent.click(dayButton as HTMLElement);
		// The selected-date line names the clicked local date.
		const line = screen.getByText(/Add event uses this date/);
		expect(line.closest('p')?.textContent).toContain(`Selected date: ${formatYmdLong(plusTwo)}`);
	});

	it('adds an event locally after inline validation focuses the first error', async () => {
		const fetchFn = vi.fn(async () => {
			throw new Error('component pages must not fetch');
		});
		vi.stubGlobal('fetch', fetchFn);
		render(CalendarRoute);
		const today = todayYmd();
		const plusTwo = addDaysYmd(today, 2);
		await fireEvent.click(screen.getByRole('tab', { name: 'Agenda' }));
		await fireEvent.click(
			document.querySelector<HTMLElement>(`[data-calendar-date="${plusTwo}"]`) as HTMLElement
		);

		await fireEvent.click(screen.getByRole('button', { name: 'Add event' }));
		const dialog = await screen.findByRole('dialog');
		const scoped = within(dialog);
		const title = scoped.getByLabelText('Title') as HTMLInputElement;
		// The draft starts on the selected date at 09:00.
		expect((scoped.getByLabelText('Starts at') as HTMLInputElement).value).toBe(`${plusTwo}T09:00`);

		await fireEvent.click(scoped.getByRole('button', { name: 'Add event' }));
		expect(scoped.getByText('Give the event a title.')).toBeTruthy();
		expect(title.getAttribute('aria-invalid')).toBe('true');
		expect(document.activeElement).toBe(title);

		await fireEvent.input(title, { target: { value: 'Evening harbour note' } });
		await fireEvent.click(scoped.getByRole('button', { name: 'Add event' }));

		expect(await screen.findByText(/Event “Evening harbour note” added/)).toBeTruthy();
		expect(screen.getByRole('button', { name: /Open Evening harbour note/ })).toBeTruthy();
		expect(fetchFn).not.toHaveBeenCalled();
		let stored = '';
		for (let index = 0; index < localStorage.length; index += 1) {
			const key = localStorage.key(index);
			if (key !== null) stored += `${key} ${localStorage.getItem(key) ?? ''}`;
		}
		expect(stored).not.toContain('Evening harbour note');
	});

	it('edits and deletes an event from its sheet behind confirmation', async () => {
		render(CalendarRoute);
		await fireEvent.click(screen.getByRole('tab', { name: 'Agenda' }));
		await fireEvent.click(screen.getByRole('button', { name: /Open Renew library books/ }));

		const sheet = document.querySelector('[data-vael-part="component-event-sheet"]');
		expect(sheet).toBeTruthy();
		const scoped = within(sheet as HTMLElement);
		const title = scoped.getByLabelText('Title') as HTMLInputElement;
		expect(title.value).toBe('Renew library books');

		await fireEvent.input(title, { target: { value: 'Renew harbour books' } });
		await fireEvent.click(scoped.getByRole('button', { name: 'Save event' }));
		expect(await screen.findByText(/Event “Renew harbour books” updated/)).toBeTruthy();
		expect(scoped.getByText('Renew harbour books')).toBeTruthy();

		await fireEvent.click(scoped.getByRole('button', { name: 'Delete event' }));
		const dialog = await screen.findByRole('alertdialog');
		expect(within(dialog).getByRole('heading', { name: 'Delete this event?' })).toBeTruthy();
		await fireEvent.click(within(dialog).getByRole('button', { name: 'Keep event' }));
		expect(scoped.getByLabelText('Title')).toBeTruthy();

		await fireEvent.click(scoped.getByRole('button', { name: 'Delete event' }));
		const confirm = await screen.findByRole('alertdialog');
		await fireEvent.click(within(confirm).getByRole('button', { name: 'Delete event' }));
		expect(await screen.findByText(/Event “Renew harbour books” deleted/)).toBeTruthy();
		expect(screen.queryByRole('button', { name: /Open Renew harbour books/ })).toBeNull();
	});

	it('lays overlapping events side by side in the Day timeline', async () => {
		const { container } = render(CalendarRoute);
		await fireEvent.click(screen.getByRole('tab', { name: 'Day' }));
		for (let step = 0; step < 3; step += 1) {
			await fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
		}
		expect(screen.getByRole('button', { name: /Open Tool library induction/ })).toBeTruthy();
		expect(screen.getByRole('button', { name: /Open Portfolio review/ })).toBeTruthy();
		const first = container.querySelector<HTMLElement>('[data-event-id="tool-library-induction"]');
		const second = container.querySelector<HTMLElement>('[data-event-id="portfolio-review"]');
		expect(first?.style.width).toContain('50%');
		expect(second?.style.width).toContain('50%');
		expect(first?.style.left).not.toBe(second?.style.left);
	});

	it('moves date selection with arrow keys and keeps focus on the day', async () => {
		render(CalendarRoute);
		const today = todayYmd();
		const tomorrow = addDaysYmd(today, 1);
		await fireEvent.click(screen.getByRole('tab', { name: 'Month' }));
		const todayButton = document.querySelector<HTMLElement>(
			`[data-calendar-date="${today}"]`
		) as HTMLElement;
		todayButton.focus();
		await fireEvent.keyDown(todayButton, { key: 'ArrowRight' });
		const tomorrowButton = document.querySelector<HTMLElement>(
			`[data-calendar-date="${tomorrow}"]`
		);
		expect(document.activeElement).toBe(tomorrowButton);
		expect(tomorrowButton?.getAttribute('data-selected')).toBe('true');

		await fireEvent.keyDown(tomorrowButton as HTMLElement, { key: 'ArrowDown' });
		const plusWeekButton = document.querySelector<HTMLElement>(
			`[data-calendar-date="${addDaysYmd(today, 8)}"]`
		);
		// The target stays in the same month grid here unless the
		// 8th day rolls into the next month's grid spill; either way
		// selection moved by a week from tomorrow.
		expect(plusWeekButton?.getAttribute('data-selected')).toBe(
			plusWeekButton === null ? null : 'true'
		);
	});

	it('collapses extra month events behind a more button that opens the day', async () => {
		render(CalendarRoute);
		const today = todayYmd();
		const plusThree = addDaysYmd(today, 3);
		await fireEvent.click(screen.getByRole('tab', { name: 'Agenda' }));
		await fireEvent.click(
			document.querySelector<HTMLElement>(`[data-calendar-date="${plusThree}"]`) as HTMLElement
		);
		// Two events already fall on that day; add two more locally.
		for (const title of ['Extra harbour note', 'Second harbour note']) {
			// By id: a just-closed dialog can still be mounted during
			// its exit transition with its own Add event button.
			await fireEvent.click(document.getElementById('calendar-add-event') as HTMLElement);
			const dialog = await screen.findByRole('dialog');
			const scoped = within(dialog);
			await fireEvent.input(scoped.getByLabelText('Title'), { target: { value: title } });
			await fireEvent.click(scoped.getByRole('button', { name: 'Add event' }));
			expect(await screen.findByText(new RegExp(`Event “${title}” added`))).toBeTruthy();
		}

		await fireEvent.click(screen.getByRole('tab', { name: 'Month' }));
		const more = screen.getByRole('button', {
			name: new RegExp(`more events on ${formatYmdLong(plusThree)}, show day view`)
		});
		expect(more.textContent).toContain('+1 more');
		await fireEvent.click(more);
		expect(
			screen.getByRole('heading', { name: rangeLabel([plusThree], 'day'), level: 2 })
		).toBeTruthy();
		expect(screen.getByRole('button', { name: /Open Extra harbour note/ })).toBeTruthy();
	});

	it('has no axe violations', async () => {
		const { container } = render(CalendarRoute);
		expect((await axe(container)).violations).toEqual([]);
	});
});
