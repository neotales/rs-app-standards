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
