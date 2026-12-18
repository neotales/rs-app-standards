/**
 * In-memory TypeScript project over a workspace snapshot.
 *
 * Runs the real TypeScript language service (`typescript` package)
 * against a `CompilerHost` backed only by the caller's draft texts
 * plus the bundled library declaration texts (`ts-lib-files.ts`):
 * no disk, no network, no `eval`. Relative imports resolve inside
 * the snapshot, including the `.js` → `.ts` substitution bundler
 * resolution performs (`./lib/storage.js` finds `src/lib/storage.ts`),
 * and explicit `.ts` extensions work via `allowImportingTsExtensions`.
 *
 * This module runs inside the lazy TS worker (`ts-worker.ts`); it is
 * also exercised headlessly by tests. It must never be imported by
 * the main bundle graph — the compiler and lib texts are megabytes.
 */
import ts from 'typescript';
import { TS_DEFAULT_LIB_FILE, TS_LIB_TEXTS } from './ts-lib-files.js';
import type { TsCompletion, TsDiagnostic } from './ts-intelligence.js';
import { boundSnapshot } from './ts-bounds.js';

const ROOT = '/workspace';
const LIB_ROOT = '/libs';

/** Virtual absolute path for a workspace-relative snapshot path. */
function virtualPath(path: string): string {
	return `${ROOT}/${path}`;
}

/** Workspace-relative path for a virtual path, or null outside the root. */
function workspacePath(fileName: string): string | null {
	if (!fileName.startsWith(`${ROOT}/`)) return null;
	return fileName.slice(ROOT.length + 1);
}

const COMPILER_OPTIONS: ts.CompilerOptions = {
	target: ts.ScriptTarget.ES2022,
	module: ts.ModuleKind.ESNext,
	moduleResolution: ts.ModuleResolutionKind.Bundler,
	jsx: ts.JsxEmit.Preserve,
	allowJs: true,
	checkJs: true,
	strict: false,
	noEmit: true,
	allowImportingTsExtensions: true,
	skipLibCheck: true,
	types: [],
	esModuleInterop: true,
	forceConsistentCasingInFileNames: true
};

const MODULE_SUFFIXES = ['', '.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mjs', '.mts', '.cjs', '.cts'];

/**
 * One snapshot-backed language service. `update` swaps the draft
 * texts; the language service notices version changes per file and
 * reuses unchanged parses/programs between requests.
 */
export class TsProject {
	#files = new Map<string, string>();
	#versions = new Map<string, string>();
	#versionSeq = 0;
	#service: ts.LanguageService;

	constructor(files: Readonly<Record<string, string>>, activePath?: string) {
		this.update(files, activePath);
		const host: ts.LanguageServiceHost = {
			getScriptFileNames: () => [...this.#files.keys()].map(virtualPath),
			getScriptVersion: (fileName) => {
				const path = workspacePath(fileName);
				return path === null ? '0' : (this.#versions.get(path) ?? '0');
			},
			getScriptSnapshot: (fileName) => {
				// Snapshots must cover the bundled libs too: the
				// language service reads every file (default lib and
				// its reference chain included) through this hook, and
				// in a worker there is no `ts.sys` fallback to disk.
				const path = workspacePath(fileName);
				const content =
					path !== null ? this.#files.get(path) : TS_LIB_TEXTS[fileName.slice(LIB_ROOT.length + 1)];
				return content === undefined ? undefined : ts.ScriptSnapshot.fromString(content);
			},
			getCurrentDirectory: () => ROOT,
			getCompilationSettings: () => COMPILER_OPTIONS,
			getDefaultLibFileName: () => `${LIB_ROOT}/${TS_DEFAULT_LIB_FILE}`,
			fileExists: (fileName) => {
				const path = workspacePath(fileName);
				if (path !== null) return this.#files.has(path);
				return TS_LIB_TEXTS[fileName.slice(LIB_ROOT.length + 1)] !== undefined;
			},
			readFile: (fileName) => {
				const path = workspacePath(fileName);
				if (path !== null) return this.#files.get(path);
				return TS_LIB_TEXTS[fileName.slice(LIB_ROOT.length + 1)];
			},
			// The language service normally resolves through the host
			// filesystem hooks above; making relative resolution
			// explicit keeps the .js -> .ts substitution (and explicit
			// .ts imports) working with no real filesystem behind it.
			resolveModuleNameLiterals: (literals, containingFile) =>
				literals.map((literal) => ({
					resolvedModule: this.#resolveModule(literal.text, containingFile)
				}))
		};
		this.#service = ts.createLanguageService(host, ts.createDocumentRegistry());
	}

	/**
	 * Replace the snapshot texts (bounded like the client side, with
	 * the active file reserved first). Script versions are monotonic
	 * per exact content change: a changed text always gets a fresh
	 * version (hashes collide — equal-length edits such as
	 * `value1rx` → `value30x` hash identically under djb2 and used to
	 * leave the language service serving stale state), unchanged
	 * texts keep theirs, and a removed-then-readded path gets a new
	 * version even when its text matches the pre-removal one.
	 */
	update(files: Readonly<Record<string, string>>, activePath?: string): void {
		const bounded = boundSnapshot(files, activePath);
		const next = new Map<string, string>();
		for (const [path, content] of Object.entries(bounded)) {
			if (path.startsWith('/') || path.includes('..')) continue;
			next.set(path, content);
		}
		for (const path of [...this.#files.keys()]) {
			if (!next.has(path)) {
				this.#files.delete(path);
				this.#versions.delete(path);
			}
		}
		for (const [path, content] of next) {
			if (this.#files.get(path) !== content) {
				this.#files.set(path, content);
				this.#versions.set(path, String(++this.#versionSeq));
			}
		}
	}

	#resolveModule(moduleName: string, containingFile: string): ts.ResolvedModuleFull | undefined {
		if (!moduleName.startsWith('./') && !moduleName.startsWith('../')) return undefined;
		const containingDir = containingFile.slice(0, containingFile.lastIndexOf('/'));
		const joined = `${containingDir}/${moduleName}`;
		const segments: string[] = [];
		for (const segment of joined.split('/')) {
			if (segment === '' || segment === '.') continue;
			if (segment === '..') segments.pop();
			else segments.push(segment);
		}
		const base = `/${segments.join('/')}`;
		const candidates: string[] = MODULE_SUFFIXES.map((suffix) => base + suffix);
		if (base.endsWith('.js')) {
			candidates.unshift(
				`${base.slice(0, -3)}.ts`,
				`${base.slice(0, -3)}.tsx`,
				`${base.slice(0, -3)}.d.ts`
			);
		}
		for (const suffix of MODULE_SUFFIXES) {
			if (suffix !== '') candidates.push(`${base}/index${suffix}`);
		}
		for (const candidate of candidates) {
			const path = workspacePath(candidate);
			if (path !== null && this.#files.has(path)) {
				return {
					resolvedFileName: candidate,
					extension: candidate.endsWith('.d.ts')
						? ts.Extension.Dts
						: candidate.endsWith('.tsx')
							? ts.Extension.Tsx
							: candidate.endsWith('.ts') ||
								  candidate.endsWith('.mts') ||
								  candidate.endsWith('.cts')
								? ts.Extension.Ts
								: candidate.endsWith('.jsx')
									? ts.Extension.Jsx
									: ts.Extension.Js,
					isExternalLibraryImport: false
				};
			}
		}
		return undefined;
	}

	#toDiagnostics(diagnostics: readonly ts.Diagnostic[]): TsDiagnostic[] {
		const results: TsDiagnostic[] = [];
		for (const diagnostic of diagnostics) {
			if (diagnostic.start === undefined) continue;
			const length = diagnostic.length ?? 0;
			results.push({
				message: ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '),
				severity: diagnostic.category === ts.DiagnosticCategory.Warning ? 'warning' : 'error',
				startOffset: diagnostic.start,
				endOffset: diagnostic.start + length
			});
		}
		return results;
	}

	/** Syntax + semantic diagnostics for one snapshot file. */
	diagnostics(path: string): TsDiagnostic[] {
		if (!this.#files.has(path)) return [];
		const fileName = virtualPath(path);
		try {
			return this.#toDiagnostics([
				...this.#service.getSyntacticDiagnostics(fileName),
				...this.#service.getSemanticDiagnostics(fileName)
			]);
		} catch {
			return [];
		}
	}

	/** Completions at a UTF-16 offset in one snapshot file. */
	completions(path: string, offset: number): TsCompletion[] {
		if (!this.#files.has(path)) return [];
		try {
			const result = this.#service.getCompletionsAtPosition(virtualPath(path), offset, {});
			if (!result) return [];
			const items: TsCompletion[] = [];
			for (const entry of result.entries) {
				if (entry.name.startsWith('__')) continue;
				items.push({
					label: entry.name,
					kind: entry.kind,
					insertText: entry.insertText ?? entry.name,
					detail: entry.kind
				});
				if (items.length >= 200) break;
			}
			return items;
		} catch {
			return [];
		}
	}

	/** Quick-info (hover) text at a UTF-16 offset, or null when empty. */
	hover(path: string, offset: number): string | null {
		if (!this.#files.has(path)) return null;
		try {
			const info = this.#service.getQuickInfoAtPosition(virtualPath(path), offset);
			if (!info) return null;
			const parts: string[] = [];
			const display = ts.displayPartsToString(info.displayParts).trim();
			if (display !== '') parts.push(display);
			if (info.documentation) {
				const docs = ts.displayPartsToString(info.documentation).trim();
				if (docs !== '') parts.push(docs);
			}
			return parts.length > 0 ? parts.join('\n\n') : null;
		} catch {
			return null;
		}
	}
}
