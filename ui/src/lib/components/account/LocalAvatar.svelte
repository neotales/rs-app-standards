<script lang="ts">
	import { avatarInitials, type AvatarPortrait } from '#lib/account/avatars.js';
	import * as Avatar from '#lib/components/ui/avatar/index.js';
	import { cn } from '#lib/utils.js';

	interface Props {
		/** Portrait to show (override or deterministically assigned). */
		portrait: AvatarPortrait;
		/** Display name used only for the initials fallback if the image fails. */
		displayName: string;
		/** Extra sizing classes; the root is a circle at the given size. */
		class?: string;
	}

	let { portrait, displayName, class: className }: Props = $props();
</script>

<Avatar.Root data-vael-avatar={portrait.id} class={cn('bg-muted', className)}>
	<Avatar.Image src={portrait.src} alt="" width="32" height="32" />
	<Avatar.Fallback aria-hidden="true">{avatarInitials(displayName)}</Avatar.Fallback>
</Avatar.Root>
