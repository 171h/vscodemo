/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// 使用平铺的依赖目录，供 VS Code 和扩展的现有打包器归档。
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const pnpm = 'pnpm';
export const nodeGyp = path.join(import.meta.dirname, 'gyp', 'node_modules', 'node-gyp', 'bin', 'node-gyp.js');
const allowedBuilds = [
	'@azure/msal-node-extensions', '@azure/msal-node-runtime', '@parcel/watcher',
	'@playwright/browser-chromium', '@vscode/deviceid', '@vscode/fs-copyfile',
	'@vscode/native-watchdog', '@vscode/ripgrep', '@vscode/spdlog', '@vscode/sqlite3', '@vscode/vsce-sign',
	'@vscode/windows-ca-certs', '@vscode/windows-mutex', '@vscode/windows-process-tree',
	'@vscode/windows-registry', '@vscodium/native-keymap', '@vscodium/policy-watcher',
	'bufferutil', 'esbuild', 'foundry-local-sdk',
	'fsevents', 'kerberos', 'keytar', 'native-is-elevated', 'node-pty',
	'tree-sitter', 'tree-sitter-javascript', 'tree-sitter-typescript', 'utf-8-validate',
	'windows-foreground-love',
];

const deniedBuilds = ['@bazel/concatjs', 'cpu-features', 'es5-ext', 'husky', 'koffi', 'protobufjs', 'ssh2'];

// Unlike --allow-build, the environment setting does not save decisions to pnpm-workspace.yaml.
export const pnpmBuildEnv = {
	PNPM_CONFIG_ALLOW_BUILDS: JSON.stringify(Object.fromEntries([
		...allowedBuilds.map(name => [name, true]),
		...deniedBuilds.map(name => [name, false]),
	])),
};

export function installArgs(cwd: string) {
	return [
		'install', '--frozen-lockfile', '--node-linker=hoisted',
		...(existsSync(path.join(cwd, 'pnpm-workspace.yaml')) ? [] : ['--ignore-workspace']),
		'--config.package-import-method=copy',
	];
}

export function installDependencies(cwd: string, env = process.env, force = false) {
	const args = installArgs(cwd);
	execFileSync(pnpm, force ? [...args, '--force'] : args, {
		cwd, env: { ...env, ...pnpmBuildEnv }, stdio: 'inherit', shell: process.platform === 'win32',
	});
}

export async function prepareContainerPnpm(root: string, cwd: string, arch: string, alpine: boolean): Promise<{ command: string[]; workspaceConfig?: string }> {
	const { packageManager } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
	const version = packageManager.split('@')[1];
	// The pinned pnpm release has no native binaries for these architectures.
	const useJavaScript = arch === 'arm' || arch === 'loong64';
	const platform = `linux-${arch}${alpine ? '-musl' : ''}`;
	const spec = useJavaScript ? 'pnpm@11.28.13' : `@pnpm/exe.${platform}@${version}`;
	const relativeDir = `.build/remote-pnpm/${spec.replaceAll(/[^\w.-]/g, '-')}`;
	const directory = path.join(root, relativeDir);
	const entry = useJavaScript ? 'bin/pnpm.mjs' : 'pnpm';
	if (!existsSync(path.join(directory, '.ready'))) {
		mkdirSync(directory, { recursive: true });
		const [archive] = JSON.parse(execFileSync('npm', ['pack', spec, '--ignore-scripts', '--json'], {
			cwd: directory, encoding: 'utf8',
		}));
		const archivePath = path.join(directory, archive.filename);
		try {
			execFileSync('tar', ['-xzf', archivePath, '--strip-components=1', '-C', directory], { stdio: 'inherit' });
			writeFileSync(path.join(directory, '.ready'), '');
		} finally {
			rmSync(archivePath, { force: true });
		}
	}
	const containerEntry = `/root/vscode/${relativeDir}/${entry}`;
	if (!useJavaScript) {
		return { command: [containerEntry] };
	}

	// pnpm 11 requires build policy in the workspace manifest. Mount a copy for the container install.
	const { load } = await import('js-yaml');
	const manifest = path.join(cwd, 'pnpm-workspace.yaml');
	const settings = existsSync(manifest) ? load(readFileSync(manifest, 'utf8')) as object : { packages: [] };
	const configDir = path.join(directory, 'workspace-config', path.relative(root, cwd));
	const workspaceConfig = path.join(configDir, 'pnpm-workspace.yaml');
	mkdirSync(configDir, { recursive: true });
	writeFileSync(workspaceConfig, JSON.stringify({ ...settings, allowBuilds: JSON.parse(pnpmBuildEnv.PNPM_CONFIG_ALLOW_BUILDS) }));
	return { command: ['node', containerEntry, '--config.pm-on-fail=ignore'], workspaceConfig };
}

export function readNativeConfig(file: string): NodeJS.ProcessEnv {
	const result: NodeJS.ProcessEnv = {};
	for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
		const pair = /^([\w-]+)=(.*)$/.exec(line);
		if (pair) {
			result['npm_config_' + pair[1].replaceAll('-', '_')] = pair[2].replace(/^"(.*)"$/, '$1');
		}
	}
	return result;
}
