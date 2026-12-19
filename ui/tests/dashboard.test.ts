import { describe, expect, it } from 'vitest';
import {
	DASHBOARD_STORAGE_KEY,
	DEFAULT_DASHBOARD,
	exportDashboardYaml,
	utf8ByteLength,
	withinCanonicalByteCap,
	isSafeDashboardUrl,
	loadDashboard,
	parseDashboardYaml,
	saveDashboard,
	validateDashboardConfig,
	type DashboardStorage
} from '#lib/dashboard/index.js';
import { defaultDashboard } from '#lib/dashboard/sample.js';

/** In-memory storage double with a quota switch. */
function fakeStorage(initial?: string) {
	const map = new Map<string, string>(initial ? [[DASHBOARD_STORAGE_KEY, initial]] : []);
	const storage: DashboardStorage & { failWrites: boolean } = {
		failWrites: false,
		getItem: (key) => map.get(key) ?? null,
		setItem: (key, value) => {
			if (storage.failWrites) throw new Error('QuotaExceededError');
			map.set(key, value);
		},
		removeItem: (key) => map.delete(key)
	};
	return storage;
}

const EXAMPLE = `version: 1
title: Home
widgets:
  - id: launch
    kind: launcher
    width: 8
    title: Launch
  - id: activity
    kind: area-chart
    width: 8
    title: Activity
  - id: today
    kind: checklist
    width: 4
    title: Today
  - id: files
    kind: recent-files
    width: 8
    title: Recent workspace files
`;

describe('dashboard YAML v1 contract', () => {
	it('parses the user-facing example with chart widgets needing no settings', () => {
		const result = parseDashboardYaml(EXAMPLE);
		expect(result.ok).toBe(true);
		if (!result.ok) throw new Error(result.errors.join('; '));
		const byId = Object.fromEntries(result.config.widgets.map((w) => [w.id, w]));
		expect(byId.launch.settings).toMatchObject({ links: expect.any(Array) });
		expect((byId.launch.settings as { links: unknown[] }).links.length).toBeGreaterThan(0);
		expect(byId.activity.settings).toEqual({});
		expect(byId.files.settings).toEqual({ limit: 6 });
		expect(byId.today.settings).toMatchObject({ items: expect.any(Array) });
	});

	it('canonical export round-trips through parse unchanged', () => {
		const first = parseDashboardYaml(EXAMPLE);
		if (!first.ok) throw new Error(first.errors.join('; '));
		const exported = exportDashboardYaml(first.config);
		// Stable key order at the root and per widget.
		expect(exported.indexOf('version:')).toBeLessThan(exported.indexOf('title:'));
		expect(exported.indexOf('title:')).toBeLessThan(exported.indexOf('widgets:'));
		expect(exported.indexOf('id: launch')).toBeLessThan(exported.indexOf('kind: launcher'));
		expect(exported.indexOf('kind: launcher')).toBeLessThan(exported.indexOf('width: 8'));
		const second = parseDashboardYaml(exported);
		expect(second).toEqual(first);
	});

	it('the default dashboard survives an export/import round-trip', () => {
		const exported = exportDashboardYaml(defaultDashboard());
		expect(parseDashboardYaml(exported)).toEqual({
			ok: true,
			config: DEFAULT_DASHBOARD
		});
	});

	it.each([
		['unknown version', EXAMPLE.replace('version: 1', 'version: 2'), /version/],
		['unknown root key', `${EXAMPLE}extra: true\n`, /extra.*unknown key/],
		['multiple documents', `${EXAMPLE}---\nversion: 1\n`, /exactly one/],
		['duplicate keys', 'version: 1\nversion: 1\ntitle: X\nwidgets: []\n', /[Uu]nique/],
		[
			'anchor and alias',
			'version: 1\ntitle: &t X\nwidgets:\n  - id: n\n    kind: notes\n    width: 4\n    title: *t\n',
			/anchors|aliases|tags/
		],
		['explicit tag', 'version: 1\ntitle: !!str Home\nwidgets: []\n', /tags are not allowed/],
		[
			'unsafe link scheme',
			'version: 1\ntitle: X\nwidgets:\n  - id: l\n    kind: launcher\n    width: 4\n    title: L\n    settings:\n      links:\n        - label: Bad\n          url: "javascript:alert(1)"\n',
			/guib|\.url/
		],
		[
			'duplicate widget ids',
			'version: 1\ntitle: X\nwidgets:\n  - id: a\n    kind: notes\n    width: 4\n    title: A\n  - id: a\n    kind: notes\n    width: 4\n    title: B\n',
			/duplicate/
		],
		['bad width', EXAMPLE.replace('width: 8', 'width: 5'), /width/],
		[
			'unknown settings key for chart',
			'version: 1\ntitle: X\nwidgets:\n  - id: c\n    kind: area-chart\n    width: 8\n    title: C\n    settings:\n      source: evil\n',
			/settings\.source.*unknown key/
		],
		['overlong title', `version: 1\ntitle: ${'x'.repeat(81)}\nwidgets: []\n`, /title/],
		['not a mapping', '- just\n- a\n- list\n', /must be a mapping/],
		['malformed yaml', 'version: [1,\n', /document/]
	])('rejects %s without producing a config', (_name, yaml, pattern) => {
		const result = parseDashboardYaml(yaml);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.join('\n')).toMatch(pattern);
	});

	it('rejects a document over 64 KiB', () => {
		const big = `${EXAMPLE}# ${'x'.repeat(70 * 1024)}\n`;
		const result = parseDashboardYaml(big);
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.join('\n')).toMatch(/exceeds 65536 bytes/);
	});

	it('only known internal routes or credential-free HTTPS are safe links', () => {
		for (const ok of [
			'/',
			'/chat',
			'/components/charts',
			'/layouts/overview',
			'https://example.com/x?y=1'
		]) {
			expect(isSafeDashboardUrl(ok), ok).toBe(true);
		}
		for (const bad of [
			'http://example.com',
			'https://user:pass@example.com',
			'//example.com',
			'/admin',
			'/components/../chat',
			'javascript:alert(1)',
			'data:text/html,x',
			'https://exa mple.com',
			'relative/path',
			'/chat?x=1'
		]) {
			expect(isSafeDashboardUrl(bad), bad).toBe(false);
		}
	});

	it('validateDashboardConfig rejects unknown nested keys and bad kinds', () => {
		const result = validateDashboardConfig({
			version: 1,
			title: 'X',
			widgets: [{ id: 'a', kind: 'nope', width: 4, title: 'A', bogus: 1 }]
		});
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.errors.join('\n')).toMatch(/bogus.*unknown key/);
		expect(result.errors.join('\n')).toMatch(/unknown widget kind/);
	});
});

describe('dashboard browser-local storage', () => {
	it('saves and reloads through the dedicated key', () => {
		const storage = fakeStorage();
		expect(saveDashboard(defaultDashboard(), storage)).toEqual({ ok: true });
		expect(storage.getItem(DASHBOARD_STORAGE_KEY)).toContain('"version":1');
		expect(loadDashboard(storage).config).toEqual(DEFAULT_DASHBOARD);
	});

	it('a quota failure preserves the previously saved dashboard', () => {
		const storage = fakeStorage();
		expect(saveDashboard(defaultDashboard(), storage).ok).toBe(true);
		storage.failWrites = true;
		const changed = defaultDashboard();
		changed.title = 'Changed';
		const result = saveDashboard(changed, storage);
		expect(result.ok).toBe(false);
		expect(loadDashboard(storage).config?.title).toBe(DEFAULT_DASHBOARD.title);
	});

	it('import rejects a compact document whose canonical form exceeds the byte cap', () => {
		// Flow-style source with escaped newlines: 52,837 bytes (under the
		// cap), but canonical block export expands line indentation and
		// exceeds 220k bytes. Import must refuse at preview/apply time,
		// not defer the failure to Save.
		const itemText = 'x\n'.repeat(60);
		let source = 'version: 1\ntitle: X\nwidgets:\n';
		for (let w = 0; w < 8; w++) {
			const items = Array.from(
				{ length: 32 },
				() => `{text: ${JSON.stringify(itemText)}, done: false}`
			).join(',');
			source += `  - {id: c${w}, kind: checklist, width: 4, title: T${w}, settings: {items: [${items}]}}\n`;
		}
		expect(utf8ByteLength(source)).toBeLessThan(65536);
		// The document is schema-valid once normalized (defaults aside),
		// so the rejection must come from the canonical byte cap.
		const result = parseDashboardYaml(source);
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.errors.join('\n')).toMatch(
				/canonical YAML exceeds 65536 UTF-8 bytes after normalization/
			);
		}
	});

	it('a config just under the canonical byte cap imports and round-trips', () => {
		// Tune 32 notes widgets so the canonical export lands within a
		// few hundred bytes of the cap, then verify acceptance + round-trip.
		const build = (perWidget: number) => ({
			version: 1 as const,
			title: 'Boundary',
			widgets: Array.from({ length: 32 }, (_, i) => ({
				id: `note-${i}`,
				kind: 'notes' as const,
				width: 4 as const,
				title: `N${i}`,
				settings: { text: 'x'.repeat(perWidget) }
			}))
		});
		const emptyLen = utf8ByteLength(exportDashboardYaml(build(0)));
		const perWidget = Math.min(2000, Math.floor((65536 - 128 - emptyLen) / 32));
		const config = build(perWidget);
		const canonical = exportDashboardYaml(config);
		expect(utf8ByteLength(canonical)).toBeLessThanOrEqual(65536);
		expect(utf8ByteLength(canonical)).toBeGreaterThan(65536 - 1024);
		const reparsed = parseDashboardYaml(canonical);
		expect(reparsed).toEqual({ ok: true, config });
	});

	it('canonical byte cap refuses multibyte-heavy configs and preserves prior save', () => {
		// 32 notes widgets × 2000 multibyte chars: schema-valid, but the
		// canonical YAML far exceeds the 64 KiB import cap.
		const heavy = defaultDashboard();
		heavy.widgets = Array.from({ length: 32 }, (_, i) => ({
			id: `note-${i}`,
			kind: 'notes' as const,
			width: 4 as const,
			title: `N${i}`,
			settings: { text: 'é'.repeat(2000) }
		}));
		expect(validateDashboardConfig(heavy).ok).toBe(true);
		expect(withinCanonicalByteCap(heavy)).toBe(false);
		expect(() => exportDashboardYaml(heavy)).toThrow(/exceeds 65536 UTF-8 bytes/);

		const storage = fakeStorage();
		expect(saveDashboard(defaultDashboard(), storage).ok).toBe(true);
		const refused = saveDashboard(heavy, storage);
		expect(refused.ok).toBe(false);
		if (!refused.ok) expect(refused.error).toMatch(/could not be re-imported/);
		// Prior saved data preserved.
		expect(loadDashboard(storage).config?.title).toBe(DEFAULT_DASHBOARD.title);
	});

	it('deeply nested YAML is a validation error, never a stack overflow', () => {
		const deep = `[${'['.repeat(200)}${']'.repeat(200)}]`;
		const yaml = `version: 1\ntitle: X\nwidgets: ${deep}\n`;
		const result = parseDashboardYaml(yaml);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.errors.join('\n')).toMatch(/nesting exceeds|must be a mapping/);

		// Extreme depth within the byte cap must also return, not throw.
		const extreme = `[${'['.repeat(5000)}${']'.repeat(5000)}]`;
		expect(() => parseDashboardYaml(`version: 1\ntitle: X\nwidgets: ${extreme}\n`)).not.toThrow();
		const extremeResult = parseDashboardYaml(`version: 1\ntitle: X\nwidgets: ${extreme}\n`);
		expect(extremeResult.ok).toBe(false);

		// Schema-side depth check is iterative too.
		let nested: unknown = 1;
		for (let i = 0; i < 5000; i++) nested = [nested];
		const validated = validateDashboardConfig(nested);
		expect(validated.ok).toBe(false);
		if (!validated.ok) expect(validated.errors[0]).toMatch(/nesting exceeds/);
	});

	it('duplicate launcher links parse (rendering keys by position)', () => {
		const result = parseDashboardYaml(`version: 1
title: X
widgets:
  - id: l
    kind: launcher
    width: 8
    title: L
    settings:
      links:
        - label: Same
          url: /chat
          icon: message
        - label: Same
          url: /chat
          icon: message
`);
		expect(result.ok).toBe(true);
	});

	it('corrupt stored data falls back with an error, never a throw', () => {
		const storage = fakeStorage('{not json');
		const loaded = loadDashboard(storage);
		expect(loaded.config).toBeNull();
		expect(loaded.error).toMatch(/could not be read/);
	});
});
