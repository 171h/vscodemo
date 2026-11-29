// 将当前工作树的源码和发行工具复制到隔离目录，并写入本次产物的版本元数据。
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../..');
const stage = path.join(root, 'build-output', 'vscodium');
const releaseMetadata = path.join(stage, '.vscodemo-build.json');
const cloudsolvePath = 'packages/cloudsolve';
const cloudsolveRoot = path.join(root, cloudsolvePath);
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const cloudsolveStatus = git(root, ['submodule', 'status', '--recursive', '--', cloudsolvePath]);
if (!cloudsolveStatus.startsWith(' ') || /^[+U-]/m.test(cloudsolveStatus)
	|| !existsSync(path.join(cloudsolveRoot, 'third_party/vscode-codicons/package.json'))) {
	throw new Error('CloudSolve 子模块及其图标子模块必须检出锁定提交。请执行 git submodule update --init --recursive -- packages/cloudsolve。');
}
const localizationPath = 'packages/vscode-loc';
const localizationRoot = path.join(root, localizationPath);
const localizationStatus = git(root, ['submodule', 'status', '--', localizationPath]);
const localizationCommit = JSON.parse(readFileSync(path.join(root, 'upstream.lock.json'), 'utf8'))['vscode-loc'].commit;
if (!localizationStatus.startsWith(' ' + localizationCommit + ' ')) {
	throw new Error('vscode-loc 子模块必须检出 upstream.lock.json 锁定的提交。请运行 git submodule update --init -- packages/vscode-loc。');
}
const inputs = ['OS_NAME', 'VSCODE_ARCH', 'RELEASE_VERSION', 'BUILD_SOURCEVERSION',
	'BUILD_SOURCEVERSION_DATE', 'MS_TAG', 'MS_COMMIT', 'APP_NAME', 'APP_DISPLAY_NAME',
	'MSI_PRODUCT_UPGRADE_CODE', 'WINDOWS_PRODUCT_VERSION'];
const metadata = Object.fromEntries(inputs.map(name => [name, process.env[name] ?? '']));
metadata.CLOUDSOLVE_COMMIT = cloudsolveStatus.slice(1, 41);
metadata.VSCODE_LOC_COMMIT = localizationCommit;

// Hash the same file set used for staging, including worktree edits and untracked source files.
const sourceFiles = new Map();
const vcs = ['packages/vscode', 'packages/vscodium'];
for (const relativePath of git(root, ['ls-files', '-z', '--deduplicate', '--cached', '--others',
	'--exclude-standard', '--', ...vcs]).split('\0').filter(Boolean)) {
	const prefix = vcs.find(dir => relativePath.startsWith(dir + '/'));
	const source = path.join(root, relativePath);
	if (lstatSync(source, { throwIfNoEntry: false })) {
		const destination = path.posix.join(prefix === vcs[0] ? 'vscode' : '', relativePath.slice(prefix.length + 1));
		sourceFiles.set(destination, source);
	}
}
for (const file of git(cloudsolveRoot, ['ls-files', '--cached', '--recurse-submodules', '-z']).split('\0').filter(Boolean)) {
	sourceFiles.set('cloudsolve/' + file, path.join(cloudsolveRoot, file));
}
for (const file of git(localizationRoot, ['ls-files', '--cached', '-z', '--', 'i18n', 'LICENSE.md']).split('\0').filter(Boolean)) {
	sourceFiles.set('vscode-loc/' + file, path.join(localizationRoot, file));
}
// Upstream packaging tasks and installers expect this license filename.
sourceFiles.set('vscode/LICENSE.txt', path.join(root, 'LICENSE'));

const inputHash = createHash('sha256');
for (const destination of [...sourceFiles.keys()].sort()) {
	const source = sourceFiles.get(destination);
	const stat = lstatSync(source);
	const contents = stat.isSymbolicLink() ? readlinkSync(source) : readFileSync(source);
	const digest = createHash('sha256').update(contents).digest('hex');
	inputHash.update(JSON.stringify([destination, stat.mode, digest]) + '\n');
}
metadata.SOURCE_INPUT_HASH = inputHash.digest('hex');
const serialized = JSON.stringify(metadata, null, 2) + '\n';

if (process.argv[2] === 'yes') {
	if (!existsSync(releaseMetadata) || readFileSync(releaseMetadata, 'utf8') !== serialized) {
		throw new Error('构建目录缺失或其平台、版本、提交或源码输入发生变化，请重新准备发行源码');
	}
	process.exit(0);
}

const packageJson = JSON.parse(readFileSync(path.join(root, 'packages/vscode/package.json'), 'utf8'));
if (packageJson.version !== metadata.MS_TAG) {
	throw new Error('VS Code 源码版本与 upstream.lock.json 不符');
}

rmSync(stage, { recursive: true, force: true });
for (const [relativePath, source] of sourceFiles) {
	const destination = path.join(stage, relativePath);
	mkdirSync(path.dirname(destination), { recursive: true });
	cpSync(source, destination, { verbatimSymlinks: true });
}
writeFileSync(path.join(stage, 'vscode-loc', '.vscodemo-commit'), localizationCommit + '\n');

packageJson.version = metadata.RELEASE_VERSION;
packageJson.author.name = metadata.APP_DISPLAY_NAME;
writeFileSync(path.join(stage, 'vscode/package.json'), JSON.stringify(packageJson, null, 2) + '\n');
writeFileSync(releaseMetadata, serialized);
