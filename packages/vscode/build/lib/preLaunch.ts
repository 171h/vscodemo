/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import path from 'path';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import { isUpToDate } from '../npm/installStateHash.ts';

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
const rootDir = path.resolve(import.meta.dirname, '..', '..');

function runProcess(command: string, args: ReadonlyArray<string> = [], env = process.env) {
	return new Promise<void>((resolve, reject) => {
		const child = spawn(command, args, { cwd: rootDir, stdio: 'inherit', env, shell: process.platform === 'win32' && command === pnpm });
		child.on('exit', err => !err ? resolve() : process.exit(err ?? 1));
		child.on('error', reject);
	});
}

async function exists(subdir: string) {
	try {
		await fs.stat(path.join(rootDir, subdir));
		return true;
	} catch {
		return false;
	}
}

async function ensureNodeModules() {
	if (!isUpToDate()) {
		console.log('Installing desktop development dependencies (skipping Playwright browser downloads)…');
		await runProcess(pnpm, ['run', 'install-fast'], { ...process.env, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1' });
	}
}

async function getElectron() {
	const { shouldDownloadElectron } = await import('./electronVersion.ts');
	if (shouldDownloadElectron(rootDir)) {
		console.log('Downloading Electron for desktop development…');
		await runProcess(process.execPath, ['build/lib/electron.ts']);
	}
}

async function ensureCompiled() {
	if (!(await exists('out'))) {
		await runProcess(pnpm, ['run', 'compile']);
	} else {
		const { devNlsMarker } = await import('./devNls.ts');
		if (!(await exists(path.join('out', devNlsMarker)))) {
			console.log('Rebuilding desktop development output with display language support…');
			await runProcess(pnpm, ['run', 'transpile-client']);
		}
	}
}

async function main() {
	await ensureNodeModules();
	await getElectron();
	const { buildBuiltinLanguagePacks } = await import('./builtinLanguagePacks.ts');
	await buildBuiltinLanguagePacks();
	await ensureCompiled();
	const { ensureCloudsolveExtension } = await import('./cloudsolveExtension.ts');
	await ensureCloudsolveExtension();

	// Can't require this until after dependencies are installed
	const { setGlobalDispatcher } = await import('undici');
	const { getDownloadDispatcher } = await import('./downloadProxy.ts');
	setGlobalDispatcher(await getDownloadDispatcher('https://api.github.com/'));
	const { getBuiltInExtensions } = await import('./builtInExtensions.ts');
	await getBuiltInExtensions();
}

if (import.meta.main) {
	main().catch(err => {
		console.error(err);
		process.exit(1);
	});
}
