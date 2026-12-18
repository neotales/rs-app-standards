<script lang="ts" module>
	import {
		File,
		FileArchive,
		FileBraces,
		FileCode,
		FileCog,
		FileDatabase,
		FileImage,
		FileLock,
		FileSpreadsheet,
		FileText,
		Folder,
		PaintbrushVertical,
		type LucideProps
	} from '@lucide/svelte';
	import type { FileIconKind } from '#lib/workspace/file-type.js';
	import type { Component } from 'svelte';

	/** One monochrome Lucide glyph per file type; colour comes from the caller. */
	const ICON_BY_KIND: Record<FileIconKind, Component<LucideProps>> = {
		folder: Folder,
		code: FileCode,
		style: PaintbrushVertical,
		markdown: FileText,
		config: FileCog,
		lock: FileLock,
		json: FileBraces,
		spreadsheet: FileSpreadsheet,
		database: FileDatabase,
		image: FileImage,
		archive: FileArchive,
		file: File
	};
</script>

<script lang="ts">
	import { fileTypeIcon } from '#lib/workspace/file-type.js';
	import { cn } from '#lib/utils.js';

	interface Props {
		/** Workspace-relative path whose type selects the glyph. */
		path: string;
		/** Colour classes (for example a muted or selected-foreground token). */
		class?: string;
	}

	let { path, class: className }: Props = $props();

	const kind = $derived(fileTypeIcon(path));
	const Icon = $derived(ICON_BY_KIND[kind]);
</script>

<!--
	Decorative only: the filename beside the icon is the accessible
	name, so the glyph is hidden from assistive tech. The wrapper is a
	fixed 16px column so filenames align across rows.
-->
<span
	data-file-icon={kind}
	aria-hidden="true"
	class={cn('flex w-4 shrink-0 items-center justify-center', className)}
>
	<Icon aria-hidden="true" class="size-4" size={16} strokeWidth={2} />
</span>
