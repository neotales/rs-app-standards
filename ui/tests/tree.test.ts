import { describe, expect, it } from 'vitest';
import { SAMPLE_FILES } from '#lib/workspace/files.js';
import {
	ancestorDirectories,
	buildWorkspaceTree,
	countTreeFiles,
	fileNameOf,
	filesInDirectory,
	findDirectory,
	listDirectories,
	parentDirectory
} from '#lib/workspace/tree.js';

describe('workspace tree from canonical sample paths', () => {
	const tree = buildWorkspaceTree(SAMPLE_FILES);

	it('places root, config, src, and src/lib folders with immediate files only', () => {
		expect(tree.path).toBe('');
		expect(tree.files.map((file) => file.path)).toEqual(['README.md']);
		expect(tree.folders.map((folder) => folder.path)).toEqual(['config', 'src']);

		const config = findDirectory(tree, 'config');
		expect(config?.files.map((file) => file.path)).toEqual([
			'config/notes.json',
			'config/workspace.json',
			'config/workspace.yaml'
		]);

		const src = findDirectory(tree, 'src');
		// Immediate files only: search.ts lives in src/lib, not in src.
		expect(src?.files.map((file) => file.path)).toEqual(['src/main.ts']);
		expect(src?.folders.map((folder) => folder.path)).toEqual(['src/lib']);

		const lib = findDirectory(tree, 'src/lib');
		expect(lib?.files.map((file) => file.path)).toEqual([
			'src/lib/notes.go',
			'src/lib/search.ts',
			'src/lib/storage.ts',
			'src/lib/theme.ts'
		]);
		expect(lib?.depth).toBe(2);
	});

	it('lists directories root-first with parents before children', () => {
		expect(listDirectories(tree).map((folder) => folder.path)).toEqual([
			'',
			'config',
			'src',
			'src/lib'
		]);
		expect(countTreeFiles(tree)).toBe(SAMPLE_FILES.length);
		expect(filesInDirectory(tree, 'src').map((file) => file.path)).toEqual(['src/main.ts']);
		expect(filesInDirectory(tree, 'missing')).toEqual([]);
	});

	it('derives file names, parent directories, and ancestors', () => {
		expect(fileNameOf('src/lib/search.ts')).toBe('search.ts');
		expect(fileNameOf('README.md')).toBe('README.md');
		expect(parentDirectory('src/lib/search.ts')).toBe('src/lib');
		expect(parentDirectory('README.md')).toBe('');
		expect(ancestorDirectories('src/lib/search.ts')).toEqual(['src', 'src/lib']);
		expect(ancestorDirectories('README.md')).toEqual([]);
	});

	it('creates intermediate folders with no immediate files', () => {
		const nested = buildWorkspaceTree([{ path: 'a/b/c.txt' }, { path: 'a/b/d.txt' }]);
		expect(nested.files).toEqual([]);
		expect(findDirectory(nested, 'a')?.files).toEqual([]);
		expect(findDirectory(nested, 'a/b')?.files.map((file) => file.name)).toEqual([
			'c.txt',
			'd.txt'
		]);
	});

	it('carries dirty flags, dedupes paths, and rejects unusable paths', () => {
		const built = buildWorkspaceTree([
			{ path: 'src/main.ts', dirty: true },
			{ path: 'src/main.ts' },
			{ path: '../escape.txt' },
			{ path: '' },
			{ path: '/src/lib/search.ts' }
		]);
		expect(filesInDirectory(built, 'src')).toEqual([
			expect.objectContaining({ path: 'src/main.ts', name: 'main.ts', dirty: false })
		]);
		expect(filesInDirectory(built, 'src/lib').map((file) => file.path)).toEqual([
			'src/lib/search.ts'
		]);
		expect(countTreeFiles(built)).toBe(2);
	});
});
