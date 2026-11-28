import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);

function run(command: string, args: string[], env = process.env) {
	const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
	if (result.error) {
		throw result.error;
	}
	if (result.status !== 0) {
		process.exit(result.status ?? 1);
	}
}

if (process.platform === 'win32') {
	if (!process.env.VSCODE_SKIP_PRELAUNCH) {
		run(process.execPath, ['build/lib/preLaunch.ts']);
	}

	const { nameShort } = JSON.parse(readFileSync(path.join(root, 'product.json'), 'utf8')) as { nameShort: string };
	const electron = path.join(root, '.build', 'electron', nameShort + '.exe');
	if (args[0] === '--builtin') {
		run(electron, ['build/builtin']);
	} else {
		const isExtensionTest = args.some(arg => arg === '--extensionTestsPath' || arg.startsWith('--extensionTestsPath='));
		const defaultArgs = isExtensionTest ? [] : ['--disable-extension=vscode.vscode-api-tests'];
		run(electron, ['.', ...defaultArgs, ...args], {
			...process.env,
			NODE_ENV: 'development',
			VSCODE_DEV: '1',
			VSCODE_CLI: '1',
			ELECTRON_ENABLE_LOGGING: '1',
			ELECTRON_ENABLE_STACK_DUMPING: '1',
		});
	}
} else {
	run('bash', ['scripts/code.sh', ...args]);
}
