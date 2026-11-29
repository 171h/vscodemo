// 从桌面归档启动产品，并验证 Electron 渲染进程已开始打开工作台。
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

function findDesktopExecutable(directory) {
	const mac = process.platform === 'darwin';
	const resources = mac ? ['Contents', 'Resources', 'app'] : ['resources', 'app'];
	const roots = [directory, ...readdirSync(directory, { withFileTypes: true })
		.filter(entry => entry.isDirectory())
		.map(entry => path.join(directory, entry.name))];
	const root = roots.find(candidate => existsSync(path.join(candidate, ...resources, 'product.json')));
	if (!root) {
		throw new Error('桌面归档缺少打包后的产品配置。');
	}
	const product = JSON.parse(readFileSync(path.join(root, ...resources, 'product.json'), 'utf8'));
	if (mac) {
		return path.join(root, 'Contents', 'MacOS', product.nameShort);
	}
	return path.join(root, process.platform === 'win32' ? `${product.nameShort}.exe` : product.applicationName);
}

async function waitForWorkbench(logs, signal) {
	const deadline = Date.now() + 90_000;
	while (Date.now() < deadline) {
		for (const log of globSync('window*/renderer.log', { cwd: logs })) {
			if (readFileSync(path.join(logs, log), 'utf8').includes('workbench#open()')) {
				return;
			}
		}
		await delay(250, undefined, { signal });
	}
	throw new Error('90 秒内未发现工作台启动记录。');
}

async function smokeDesktop(executable, profile) {
	const logs = path.join(profile, 'logs');
	mkdirSync(logs, { recursive: true });
	const env = { ...process.env, CI: 'true' };
	delete env.ELECTRON_RUN_AS_NODE;
	delete env.VSCODE_DEV;
	const app = spawn(executable, [
		`--user-data-dir=${profile}`, `--extensions-dir=${path.join(profile, 'extensions')}`, `--logsPath=${logs}`,
		'--new-window', '--disable-extensions', '--disable-updates', '--disable-telemetry',
		'--disable-gpu', '--no-sandbox', '--skip-welcome', '--skip-release-notes'
	], { env, stdio: 'inherit' });
	const closed = once(app, 'close');
	const polling = new AbortController();
	try {
		await Promise.race([
			waitForWorkbench(logs, polling.signal),
			closed.then(([code, signal]) => {
				throw new Error(`桌面进程在工作台启动前退出（${signal ?? code}）。`);
			})
		]);
	} finally {
		polling.abort();
		if (app.pid && app.exitCode === null && app.signalCode === null) {
			if (process.platform === 'win32') {
				spawnSync('taskkill.exe', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
			}
			app.kill('SIGKILL');
		}
		await closed.catch(() => {});
	}
}

const archive = process.argv[2];
if (!archive) {
	throw new Error('用法: node smoke-desktop-archive.mjs <桌面归档>');
}
const directory = mkdtempSync(path.join(tmpdir(), 'vscodemo-desktop-smoke-'));
try {
	const extracted = path.join(directory, 'desktop');
	mkdirSync(extracted);
	if (process.platform === 'darwin') {
		execFileSync('ditto', ['-x', '-k', path.resolve(archive), extracted], { stdio: 'inherit' });
	} else {
		const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
		execFileSync(tar, ['-xf', path.resolve(archive), '-C', extracted], { stdio: 'inherit' });
	}
	await smokeDesktop(findDesktopExecutable(extracted), path.join(directory, 'profile'));
	console.log('桌面归档解包后已成功启动工作台。');
} finally {
	rmSync(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}
