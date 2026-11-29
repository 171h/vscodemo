import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

let bash = 'bash';
if (process.platform === 'win32') {
	const gitCore = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
	bash = process.env.GIT_BASH_PATH ?? path.resolve(gitCore, '../../../bin/bash.exe');
	if (!existsSync(bash)) {
		throw new Error('找不到 Git Bash，请安装 Git for Windows 或通过 GIT_BASH_PATH 指定 bash.exe。');
	}
}

const result = spawnSync(bash, process.argv.slice(2), { stdio: 'inherit' });
if (result.error) {
	throw result.error;
}
process.exitCode = result.status ?? 1;
