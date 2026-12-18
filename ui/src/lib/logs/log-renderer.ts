import { sanitizeLogSegments, type LogRecord, type LogSegment } from './client.js';

/**
 * Renderer seam between log records and a log view.
 *
 * The only renderer today is {@link safeTextLogRenderer}: the record's
 * already-sanitized segments, re-checked through
 * `sanitizeLogSegments`, rendered as plain text spans. A Ghostty WASM
 * renderer is **not** adopted — feasibility was documented without a
 * browser proof (see the runtime-feasibility report in the project
 * scratch notes), and any future adapter must first prove, in a real
 * browser, lazy same-origin WASM loading, non-focus-stealing
 * read-only behaviour (no input, no link activation), no OSC/control
 * passthrough beyond the SGR allowlist, an accessible selectable text
 * fallback, keyboard scrolling, and clean disposal. Until such a
 * proof passes independent review, the safe text renderer stays the
 * default everywhere a record is shown.
 */
export interface LogRendererAdapter {
	/** Sanitized styled segments to render for one record (text only). */
	segmentsFor(record: LogRecord): LogSegment[];
}

/** Default renderer: re-sanitized segments, rendered as text spans. */
export const safeTextLogRenderer: LogRendererAdapter = {
	segmentsFor(record: LogRecord): LogSegment[] {
		return sanitizeLogSegments(record.segments);
	}
};
