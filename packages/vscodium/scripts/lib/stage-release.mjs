// 将当前工作树的源码和发行工具复制到隔离目录，并写入本次产物的版本元数据。
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const serialized = JSON.stringify(metadata, null, 2) + '\n';

if (process.argv[2] === 'yes') {
	if (!existsSync(releaseMetadata) || readFileSync(releaseMetadata, 'utf8') !== serialized) {
		throw new Error('构建目录缺失或其版本、平台、提交与当前构建不符，请重新准备发行源码');
	}
	process.exit(0);
}

const packageJson = JSON.parse(readFileSync(path.join(root, 'packages/vscode/package.json'), 'utf8'));
if (packageJson.version !== metadata.MS_TAG) {
	throw new Error('VS Code 源码版本与 upstream.lock.json 不符');
}

const vcs = ['packages/vscode', 'packages/vscodium'];
const files = execFileSync('git', ['ls-files', '-z', '--deduplicate', '--cached', '--others',
	'--exclude-standard', '--', ...vcs], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
rmSync(stage, { recursive: true, force: true });
for (const relativePath of files.split('\0').filter(Boolean)) {
	const prefix = vcs.find(dir => relativePath.startsWith(dir + '/'));
	if (!prefix) {
		continue;
	}
	const source = path.join(root, relativePath);
	if (!existsSync(source)) {
		continue;
	}
	const destination = path.join(stage, prefix === vcs[0] ? 'vscode' : '', relativePath.slice(prefix.length + 1));
	mkdirSync(path.dirname(destination), { recursive: true });
	cpSync(source, destination, { verbatimSymlinks: true });
}

const cloudsolveFiles = git(cloudsolveRoot, ['ls-files', '--cached', '--recurse-submodules', '-z']);
for (const file of cloudsolveFiles.split('\0').filter(Boolean)) {
	const destination = path.join(stage, 'cloudsolve', file);
	mkdirSync(path.dirname(destination), { recursive: true });
	cpSync(path.join(cloudsolveRoot, file), destination, { verbatimSymlinks: true });
}

const localizationFiles = git(localizationRoot, ['ls-files', '--cached', '-z', '--', 'i18n', 'LICENSE.md']);
for (const file of localizationFiles.split('\0').filter(Boolean)) {
	const destination = path.join(stage, 'vscode-loc', file);
	mkdirSync(path.dirname(destination), { recursive: true });
	cpSync(path.join(localizationRoot, file), destination);
}
writeFileSync(path.join(stage, 'vscode-loc', '.vscodemo-commit'), localizationCommit + '\n');

// 发布包继续使用安装器和上游打包任务约定的许可证文件名。
cpSync(path.join(root, 'LICENSE'), path.join(stage, 'vscode/LICENSE.txt'));
packageJson.version = metadata.RELEASE_VERSION;
packageJson.author.name = metadata.APP_DISPLAY_NAME;
writeFileSync(path.join(stage, 'vscode/package.json'), JSON.stringify(packageJson, null, 2) + '\n');
writeFileSync(releaseMetadata, serialized);
