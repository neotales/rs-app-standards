<script lang="ts">
	import { onMount } from 'svelte';
	import DashboardRoute from '#lib/components/dashboard/DashboardRoute.svelte';
	import {
		findUniqueSaveTarget,
		matchesSave,
		routeSaveForActiveElement,
		submitForm
	} from '#lib/keyboard/shortcuts.js';
	import type { ProjectEntry } from '#lib/layouts/projects.js';

	interface Props {
		entries?: ProjectEntry[];
		onOpenFile?: (entry: ProjectEntry) => void;
	}

	let { entries, onOpenFile }: Props = $props();

	/**
	 * The shell's capture-phase save routing from `4c40f9b`
	 * (AppShell.handleKeydown), minus the palette chord and the
	 * workspace-editor fallback, which are not dashboard surfaces:
	 * recognise the chord, swallow it, honour repeat/IME, route only
	 * to the opted-in surface containing the focus, else fall back to
	 * the single unambiguous opted-in save on the page.
	 */
	function handleKeydown(event: KeyboardEvent): void {
		if (!matchesSave(event)) return;
		event.preventDefault();
		event.stopPropagation();
		if (event.repeat) return;
		const target =
			event.target instanceof Element
				? event.target
				: document.activeElement instanceof Element
					? document.activeElement
					: null;
		const routing = routeSaveForActiveElement(target);
		if (routing.kind === 'form') {
			submitForm(routing.form);
			return;
		}
		if (routing.kind === 'action') {
			routing.element.click();
			return;
		}
		if (routing.kind === 'blocked') return;
		const unique = findUniqueSaveTarget(document);
		if (unique.kind === 'form') submitForm(unique.form);
		else if (unique.kind === 'action') unique.element.click();
	}

	onMount(() => {
		window.addEventListener('keydown', handleKeydown, { capture: true });
		return () => window.removeEventListener('keydown', handleKeydown, { capture: true });
	});
</script>

<DashboardRoute {entries} {onOpenFile} />
