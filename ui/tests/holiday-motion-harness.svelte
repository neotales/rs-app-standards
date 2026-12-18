<script lang="ts">
	import { setContext } from 'svelte';
	import HolidayMotion from '#lib/components/app/HolidayMotion.svelte';
	import { APP_SHELL_CONTEXT, type AppShellContext } from '#lib/shell-context.js';
	import type { MotionPreference } from '#lib/account/settings.js';

	interface Props {
		motion: MotionPreference;
		themeId?: string | null;
	}

	let { motion, themeId = 'winter-yuletide' }: Props = $props();

	// svelte-ignore state_referenced_locally
	setContext(APP_SHELL_CONTEXT, {
		account: { settings: { motion } }
	} as unknown as AppShellContext);
</script>

<header style="position: relative; height: 80px;">
	<HolidayMotion {themeId} artEnabled={true} />
</header>
