import { render } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Harness from './holiday-motion-harness.svelte';

function stubMatchMedia(reducedMotion: boolean): void {
	window.matchMedia = ((query: string) => ({
		matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
		media: query,
		addEventListener: () => {},
		removeEventListener: () => {}
	})) as unknown as typeof window.matchMedia;
}

describe('holiday motion opt-in', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('never starts snow or flight on the default system setting', () => {
		stubMatchMedia(false);
		const { container } = render(Harness, { props: { motion: 'system' } });
		expect(container.querySelector('[data-vael-part="holiday-snow"]')).toBeNull();
		expect(container.querySelector('[data-vael-part="holiday-flight"]')).toBeNull();
	});

	it('never starts snow or flight when motion is reduced', () => {
		stubMatchMedia(false);
		const { container } = render(Harness, { props: { motion: 'reduced' } });
		expect(container.querySelector('[data-vael-part="holiday-snow"]')).toBeNull();
		expect(container.querySelector('[data-vael-part="holiday-flight"]')).toBeNull();
	});

	it('shows snow only with explicit allowed motion', () => {
		stubMatchMedia(false);
		const { container } = render(Harness, { props: { motion: 'allowed' } });
		expect(container.querySelector('[data-vael-part="holiday-snow"]')).toBeTruthy();
		// Flight starts on a timer after mount; snow is the immediate proof.
		expect(container.querySelector('[data-vael-part="holiday-flight"]')).toBeNull();
	});

	it('shows no snow with explicit allowed motion under OS reduced motion', () => {
		stubMatchMedia(true);
		const { container } = render(Harness, { props: { motion: 'allowed' } });
		expect(container.querySelector('[data-vael-part="holiday-snow"]')).toBeNull();
		expect(container.querySelector('[data-vael-part="holiday-flight"]')).toBeNull();
	});

	it('shows snow for white-christmas only with explicit allowed motion', () => {
		stubMatchMedia(false);
		const allowed = render(Harness, { props: { motion: 'allowed', themeId: 'white-christmas' } });
		expect(allowed.container.querySelector('[data-vael-part="holiday-snow"]')).toBeTruthy();
		allowed.unmount();
		const system = render(Harness, { props: { motion: 'system', themeId: 'white-christmas' } });
		expect(system.container.querySelector('[data-vael-part="holiday-snow"]')).toBeNull();
		expect(system.container.querySelector('[data-vael-part="holiday-flight"]')).toBeNull();
	});

	it('renders no snow for white-christmas under OS reduced motion', () => {
		stubMatchMedia(true);
		const { container } = render(Harness, {
			props: { motion: 'allowed', themeId: 'white-christmas' }
		});
		expect(container.querySelector('[data-vael-part="holiday-snow"]')).toBeNull();
	});

	it('renders no snow for non-Christmas trim themes', () => {
		stubMatchMedia(false);
		const { container } = render(Harness, {
			props: { motion: 'allowed', themeId: 'halloween' }
		});
		expect(container.querySelector('[data-vael-part="holiday-snow"]')).toBeNull();
	});
});
