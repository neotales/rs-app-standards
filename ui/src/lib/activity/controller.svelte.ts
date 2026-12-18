import {
	ACTIVITY_KINDS,
	activityLevel,
	type ActivityEntry,
	type ActivityKind,
	type ActivityLevel,
	type ActivityOutcome
} from './client.js';
import {
	MAX_ACTIVITY_ENTRIES,
	clearActivityStorage,
	loadActivity,
	persistActivity
} from './storage.js';

interface ActivityControllerOptions {
	/** Clock for entry timestamps (tests pin it). */
	nowFn?: () => number;
}

/**
 * Browser-local activity state for the static preview build.
 *
 * Entries are appended only on discrete actions — save, reset, file
 * open, search jump, theme/palette/engine/settings commits, chat turn
 * completion (server mode), and view navigation — never on
 * content/caret changes, so there is no per-keystroke write. Each
 * record persists the bounded log (512 entries) to browser storage;
 * a failed write surfaces `storageError` while the entry stays for
 * this tab. `clear()` empties both the entries and the stored log.
 */
export class ActivityController {
	entries = $state<ActivityEntry[]>([]);
	/** Last storage problem to show, or null when clean. */
	storageError = $state<string | null>(null);

	#nowFn: () => number;
	#nextSeq = 1;
	#loaded = false;

	constructor(options: ActivityControllerOptions = {}) {
		this.#nowFn = options.nowFn ?? Date.now;
	}

	/** (Re)read the stored log. Safe before first render (SSR no-ops). */
	load(): void {
		if (typeof localStorage === 'undefined') return;
		const loaded = loadActivity();
		this.entries = loaded.entries;
		this.#nextSeq = loaded.nextSeq;
		this.storageError = loaded.error;
		this.#loaded = true;
		if (loaded.error !== null) {
			// A real, bounded fact about this browser profile: record it
			// once so the log itself explains the gap. Persisting also
			// repairs a corrupt stored value when writes work.
			this.#append('storage.read_failed', 'storage_error', loaded.error);
		}
	}

	/** Append one closed-vocabulary entry and persist the bounded log. */
	record(kind: ActivityKind, outcome?: ActivityOutcome): void {
		// Never overwrite a stored log we have not read yet (an action
		// can beat the shell's onMount load): read it first.
		if (!this.#loaded && typeof localStorage !== 'undefined') this.load();
		this.#append(kind, outcome, null);
	}

	#append(
		kind: ActivityKind,
		outcome: ActivityOutcome | undefined,
		keepError: string | null
	): void {
		const entry: ActivityEntry = { seq: this.#nextSeq, tsMs: this.#nowFn(), kind };
		this.#nextSeq += 1;
		if (outcome !== undefined) entry.outcome = outcome;
		this.entries = [...this.entries, entry].slice(-MAX_ACTIVITY_ENTRIES);
		if (typeof localStorage === 'undefined') return;
		const persistError = persistActivity(this.entries);
		this.storageError = keepError ?? persistError;
	}

	/** Clear every entry and remove the stored log. */
	clear(): void {
		this.entries = [];
		this.#nextSeq = 1;
		this.#loaded = true;
		this.storageError = typeof localStorage === 'undefined' ? null : clearActivityStorage();
	}

	/** Count of entries of one kind (derived local diagnostics). */
	countByKind(kind: ActivityKind): number {
		return this.entries.reduce((count, entry) => (entry.kind === kind ? count + 1 : count), 0);
	}

	/** Per-kind counts in display order (derived local diagnostics). */
	countsByKind(): { kind: ActivityKind; count: number }[] {
		return ACTIVITY_KINDS.map((kind) => ({ kind, count: this.countByKind(kind) }));
	}

	/** Count of entries at one derived level. */
	countByLevel(level: ActivityLevel): number {
		return this.entries.reduce(
			(count, entry) => (activityLevel(entry) === level ? count + 1 : count),
			0
		);
	}

	/** Timestamp of the newest entry, or null when empty. */
	get lastTsMs(): number | null {
		const last = this.entries[this.entries.length - 1];
		return last ? last.tsMs : null;
	}
}
