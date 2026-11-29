// 构建 CloudSolve 内置扩展，并在开发启动时复用匹配当前子模块的产物。
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import extractZip from 'extract-zip';

const vscodeRoot = path.resolve(import.meta.dirname, '../..');
const cloudsolveRoot = path.resolve(vscodeRoot, '../cloudsolve');
const extensionPath = path.join(vscodeRoot, 'extensions/cloudsolve');
const buildPath = path.join(vscodeRoot, '.build');
const stampPath = path.join(buildPath, 'cloudsolve-inputs.json');

function requireCloudsolveSources(): void {
	if (!existsSync(path.join(cloudsolveRoot, 'apps/vscode/package.json'))
		|| !existsSync(path.join(cloudsolveRoot, 'third_party/vscode-codicons/package.json'))) {
		throw new Error('缺少 CloudSolve 源码或图标子模块。请在 VSCodemo 根目录执行 git submodule update --init --recursive -- packages/cloudsolve。');
	}
}

function readCloudsolveInputs(): string {
	const git = (...args: string[]) => execFileSync('git', args, {
		cwd: cloudsolveRoot, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(cloudsolveRoot) },
	});
	const commit = git('rev-parse', 'HEAD').trim();
	// The status prefixes can change when the parent gitlink changes; only the checked-out commits affect the build.
	const submodules = git('submodule', 'status', '--recursive').trimEnd().split(/\r?\n/).filter(Boolean);
	if (submodules.some(line => /^[-U]/.test(line))) {
		throw new Error('CloudSolve 子模块未初始化或存在冲突。请在 VSCodemo 根目录执行 git submodule update --init --recursive -- packages/cloudsolve。');
	}
	return JSON.stringify({ commit, submodules: submodules.map(line => line.slice(1).split(' (', 1)[0]) });
}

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

export function ensureCloudsolveExtension(): Promise<void> {
	return packageCloudsolveExtension(true);
}

export function buildCloudsolveExtension(): Promise<void> {
	return packageCloudsolveExtension(false);
}

async function packageCloudsolveExtension(reuse: boolean): Promise<void> {
	requireCloudsolveSources();
	// Release staging copies source files without Git metadata and always builds a fresh extension.
	const inputs = existsSync(path.join(cloudsolveRoot, '.git')) ? readCloudsolveInputs() : undefined;
	if (reuse && inputs && existsSync(path.join(extensionPath, 'package.json'))
		&& existsSync(stampPath) && readFileSync(stampPath, 'utf8') === inputs) {
		return;
	}

	const vsixRelativePath = `.cache/vscodemo-${randomUUID()}.vsix`;
	const vsixPath = path.join(cloudsolveRoot, vsixRelativePath);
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
		rmSync(stampPath, { force: true });
		rmSync(extensionPath, { recursive: true, force: true });
		renameSync(stagedExtension, extensionPath);
		if (inputs) {
			writeFileSync(stampPath, inputs);
		}
	} finally {
		rmSync(stage, { recursive: true, force: true });
		rmSync(vsixPath, { force: true });
	}
}
