import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { axe } from 'vitest-axe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MetricsView from '../src/lib/components/metrics/MetricsView.svelte';
import {
	DiagnosticsApiError,
	approvedBaggage,
	formatDurationMs,
	parseErrorsPayload,
	parseTraceDetail,
	parseTracesPayload,
	spanBars,
	type SpanView
} from '#lib/diagnostics/client.js';
import { DiagnosticsController } from '#lib/diagnostics/controller.svelte.js';
import { MetricsController } from '#lib/metrics/controller.svelte.js';
import { parseMetricsPayload } from '#lib/metrics/client.js';

const TRACE = 'a'.repeat(32);
const TRACE_TWO = 'c'.repeat(32);
const ROOT = 'b'.repeat(16);
const CHILD = 'd'.repeat(16);
const T0 = 1_766_000_000_000;

function rawTraces() {
	return {
		enabled: true,
		persistence: 'sqlite_sample',
		boot_id: TRACE,
		generated_at_ms: T0 + 60_000,
		traces: [
			{
				trace_id: TRACE,
				boot_id: TRACE,
				start_at_ms: T0,
				end_at_ms: T0 + 1_100,
				duration_ms: 1_100,
				outcome: 'provider_error',
				status_code: 'error',
				span_count: 2,
				error_count: 1
			},
			{
				trace_id: TRACE_TWO,
				boot_id: TRACE,
				start_at_ms: T0 + 5_000,
				end_at_ms: T0 + 5_250,
				duration_ms: 250,
				outcome: 'ok',
				status_code: 'ok',
				span_count: 2,
				error_count: 0
			},
			// Malformed id: dropped, never rendered.
			{ trace_id: 'not-a-trace', outcome: 'ok', status_code: 'ok' }
		],
		meta: { returned: 3, dropped_traces: 0, pending_traces: 0 },
		limits: {
			retention_ms: 604_800_000,
			max_stored_spans: 20_000,
			max_stored_errors: 5_000,
			max_traces_returned: 100,
			max_errors_returned: 100,
			max_pending_traces: 64
		}
	};
}

function rawDetail() {
	return {
		enabled: true,
		persistence: 'sqlite_sample',
		boot_id: TRACE,
		generated_at_ms: T0 + 60_000,
		trace_id: TRACE,
		baggage: { 'ui.area': 'chat', tenant: 'must-not-render', session: 'nope' },
		spans: [
			{
				span_id: ROOT,
				parent_span_id: null,
				name: 'chat.turn',
				kind: 'server',
				start_at_ms: T0,
				end_at_ms: T0 + 1_100,
				duration_ms: 1_100,
				status_code: 'error',
				status_code_detail: 'provider_error',
				outcome: 'provider_error',
				baggage: { 'ui.area': 'chat', authorization: 'Bearer secret' }
			},
			{
				span_id: CHILD,
				parent_span_id: ROOT,
				name: 'provider.run',
				kind: 'client',
				start_at_ms: T0 + 100,
				end_at_ms: T0 + 1_050,
				duration_ms: 950,
				status_code: 'error',
				status_code_detail: 'provider_error',
				outcome: 'provider_error',
				baggage: { 'ui.area': 'evil-value' }
			},
			// Unknown span name: dropped.
			{
				span_id: 'e'.repeat(16),
				parent_span_id: ROOT,
				name: 'prompt.capture',
				kind: 'client',
				start_at_ms: T0,
				end_at_ms: T0 + 1,
				duration_ms: 1,
				status_code: 'ok',
				status_code_detail: null,
				outcome: 'ok',
				baggage: {}
			}
		],
		errors: [
			{
				id: 7,
				at_ms: T0 + 1_100,
				boot_id: TRACE,
				code: 'provider_error',
				message: 'The provider failed.',
				route: '/api/chat/turns',
				trace_id: TRACE,
				span_id: ROOT
			}
		],
		meta: { returned: 2, dropped_traces: 0, pending_traces: 0 },
		limits: {
			retention_ms: 604_800_000,
			max_stored_spans: 20_000,
			max_stored_errors: 5_000,
			max_traces_returned: 100,
			max_errors_returned: 100,
			max_pending_traces: 64
		}
	};
}

function rawErrors() {
	const detail = rawDetail();
	return {
		enabled: true,
		persistence: 'sqlite_sample',
		boot_id: TRACE,
		generated_at_ms: T0 + 60_000,
		errors: detail.errors,
		meta: { returned: 1, dropped_traces: 0, pending_traces: 0 },
		limits: detail.limits
	};
}

function rawMetrics() {
	return {
		enabled: true,
		persistence: 'sqlite_sample',
		boot_id: TRACE,
		generated_at_ms: T0 + 60_000,
		range: '24h',
		range_start_ms: T0 - 3_600_000,
		range_end_ms: T0 + 60_000,
		series: [],
		meta: {
			series_count: 0,
			points_returned: 0,
			truncated: false,
			dropped_measurements: 0,
			dropped_flush_batches: 0,
			flush_errors: 0,
			pending_series: 0
		},
		limits: {
			retention_ms: 604_800_000,
			max_stored_points: 100_000,
			max_series: 512,
			max_series_per_instrument: 64,
			max_points_returned: 5_000,
			flush_interval_secs: 5,
			histogram_bounds_ms: [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000]
		}
	};
}

function okJson(body: unknown): Response {
	return {
		ok: true,
		status: 200,
		headers: new Headers(),
		body: null,
		json: async () => body
	} as unknown as Response;
}

function errorJson(status: number, code: string, message: string): Response {
	return {
		ok: false,
		status,
		headers: new Headers(),
		body: null,
		json: async () => ({ error: { code, message } })
	} as unknown as Response;
}

function span(overrides: Partial<SpanView> = {}): SpanView {
	return {
		spanId: ROOT,
		parentSpanId: null,
		name: 'chat.turn',
		kind: 'server',
		startAtMs: T0,
		endAtMs: T0 + 100,
		durationMs: 100,
		statusCode: 'ok',
		statusCodeDetail: null,
		outcome: 'ok',
		baggage: {},
		...overrides
	};
}

describe('diagnostics payload parsing', () => {
	it('keeps only well-formed traces and drops malformed rows', () => {
		const payload = parseTracesPayload(rawTraces());
		expect(payload?.traces).toHaveLength(2);
		expect(payload?.traces[0].outcome).toBe('provider_error');
		expect(payload?.traces[0].spanCount).toBe(2);
		expect(parseTracesPayload('nope')).toBeNull();
		expect(parseErrorsPayload(null)).toBeNull();
	});

	it('reduces baggage to the approved ui.area enum member only', () => {
		expect(approvedBaggage({ 'ui.area': 'workspace' })).toEqual({ 'ui.area': 'workspace' });
		expect(approvedBaggage({ 'ui.area': 'evil' })).toEqual({});
		expect(approvedBaggage({ tenant: 'acme', 'ui.area': 'chat' })).toEqual({
			'ui.area': 'chat'
		});
		expect(approvedBaggage('ui.area=chat')).toEqual({});
		expect(approvedBaggage(null)).toEqual({});
	});

	it('drops unknown spans and unapproved baggage from a detail payload', () => {
		const detail = parseTraceDetail(rawDetail());
		expect(detail?.spans).toHaveLength(2);
		expect(detail?.baggage).toEqual({ 'ui.area': 'chat' });
		expect(detail?.spans[0].baggage).toEqual({ 'ui.area': 'chat' });
		// The child span\'s out-of-enum value was dropped, not rendered.
		expect(detail?.spans[1].baggage).toEqual({});
		expect(detail?.errors).toHaveLength(1);
		expect(detail?.errors[0].code).toBe('provider_error');
		const rendered = JSON.stringify(detail);
		expect(rendered).not.toContain('must-not-render');
		expect(rendered).not.toContain('Bearer secret');
		expect(rendered).not.toContain('prompt.capture');
	});
});

describe('duration formatting and waterfall scaling', () => {
	it('formats milliseconds and seconds, keeping invalid input as no-data', () => {
		expect(formatDurationMs(0)).toBe('0 ms');
		expect(formatDurationMs(950)).toBe('950 ms');
		expect(formatDurationMs(1_100)).toBe('1.1 s');
		expect(formatDurationMs(60_000)).toBe('60 s');
		expect(formatDurationMs(-1)).toBe('—');
		expect(formatDurationMs(Number.NaN)).toBe('—');
	});

	it('scales span bars over the trace window with a minimum width', () => {
		const bars = spanBars([
			span({ startAtMs: T0, endAtMs: T0 + 1_000, durationMs: 1_000 }),
			span({
				spanId: CHILD,
				parentSpanId: ROOT,
				name: 'provider.run',
				kind: 'client',
				startAtMs: T0 + 100,
				endAtMs: T0 + 100,
				durationMs: 0
			})
		]);
		expect(bars[0].offsetMs).toBe(0);
		expect(bars[0].leftPct).toBe(0);
		expect(bars[0].widthPct).toBe(100);
		expect(bars[1].offsetMs).toBe(100);
		expect(bars[1].leftPct).toBeCloseTo(10);
		expect(bars[1].widthPct).toBe(1); // zero-duration at least a tick
		expect(spanBars([])).toEqual([]);
		expect(spanBars([span({ startAtMs: T0, endAtMs: T0, durationMs: 0 })])[0].widthPct).toBe(1);
	});
});

describe('DiagnosticsController', () => {
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	it('mints a session and loads traces, detail, and errors', async () => {
		const urls: string[] = [];
		const fetchFn = vi.fn(async (url: unknown) => {
			const target = String(url);
			urls.push(target);
			if (target.includes('/observability/session')) return okJson({ ok: true });
			if (target.includes(`/traces/${TRACE}`)) return okJson(rawDetail());
			if (target.includes('/observability/traces')) return okJson(rawTraces());
			if (target.includes('/observability/errors')) return okJson(rawErrors());
			throw new Error(`unexpected fetch ${target}`);
		});
		const controller = new DiagnosticsController({
			fetchFn: fetchFn as unknown as typeof fetch
		});
		await controller.refreshTraces();
		expect(controller.tracesStatus).toBe('ready');
		expect(controller.traces?.traces).toHaveLength(2);
		await controller.openTrace(TRACE);
		expect(controller.detailStatus).toBe('ready');
		expect(controller.detail?.spans).toHaveLength(2);
		await controller.refreshErrors();
		expect(controller.errorsStatus).toBe('ready');
		expect(controller.errors?.errors).toHaveLength(1);
		expect(urls.some((u) => u.includes('limit=50'))).toBe(true);
	});

	it('maps metrics_disabled onto the disabled state per section', async () => {
		const fetchFn = vi.fn(async (url: unknown) => {
			const target = String(url);
			if (target.includes('/observability/session')) return okJson({ ok: true });
			return errorJson(503, 'metrics_disabled', 'Metrics are not enabled on this server.');
		});
		const controller = new DiagnosticsController({
			fetchFn: fetchFn as unknown as typeof fetch
		});
		await controller.refreshTraces();
		expect(controller.tracesStatus).toBe('disabled');
		expect(controller.tracesError).toContain('not enabled');
		await controller.refreshErrors();
		expect(controller.errorsStatus).toBe('disabled');
	});

	it('surfaces other failures with the server code and message', async () => {
		const fetchFn = vi.fn(async (url: unknown) => {
			const target = String(url);
			if (target.includes('/observability/session')) return okJson({ ok: true });
			return errorJson(503, 'metrics_unavailable', 'Metrics are unavailable.');
		});
		const controller = new DiagnosticsController({
			fetchFn: fetchFn as unknown as typeof fetch
		});
		await controller.refreshTraces();
		expect(controller.tracesStatus).toBe('error');
		expect(controller.tracesError).toBe('Metrics are unavailable.');
	});

	it('keeps the typed error shape for unknown traces', async () => {
		const fetchFn = vi.fn(async (url: unknown) => {
			const target = String(url);
			if (target.includes('/observability/session')) return okJson({ ok: true });
			return errorJson(404, 'trace_not_found', 'Trace not found.');
		});
		const controller = new DiagnosticsController({
			fetchFn: fetchFn as unknown as typeof fetch
		});
		await controller.openTrace(TRACE);
		expect(controller.detailStatus).toBe('error');
		expect(controller.detailError).toBe('Trace not found.');
		expect(new DiagnosticsApiError('x', 'y').code).toBe('x');
	});
});

describe('Diagnostics tabs in MetricsView', () => {
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
	});

	function seededControllers() {
		const metrics = new MetricsController({
			fetchFn: (async () => {
				throw new Error('no network in component test');
			}) as unknown as typeof fetch
		});
		metrics.payload = parseMetricsPayload(rawMetrics());
		metrics.status = 'ready';

		const diagnostics = new DiagnosticsController({
			fetchFn: vi.fn(async (url: unknown) => {
				const target = String(url);
				if (target.includes('/observability/session')) return okJson({ ok: true });
				if (target.includes(`/traces/${TRACE}`)) return okJson(rawDetail());
				if (target.includes('/observability/traces')) return okJson(rawTraces());
				if (target.includes('/observability/errors')) return okJson(rawErrors());
				throw new Error(`unexpected fetch ${target}`);
			}) as unknown as typeof fetch
		});
		diagnostics.traces = parseTracesPayload(rawTraces());
		diagnostics.tracesStatus = 'ready';
		diagnostics.errors = parseErrorsPayload(rawErrors());
		diagnostics.errorsStatus = 'ready';
		return { metrics, diagnostics };
	}

	it('shows selectable trace rows, then the waterfall detail with baggage and linked errors', async () => {
		const { metrics, diagnostics } = seededControllers();
		render(MetricsView, { props: { controller: metrics, diagnostics, onBack: () => undefined } });

		expect(screen.getByRole('heading', { name: 'Diagnostics' })).toBeTruthy();
		await fireEvent.click(screen.getByRole('tab', { name: 'Traces' }));

		// Bounded selectable rows (44px targets via min-h-11 in the panel).
		const rowButton = screen.getByRole('button', { name: `View trace ${TRACE.slice(0, 8)}` });
		expect(rowButton.getAttribute('title')).toBe(TRACE);
		expect(screen.getAllByText('provider_error').length).toBeGreaterThan(0);

		await fireEvent.click(rowButton);
		// Waterfall text equivalents: span table carries offsets/durations.
		// (Inactive tab panels stay in the DOM hidden, so text queries that
		// also appear there use getAllByText.)
		expect((await screen.findAllByText('chat.turn')).length).toBeGreaterThan(0);
		expect(screen.getAllByText('provider.run').length).toBeGreaterThan(0);
		expect(screen.getByText('+100 ms')).toBeTruthy();
		expect(screen.getByText('950 ms')).toBeTruthy();
		// Approved baggage only, and the correlated error.
		expect(screen.getAllByText('ui.area').length).toBeGreaterThan(0);
		expect(screen.getByText('chat')).toBeTruthy();
		expect(screen.getAllByText('The provider failed.').length).toBeGreaterThan(0);
		expect(screen.queryByText(/must-not-render/)).toBeNull();
	});

	it('jumps from an error row to its trace', async () => {
		const { metrics, diagnostics } = seededControllers();
		render(MetricsView, { props: { controller: metrics, diagnostics, onBack: () => undefined } });

		await fireEvent.click(screen.getByRole('tab', { name: 'Errors' }));
		expect(screen.getByText('/api/chat/turns')).toBeTruthy();
		const jump = screen.getByRole('button', { name: `View trace ${TRACE.slice(0, 8)}` });
		await fireEvent.click(jump);
		// The traces tab becomes active and the detail loads through the client.
		expect((await screen.findAllByText('chat.turn')).length).toBeGreaterThan(0);
		expect(screen.getAllByText('ui.area').length).toBeGreaterThan(0);
	});

	it('explains disabled traces and errors plainly', async () => {
		const { metrics } = seededControllers();
		// Opening the tab triggers a load, so the disabled state must come
		// from the server refusal itself, not from seeding.
		const diagnostics = new DiagnosticsController({
			fetchFn: vi.fn(async (url: unknown) => {
				const target = String(url);
				if (target.includes('/observability/session')) return okJson({ ok: true });
				return errorJson(503, 'metrics_disabled', 'Metrics are not enabled on this server.');
			}) as unknown as typeof fetch
		});
		render(MetricsView, { props: { controller: metrics, diagnostics, onBack: () => undefined } });
		await fireEvent.click(screen.getByRole('tab', { name: 'Traces' }));
		expect(await screen.findByText('Metrics are not enabled on this server.')).toBeTruthy();
	});

	it('has no axe violations with the traces tab open', async () => {
		const { metrics, diagnostics } = seededControllers();
		const { container } = render(MetricsView, {
			props: { controller: metrics, diagnostics, onBack: () => undefined }
		});
		await fireEvent.click(screen.getByRole('tab', { name: 'Traces' }));
		await fireEvent.click(screen.getByRole('button', { name: `View trace ${TRACE.slice(0, 8)}` }));
		expect(await screen.findByText('ui.area')).toBeTruthy();
		const results = await axe(container);
		expect(results.violations).toEqual([]);
	});
});
