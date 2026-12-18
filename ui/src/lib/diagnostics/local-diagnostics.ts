import {
	ACTIVITY_KINDS,
	activityKindLabel,
	activityLevel,
	activityOutcomeLabel,
	type ActivityEntry,
	type ActivityLevel
} from '#lib/activity/client.js';
import type { SpanView } from './client.js';

/**
 * Static-build diagnostics derived from the browser-local activity
 * log: one trace per recorded operation, its error-level rows, and
 * per-action/per-level counts. Everything here is a pure derivation
 * over entries the shell already recorded from real actions in this
 * browser — labels come from the closed activity vocabulary, and no
 * message, file name, prompt, or settings value can appear because
 * the source entries never hold one.
 *
 * Timing honesty: the local log stores completion timestamps only, so
 * a local trace is a single instant operation. Duration is reported
 * as not recorded (never a fabricated span length), and a waterfall
 * for one operation is a point in time, not a measured bar.
 */

/** Default cap on derived rows shown at once (newest first). */
export const LOCAL_DIAGNOSTICS_LIMIT = 50;

/** Local trace label for an activity sequence (never a server trace id shape). */
export function localTraceId(seq: number): string {
	return `local-${Math.max(0, Math.floor(seq)).toString(16).padStart(8, '0')}`;
}

/** One recorded local operation, newest-first row shape. */
export interface LocalTraceSummary {
	traceId: string;
	seq: number;
	tsMs: number;
	kind: string;
	label: string;
	level: ActivityLevel;
	outcomeLabel: string | null;
}

/** Newest-first local operation summaries, bounded to `limit`. */
export function localTraceSummaries(
	entries: readonly ActivityEntry[],
	limit: number = LOCAL_DIAGNOSTICS_LIMIT
): LocalTraceSummary[] {
	return [...entries]
		.reverse()
		.slice(0, Math.max(0, limit))
		.map((entry) => ({
			traceId: localTraceId(entry.seq),
			seq: entry.seq,
			tsMs: entry.tsMs,
			kind: entry.kind,
			label: activityKindLabel(entry.kind),
			level: activityLevel(entry),
			outcomeLabel: entry.outcome === undefined ? null : activityOutcomeLabel(entry.outcome)
		}));
}

/** One local operation in full: its single span plus the source entry. */
export interface LocalTraceDetail {
	traceId: string;
	entry: ActivityEntry;
	spans: SpanView[];
}

/**
 * Detail for one local operation: a single instant span (start =
 * completion time, duration 0 = not recorded) so the shared waterfall
 * helpers render a point in time rather than an invented length.
 */
export function localTraceDetail(entry: ActivityEntry): LocalTraceDetail {
	const span: SpanView = {
		spanId: Math.max(0, Math.floor(entry.seq)).toString(16).padStart(16, '0'),
		parentSpanId: null,
		name: entry.kind,
		kind: 'client',
		startAtMs: entry.tsMs,
		endAtMs: entry.tsMs,
		durationMs: 0,
		statusCode: activityLevel(entry) === 'error' ? 'error' : 'ok',
		statusCodeDetail: null,
		outcome: entry.outcome ?? 'ok',
		baggage: {}
	};
	return { traceId: localTraceId(entry.seq), entry, spans: [span] };
}

/** One error-level local entry (derived errors tab row). */
export interface LocalErrorRow {
	seq: number;
	tsMs: number;
	kind: string;
	label: string;
	outcomeLabel: string | null;
}

/** Error-level local entries, newest first, bounded to `limit`. */
export function localErrorRows(
	entries: readonly ActivityEntry[],
	limit: number = LOCAL_DIAGNOSTICS_LIMIT
): LocalErrorRow[] {
	return [...entries]
		.reverse()
		.filter((entry) => activityLevel(entry) === 'error')
		.slice(0, Math.max(0, limit))
		.map((entry) => ({
			seq: entry.seq,
			tsMs: entry.tsMs,
			kind: entry.kind,
			label: activityKindLabel(entry.kind),
			outcomeLabel: entry.outcome === undefined ? null : activityOutcomeLabel(entry.outcome)
		}));
}

/** Derived counts over the local log (static metrics tab). */
export interface LocalActivityCounts {
	total: number;
	byKind: { kind: string; label: string; count: number }[];
	byLevel: { level: ActivityLevel; count: number }[];
}

/** Per-action and per-level counts derived from the entries. */
export function localActivityCounts(entries: readonly ActivityEntry[]): LocalActivityCounts {
	const levels: ActivityLevel[] = ['error', 'warn', 'info', 'debug'];
	return {
		total: entries.length,
		byKind: ACTIVITY_KINDS.map((kind) => ({
			kind,
			label: activityKindLabel(kind),
			count: entries.reduce((sum, entry) => (entry.kind === kind ? sum + 1 : sum), 0)
		})),
		byLevel: levels.map((level) => ({
			level,
			count: entries.reduce((sum, entry) => (activityLevel(entry) === level ? sum + 1 : sum), 0)
		}))
	};
}
