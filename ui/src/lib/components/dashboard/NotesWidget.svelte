<script lang="ts">
	interface Props {
		/** Note text (plain text only, rendered as text). */
		text: string;
	}

	let { text }: Props = $props();
</script>

{#if text.trim() === ''}
	<p class="text-sm text-muted-foreground">No note yet. Edit the layout to write one.</p>
{:else}
	<p class="text-sm leading-6 whitespace-pre-wrap">{text}</p>
{/if}
