/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from 'child_process';
import { installDependencies, readNativeConfig } from './pnpm.ts';
import path from 'node:path';
import { ensureElectronTypes } from './electronTypes.ts';
import { root, isUpToDate, forceInstallMessage } from './installStateHash.ts';
import { finishCloudSandbox } from './cloudSandbox.ts';

if (!process.argv.includes('--force') && isUpToDate()) {
	// Mirror postinstall.ts, which restores the
	// Electron typings even when dependencies are
	// up to date.
	await ensureElectronTypes();
	finishCloudSandbox();

	console.log(`\x1b[32mAll dependencies up to date.\x1b[0m ${forceInstallMessage}`);
	process.exit(0);
}

const env: NodeJS.ProcessEnv = { ...process.env, VSCODE_FORCE_INSTALL: '1' };
delete env.npm_config_user_agent;
execFileSync(process.execPath, ['build/npm/preinstall.ts'], { cwd: root, stdio: 'inherit', env });
const nativeEnv = {
	...env,
	...readNativeConfig(path.join(root, '.npmrc')),
	npm_config_node_gyp: path.join(root, 'build', 'npm', 'gyp', 'node_modules', 'node-gyp', 'bin', 'node-gyp.js'),
};
installDependencies(root, nativeEnv, true);
execFileSync(process.execPath, ['build/npm/postinstall.ts'], { cwd: root, stdio: 'inherit', env });
