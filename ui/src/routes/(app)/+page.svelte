<script lang="ts">
	// The workspace editor itself lives in the persistent shell layout
	// (see `(app)/+layout.svelte`), so it stays mounted — drafts, caret,
	// scroll, and undo history intact — while other views are shown.
	// This route is the reloadable, bookmarkable `/` for that view.
</script>

<svelte:head>
	<title>Workspace — Fieldnotes</title>
</svelte:head>

<h1 class="sr-only">Workspace</h1>
