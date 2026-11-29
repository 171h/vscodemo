// 发现构建和 ESLint 插件测试，并将文件路径直接传给 Node.js 测试运行器。
import { spawnSync } from 'node:child_process';
import { existsSync, globSync } from 'node:fs';
import path from 'node:path';

const tests = globSync([
	'lib/**/*.test.ts',
	'next/**/*.test.ts',
	'agent-sdk/**/*.test.ts',
	'codex/**/*.test.ts',
	'../.eslint-plugin-local/tests/*.test.ts',
], { cwd: import.meta.dirname }).sort();

if (tests.length === 0) {
	console.error('未找到构建脚本测试。');
	process.exit(1);
}

const env = { ...process.env };
if (process.platform === 'win32' && spawnSync('openssl', ['version']).error?.code === 'ENOENT') {
	// Git for Windows includes the OpenSSL executable used by the PFX tests.
	const git = spawnSync('git', ['--exec-path'], { encoding: 'utf8' });
	if (git.status === 0) {
		const tools = path.resolve(git.stdout.trim(), '../../../usr/bin');
		if (existsSync(path.join(tools, 'openssl.exe'))) {
			env.Path = tools + path.delimiter + (env.Path ?? env.PATH ?? '');
			delete env.PATH;
		}
	}
}

const result = spawnSync(process.execPath, ['--test', ...tests], { cwd: import.meta.dirname, env, stdio: 'inherit' });
if (result.error) {
	throw result.error;
}
process.exitCode = result.status ?? 1;
