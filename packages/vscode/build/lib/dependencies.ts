/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';
import cp from 'child_process';
const root = fs.realpathSync(path.dirname(path.dirname(import.meta.dirname)));

interface PnpmDependencyTree {
	path?: string;
	dependencies?: Record<string, PnpmDependencyTree>;
	optionalDependencies?: Record<string, PnpmDependencyTree>;
}

function getPnpmProductionDependencies(folder: string): string[] {
	const directory = fs.realpathSync(folder);
	const output = cp.execFileSync('pnpm', ['list', '--ignore-workspace', '--prod', '--depth', 'Infinity', '--json'], {
		cwd: directory, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, shell: process.platform === 'win32',
	});
	const result = new Set<string>();

	function visit(tree: PnpmDependencyTree) {
		if (tree.path) {
			const dependencyPath = path.resolve(tree.path);
			if (path.relative(directory, dependencyPath).startsWith('node_modules' + path.sep) && fs.existsSync(dependencyPath)) {
				result.add(dependencyPath);
			}
		}
		for (const child of Object.values({ ...tree.dependencies, ...tree.optionalDependencies })) {
			visit(child);
		}
	}
	for (const tree of JSON.parse(output) as PnpmDependencyTree[]) {
		visit(tree);
	}
	return [...result];
}

export function getProductionDependencies(folderPath: string): string[] {
	const result = getPnpmProductionDependencies(folderPath);
	// Account for distro npm dependencies
	const realFolderPath = fs.realpathSync(folderPath);
	const relativeFolderPath = path.relative(root, realFolderPath);
	const distroFolderPath = `${root}/.build/distro/npm/${relativeFolderPath}`;

	if (fs.existsSync(distroFolderPath)) {
		result.push(...getPnpmProductionDependencies(distroFolderPath));
	}

	return [...new Set(result)];
}

if (import.meta.main) {
	console.log(JSON.stringify(getProductionDependencies(root), null, '  '));
}
