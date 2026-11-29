// 发现构建和 ESLint 插件测试，并将文件路径直接传给 Node.js 测试运行器。
import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';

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

const result = spawnSync(process.execPath, ['--test', ...tests], { cwd: import.meta.dirname, stdio: 'inherit' });
if (result.error) {
	throw result.error;
}
process.exitCode = result.status ?? 1;
