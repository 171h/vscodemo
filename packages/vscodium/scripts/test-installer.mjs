// 启动本工作树生成的 Windows EXE 安装包，供手动验证安装向导。
import { spawnSync } from 'node:child_process';
import { globSync, statSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');

function findInstaller() {
	const arch = process.arch;
	if (arch !== 'x64' && arch !== 'arm64') {
		throw new Error('自动查找安装包需要 x64 或 ARM64 Node.js。请通过文件路径指定安装包。');
	}

	for (const target of ['user', 'system']) {
		const releaseName = target === 'user' ? 'VSCodemoUserSetup' : 'VSCodemoSetup';
		const paths = globSync([
			`build-output/vscodium/assets/${releaseName}-${arch}-*.exe`,
			`build-output/vscodium/vscode/.build/win32-${arch}/${target}-setup/VSCodeSetup.exe`,
			`packages/vscode/.build/win32-${arch}/${target}-setup/VSCodeSetup.exe`,
		], { cwd: root });

		const installers = paths.map(file => path.join(root, file))
			.map(file => ({ file, stat: statSync(file, { throwIfNoEntry: false }) }))
			.filter(({ stat }) => stat?.isFile())
			.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);
		if (installers.length > 0) {
			return installers[0].file;
		}
	}

	throw new Error(`找不到 ${arch} Windows 安装包。请先运行 pnpm build:assets，或使用 pnpm test:installer "<安装包.exe>" 指定安装包。`);
}

try {
	const [installerPath, ...extraArgs] = process.argv.slice(process.argv[2] === '--' ? 3 : 2);
	if (extraArgs.length > 0) {
		throw new Error('用法为 pnpm test:installer [安装包.exe]。');
	}
	if (process.platform !== 'win32') {
		throw new Error('请在 Windows 上运行 pnpm test:installer。');
	}

	const installer = installerPath ? path.resolve(installerPath) : findInstaller();
	if (path.extname(installer).toLowerCase() !== '.exe' || !statSync(installer, { throwIfNoEntry: false })?.isFile()) {
		throw new Error(`找不到指定的 EXE 安装包：${installer}`);
	}

	console.log(`正在启动安装程序：${installer}`);
	const result = spawnSync(installer, [], { stdio: 'inherit' });
	if (result.error) {
		throw new Error(`无法启动安装程序：${result.error.message}`);
	}
	if (result.status !== 0) {
		console.error(`安装程序退出（${result.status ?? result.signal ?? '未知状态'}）。`);
	}
	process.exitCode = result.status ?? 1;
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
}
