<script lang="ts">
	import { AVATAR_PORTRAITS, type AvatarPortrait } from '#lib/account/avatars.js';
	import type { PersonalSettingsController } from '#lib/account/controller.svelte.js';
	import LocalAvatar from '#lib/components/account/LocalAvatar.svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { MAX_DISPLAY_NAME_LENGTH } from '#lib/account/settings.js';
	import { Check } from '@lucide/svelte';

	interface Props {
		/** Whether the profile dialog is open. */
		open?: boolean;
		/** Shared personal-settings state owned by the page. */
		controller: PersonalSettingsController;
	}

	let { open = $bindable(false), controller }: Props = $props();

	// The name is edited as a draft and applied on Save, so Esc/dialog
	// close discards a half-typed name. Portrait picks apply at once.
	let draftName = $state('');

	$effect(() => {
		if (open) draftName = controller.settings.displayName;
	});

	const nameChanged = $derived(draftName.trim() !== controller.settings.displayName);

	function saveName(): void {
		controller.setDisplayName(draftName);
		open = false;
	}

	/** Picker groups in display order: the party portraits first, then the remaining categories in manifest order. */
	const portraitGroups = $derived.by(() => {
		const groups: { category: string; portraits: AvatarPortrait[] }[] = [];
		for (const portrait of AVATAR_PORTRAITS) {
			const existing = groups.find((group) => group.category === portrait.category);
			if (existing) existing.portraits.push(portrait);
			else groups.push({ category: portrait.category, portraits: [portrait] });
		}
		return groups.sort(
			(a, b) => Number(b.category === 'Party portraits') - Number(a.category === 'Party portraits')
		);
	});

	/** Stable element id for a picker group label. */
	function groupLabelId(category: string): string {
		const slug = category
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '');
		return `profile-portrait-group-${slug}`;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		data-vael-part="profile-dialog"
		class="flex max-h-[88dvh] w-full max-w-[calc(100%_-_2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
	>
		<Dialog.Header class="shrink-0 px-4 pt-4 pr-14 pb-2">
			<Dialog.Title>Profile</Dialog.Title>
			<Dialog.Description>
				Name and portrait for this local sample workspace. Saved only in this browser — there is no
				account and nothing is sent to a server.
			</Dialog.Description>
		</Dialog.Header>

		<div class="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-4">
			{#if controller.storageError !== null}
				<p
					role="alert"
					data-vael-part="status-alert"
					class="rounded-md bg-[var(--vael-status-danger-tint)] px-3 py-2 text-sm text-[var(--vael-status-danger)]"
				>
					{controller.storageError}
				</p>
			{/if}

			<div class="flex items-center gap-3">
				<LocalAvatar
					portrait={controller.portrait}
					displayName={controller.settings.displayName}
					class="size-16 shrink-0"
				/>
				<div class="min-w-0">
					<p class="truncate text-sm font-semibold">{controller.settings.displayName}</p>
					<p class="text-xs text-muted-foreground">
						{controller.hasAvatarOverride
							? `Portrait you picked: ${controller.portrait.name}`
							: `Portrait assigned to this local profile: ${controller.portrait.name}`}
					</p>
				</div>
			</div>

			<div class="space-y-2">
				<Label for="profile-display-name">Display name</Label>
				<div class="flex flex-wrap items-center gap-2">
					<Input
						id="profile-display-name"
						bind:value={draftName}
						maxlength={MAX_DISPLAY_NAME_LENGTH}
						autocomplete="off"
						class="h-11 min-h-11 min-w-40 flex-1"
					/>
					<Button
						class="min-h-11"
						disabled={!nameChanged || draftName.trim() === ''}
						onclick={saveName}
					>
						Save name
					</Button>
				</div>
				<p class="text-xs text-muted-foreground">
					Portrait choices apply straight away. The name applies when you save it.
				</p>
			</div>

			<div class="space-y-2">
				<p id="profile-portrait-label" class="text-sm leading-none font-medium">Portrait</p>
				<div role="group" aria-labelledby="profile-portrait-label" class="space-y-4">
					{#each portraitGroups as group (group.category)}
						<div role="group" aria-labelledby={groupLabelId(group.category)} class="space-y-2">
							<p
								id={groupLabelId(group.category)}
								class="text-xs font-semibold text-muted-foreground"
							>
								{group.category}
							</p>
							<div class="grid grid-cols-4 gap-1.5 min-[420px]:grid-cols-6">
								{#each group.portraits as portrait (portrait.id)}
									{@const selected = portrait.id === controller.portrait.id}
									<Button
										type="button"
										variant="ghost"
										data-vael-avatar-option={portrait.id}
										aria-pressed={selected}
										aria-label={selected
											? `Use portrait ${portrait.name} (current)`
											: `Use portrait ${portrait.name}`}
										class="relative aspect-square min-h-11 min-w-11 p-1 {selected
											? 'ring-2 ring-ring'
											: ''}"
										onclick={() => controller.setAvatarOverride(portrait.id)}
									>
										<LocalAvatar
											{portrait}
											displayName={controller.settings.displayName}
											class="size-11"
										/>
										{#if selected}
											<Check
												aria-hidden="true"
												class="absolute top-0.5 right-0.5 size-3.5 rounded-full bg-background"
											/>
										{/if}
									</Button>
								{/each}
							</div>
						</div>
					{/each}
				</div>
				<div class="flex flex-wrap items-center gap-2">
					<Button
						type="button"
						variant="outline"
						class="min-h-11"
						disabled={!controller.hasAvatarOverride}
						onclick={() => controller.clearAvatarOverride()}
					>
						Reset to assigned portrait
					</Button>
					<p class="text-xs text-muted-foreground">
						Reset goes back to the portrait assigned to this local profile.
					</p>
				</div>
			</div>

			<p class="text-xs text-muted-foreground">
				Portraits are original artwork created for this sample; see
				<span class="font-mono">avatars-astra-v1/NOTICE.txt</span> and
				<span class="font-mono">avatars-party-v1/NOTICE.txt</span>. The earlier legacy portraits
				kept for the upgrade overlap remain MIT licensed (Vaelhall contributors).
			</p>
		</div>
	</Dialog.Content>
</Dialog.Root>
