import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import extractZip from 'extract-zip';

const vscodeRoot = path.resolve(import.meta.dirname, '../..');
const cloudsolveRoot = path.resolve(vscodeRoot, '../cloudsolve');
const extensionPath = path.join(vscodeRoot, 'extensions/cloudsolve');

function runPnpm(args: string[]): void {
	const windows = process.platform === 'win32';
	const result = spawnSync(windows ? 'pnpm.cmd' : 'pnpm', args, {
		cwd: cloudsolveRoot,
		env: { ...process.env, npm_config_arch: process.arch, GIT_CEILING_DIRECTORIES: path.dirname(cloudsolveRoot) },
		shell: windows,
		stdio: 'inherit',
	});
	if (result.error) {
		throw result.error;
	}
	if (result.status !== 0) {
		throw new Error(`CloudSolve: pnpm ${args.join(' ')} 失败（${result.signal ?? result.status}）`);
	}
}

export async function buildCloudsolveExtension(): Promise<void> {
	if (!existsSync(path.join(cloudsolveRoot, 'apps/vscode/package.json'))
		|| !existsSync(path.join(cloudsolveRoot, 'third_party/vscode-codicons/package.json'))) {
		throw new Error('缺少 CloudSolve 源码或图标子模块。请在 VSCodemo 根目录执行 git submodule update --init --recursive -- packages/cloudsolve。');
	}

	const vsixRelativePath = `.cache/vscodemo-${randomUUID()}.vsix`;
	const vsixPath = path.join(cloudsolveRoot, vsixRelativePath);
	const buildPath = path.join(vscodeRoot, '.build');
	mkdirSync(buildPath, { recursive: true });
	const stage = mkdtempSync(path.join(buildPath, 'cloudsolve-'));
	try {
		runPnpm(['install', '--frozen-lockfile', '--prod=false']);
		runPnpm(['run', 'build']);
		runPnpm(['--filter', '@cloudsolve/vscode', 'exec', 'node', 'scripts/package-extension.mjs', 'package', '--out', vsixRelativePath]);
		await extractZip(vsixPath, { dir: stage });

		const stagedExtension = path.join(stage, 'extension');
		const manifest = JSON.parse(readFileSync(path.join(stagedExtension, 'package.json'), 'utf8'));
		if (manifest.publisher !== '171h' || manifest.name !== 'cloudsolve'
			|| !manifest.main || !existsSync(path.join(stagedExtension, manifest.main))) {
			throw new Error('CloudSolve VSIX 缺少有效的 171h.cloudsolve 扩展入口。');
		}
		rmSync(extensionPath, { recursive: true, force: true });
		renameSync(stagedExtension, extensionPath);
	} finally {
		rmSync(stage, { recursive: true, force: true });
		rmSync(vsixPath, { force: true });
	}
}
