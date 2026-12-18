/**
 * Layered Escape handling for surfaces (sheets, log docks) that host
 * bits-ui popups (Select, DropdownMenu, AlertDialog).
 *
 * bits-ui's escape layers resolve Escape at the document bubble phase:
 * only the topmost layer responds and it calls `preventDefault()` —
 * but it does not stop propagation, so a plain window listener behind
 * the surface (e.g. an older pane's Escape-to-close) would still fire.
 * Surfaces therefore intercept Escape in the **capture** phase, but
 * only to shield: when a nested layer is open, the original event is
 * stopped and a marked synthetic Escape is re-dispatched to the same
 * target, where the topmost bits layer dismisses first and a one-shot
 * document-bubble shield (registered after the layer's own listener)
 * then stops the event before any window listener can see it. When no
 * nested layer is open, the surface closes itself the same way, so
 * Escape never leaks to whatever is behind the surface.
 */

/** Bits popup layers that must dismiss before the surface itself closes. */
const NESTED_LAYER_SELECTOR =
	'[data-slot="select-content"][data-state="open"],' +
	'[data-slot="dropdown-menu-content"][data-state="open"],' +
	'[data-slot="dropdown-menu-sub-content"][data-state="open"],' +
	'[data-slot="alert-dialog-content"][data-state="open"]';

/** Popup elements an Escape target may legitimately sit inside (portalled). */
const LAYER_ELEMENT_SELECTOR =
	'[data-slot="select-content"],[data-slot="dropdown-menu-content"],' +
	'[data-slot="dropdown-menu-sub-content"],[data-slot="alert-dialog-content"]';

const PASS_THROUGH = Symbol('layered-escape-pass-through');

type MarkedEvent = KeyboardEvent & { [PASS_THROUGH]?: boolean };

/** Whether a nested bits popup layer is currently open anywhere. */
export function hasOpenNestedLayer(): boolean {
	return document.querySelector(NESTED_LAYER_SELECTOR) !== null;
}

/** Whether `target` sits inside the surface or inside a portalled popup layer. */
export function isInsideSurface(target: EventTarget | null, surface: Element | null): boolean {
	if (!(target instanceof Element)) return false;
	if (surface?.contains(target)) return true;
	return target.closest(LAYER_ELEMENT_SELECTOR) !== null;
}

function isPassThrough(event: KeyboardEvent): boolean {
	return (event as MarkedEvent)[PASS_THROUGH] === true;
}

/**
 * Re-delivers an Escape to `target` for the topmost bits layer to
 * handle, shielding every listener at and beyond `document` bubble
 * that registered after the layer's own handler (window listeners
 * behind the surface included).
 */
function passThroughEscape(target: EventTarget | null): void {
	const event = new KeyboardEvent('keydown', {
		key: 'Escape',
		code: 'Escape',
		bubbles: true,
		cancelable: true
	});
	Object.defineProperty(event, PASS_THROUGH, { value: true });
	const shield = (shieldEvent: KeyboardEvent) => {
		if (isPassThrough(shieldEvent)) shieldEvent.stopImmediatePropagation();
	};
	document.addEventListener('keydown', shield);
	try {
		(target ?? document.body).dispatchEvent(event);
	} finally {
		document.removeEventListener('keydown', shield);
	}
}

/**
 * Capture-phase Escape policy for one surface. Call from a window
 * `keydowncapture` handler with whether the event target is inside the
 * surface (`isInsideSurface`) and the surface's own close action:
 * nested layers dismiss first; otherwise the surface closes. Either
 * way the event never reaches listeners behind the surface.
 *
 * Synthetic pass-through events (from a sibling surface's handler for
 * the same press) are ignored here and handled by the shield.
 */
export function layeredEscape(
	event: KeyboardEvent,
	inside: boolean,
	onCloseSurface: () => void
): void {
	if (event.key !== 'Escape' || !inside || isPassThrough(event)) return;
	event.preventDefault();
	event.stopPropagation();
	if (hasOpenNestedLayer()) passThroughEscape(event.target);
	else onCloseSurface();
}
