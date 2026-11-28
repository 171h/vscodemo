/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import fs from 'fs';
import path from 'path';
import cp from 'child_process';
const root = fs.realpathSync(path.dirname(path.dirname(import.meta.dirname)));

function getPnpmProductionDependencies(folder: string): string[] {
	const directory = fs.realpathSync(folder);
	const output = cp.execFileSync('pnpm', ['list', '--ignore-workspace', '--prod', '--depth', 'Infinity', '--parseable'], {
		cwd: directory, encoding: 'utf8', shell: process.platform === 'win32',
	});
	return output.split(/\r?\n/).filter(Boolean).map(p => path.resolve(p)).filter(p =>
		path.relative(directory, p).startsWith('node_modules' + path.sep) && fs.existsSync(p));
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
