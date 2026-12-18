import { stripTerminalControls, type LogRecord } from './client.js';
import { parseSgrSegments } from './ansi.js';

/**
 * Clearly-labelled example pipeline stream for the static build.
 *
 * These are representative, hand-written lines (with ANSI SGR styling
 * in the raw text) used only to exercise the output-only log viewer:
 * nothing runs a pipeline, no command is executed, and no real log
 * source is implied. Trace ids are obviously-example labels shared
 * only inside this fixed sample set, so an example error can be shown
 * in the example log without inventing any correlation with real
 * records. The set is bounded (a fixed short list) and every line is
 * parsed through the same SGR allowlist as server segments.
 */

/** Example trace label A (sample data only, never a server trace id). */
export const PIPELINE_EXAMPLE_TRACE_A = 'example-trace-a';

/** Example trace label B (sample data only, never a server trace id). */
export const PIPELINE_EXAMPLE_TRACE_B = 'example-trace-b';

interface ExampleLine {
	offsetMs: number;
	level: LogRecord['level'];
	ansi: string;
	traceId: string;
	fields: LogRecord['fields'];
}

const EXAMPLE_TARGET = 'example.pipeline';

const EXAMPLE_LINES: readonly ExampleLine[] = [
	{
		offsetMs: 0,
		level: 'info',
		ansi: '\u001b[1mworkspace sample loaded\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_A,
		fields: { step: 'load' }
	},
	{
		offsetMs: 40,
		level: 'debug',
		ansi: '\u001b[2mcached routes warmed\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_A,
		fields: {}
	},
	{
		offsetMs: 90,
		level: 'trace',
		ansi: '\u001b[2;3mspan provider.run started\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_A,
		fields: { span: 'provider.run' }
	},
	{
		offsetMs: 150,
		level: 'info',
		ansi: '\u001b[32mready\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_A,
		fields: {}
	},
	{
		offsetMs: 210,
		level: 'trace',
		ansi: '\u001b[2mspan provider.run token\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_A,
		fields: { span: 'provider.run' }
	},
	{
		offsetMs: 300,
		level: 'warn',
		ansi: '\u001b[33mretry scheduled\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_B,
		fields: { attempt: 1, code: 'timeout' }
	},
	{
		offsetMs: 380,
		level: 'error',
		ansi: '\u001b[1;31msample provider failure\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_A,
		fields: { code: 'provider_error' }
	},
	{
		offsetMs: 450,
		level: 'info',
		ansi: '\u001b[38;2;217;119;6mexample amber note\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_B,
		fields: {}
	},
	{
		offsetMs: 520,
		level: 'debug',
		ansi: '\u001b[2mflush window closed\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_B,
		fields: {}
	},
	{
		offsetMs: 610,
		level: 'error',
		ansi: '\u001b[1;31msample timed out\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_B,
		fields: { code: 'timeout' }
	},
	{
		offsetMs: 700,
		level: 'trace',
		ansi: '\u001b[3mspan chat.turn ended\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_A,
		fields: { span: 'chat.turn' }
	},
	{
		offsetMs: 780,
		level: 'info',
		ansi: '\u001b[1mdone\u001b[0m',
		traceId: PIPELINE_EXAMPLE_TRACE_B,
		fields: { step: 'finish' }
	}
];

/**
 * Builds the bounded example records starting at `nowMs`. Segments
 * come from the SGR allowlist parser; `line` is the plain-text form
 * (for copy) with every control stripped.
 */
export function pipelineExampleRecords(nowMs: number): LogRecord[] {
	return EXAMPLE_LINES.map((line, index) => {
		const plain = stripTerminalControls(line.ansi);
		const fieldSuffix = Object.entries(line.fields)
			.map(([key, value]) => ` ${key}=${String(value)}`)
			.join('');
		return {
			seq: index + 1,
			tsMs: nowMs + line.offsetMs,
			level: line.level,
			target: EXAMPLE_TARGET,
			message: plain,
			fields: { ...line.fields },
			traceId: line.traceId,
			segments: parseSgrSegments(line.ansi),
			line: `${line.level.toUpperCase()} ${EXAMPLE_TARGET} ${plain}${fieldSuffix} trace_id=${line.traceId}`
		};
	});
}

/** One error row derived from the example records (labelled sample data). */
export interface PipelineExampleError {
	atMs: number;
	code: string;
	message: string;
	traceId: string;
}

/** Error-level rows of the example set, in stream order. */
export function pipelineExampleErrors(records: readonly LogRecord[]): PipelineExampleError[] {
	return records
		.filter((record) => record.level === 'error')
		.map((record) => ({
			atMs: record.tsMs,
			code: typeof record.fields.code === 'string' ? record.fields.code : 'error',
			message: record.message,
			traceId: record.traceId ?? ''
		}));
}
