<script lang="ts">
	import {
		ChartContainer,
		ChartTooltip,
		type ChartConfig
	} from '#lib/components/ui/chart/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { splitProjectPath, type ProjectEntry } from '#lib/layouts/projects.js';
	import { AreaChart } from 'layerchart';

	interface Props {
		/** Bundled sample entries (real local data, labelled as sample). */
		entries: ProjectEntry[];
		/** Accessible id prefix for the widget's labelled regions. */
		idPrefix: string;
	}

	let { entries, idPrefix }: Props = $props();

	const chartConfig: ChartConfig = {
		lines: { label: 'Lines', color: 'var(--color-chart-1)' }
	};

	let showTable = $state(false);

	// Stable path order so the chart and its table always agree.
	const data = $derived(
		[...entries]
			.sort((a, b) => a.path.localeCompare(b.path))
			.map((entry) => ({
				file: splitProjectPath(entry.path).title,
				path: entry.path,
				lines: entry.lines
			}))
	);
</script>

{#snippet chartTooltip()}
	<ChartTooltip />
{/snippet}

<div class="space-y-3">
	<p class="text-xs text-muted-foreground">
		Sample data — lines in each bundled workspace file, reflecting current local edits.
	</p>
	{#if data.length === 0}
		<p role="status" class="text-sm text-muted-foreground">No sample files to chart.</p>
	{:else}
		<ChartContainer config={chartConfig} class="h-56 w-full">
			<AreaChart
				{data}
				padding={{ left: 40, bottom: 84 }}
				x="file"
				series={[{ key: 'lines', label: 'Lines', color: 'var(--color-chart-1)' }]}
				grid
				tooltip={chartTooltip}
			/>
		</ChartContainer>
		<Button
			variant="outline"
			size="sm"
			class="min-h-11"
			aria-expanded={showTable}
			aria-controls="{idPrefix}-table"
			onclick={() => (showTable = !showTable)}
		>
			{showTable ? 'Hide data table' : 'Show data table'}
		</Button>
		{#if showTable}
			<div id="{idPrefix}-table">
				<Table.Root>
					<caption class="sr-only">Lines per bundled sample file</caption>
					<Table.Header>
						<Table.Row>
							<Table.Head>File</Table.Head>
							<Table.Head class="text-right">Lines</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each data as row (row.path)}
							<Table.Row>
								<Table.Cell class="font-mono text-[13px]">{row.path}</Table.Cell>
								<Table.Cell class="text-right font-mono">{row.lines}</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	{/if}
</div>

<style>
	/* Angled category labels, matching the Charts component page. */
	:global(.lc-axis.placement-bottom .lc-axis-tick-label) {
		transform-box: fill-box;
		transform-origin: top right;
		text-anchor: end;
		translate: 0 6px;
		rotate: -48deg;
	}
</style>
