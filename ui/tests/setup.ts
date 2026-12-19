/**
 * jsdom gaps used by Bits primitives in component tests.
 *
 * Bits Command scrolls the highlighted item into view; jsdom has no layout
 * engine and leaves `scrollIntoView` undefined, which surfaces as an
 * unhandled rejection — test noise, since the behaviour under test (theme
 * selection) is unaffected. Stub it as a no-op for the whole suite.
 */
if (typeof Element !== 'undefined' && typeof Element.prototype.scrollIntoView !== 'function') {
	Element.prototype.scrollIntoView = () => {};
}

/**
 * jsdom has no ResizeObserver. Bits popper layers (tooltips, popovers) and the
 * personal-background strength slider
 * construct one when their content mounts and surface the missing
 * constructor as an unhandled rejection. Stub a no-op observer with
 * the standard surface; layout-dependent behaviour stays untested in
 * jsdom and is verified in a real browser instead.
 */
if (typeof globalThis.ResizeObserver !== 'function') {
	class ResizeObserverStub {
		observe(): void {}
		unobserve(): void {}
		disconnect(): void {}
	}
	Object.defineProperty(globalThis, 'ResizeObserver', {
		value: ResizeObserverStub,
		configurable: true,
		writable: true
	});
}

/**
 * jsdom has no Web Locks API. Production code fails closed (memory-only
 * history) when `navigator.locks` is missing, so tests install an
 * in-memory serializing LockManager with the same exclusive-request
 * contract. Tests for the unavailable-coordination path inject
 * `locks: null` into the controller explicitly.
 */
if (typeof navigator !== 'undefined' && !('locks' in navigator)) {
	let tail: Promise<unknown> = Promise.resolve();
	const locks = {
		request: (
			name: string,
			optionsOrCallback: unknown,
			callback?: (lock: { name: string }) => unknown
		) => {
			const fn = (
				typeof optionsOrCallback === 'function' ? optionsOrCallback : callback
			) as (lock: { name: string }) => unknown;
			const run = () => fn({ name });
			const result = tail.then(run, run);
			tail = result.then(
				() => undefined,
				() => undefined
			);
			return result;
		}
	};
	Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
}
