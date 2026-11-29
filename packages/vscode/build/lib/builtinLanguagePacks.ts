// 将锁定的 VS Code 本地化资源安装为内置扩展。
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const vscodeRoot = path.resolve(import.meta.dirname, '../..');
const packPrefix = 'vscode-language-pack-';
const stagingMarker = '.vscodemo-commit';

const zhCNWorkbenchTranslations = {
	'vs/workbench/browser/parts/titlebar/titlebarPart': {
		themeSwitcher: '切换颜色主题',
	},
	'vs/workbench/browser/parts/titlebar/titlebarThemeSwitcher': {
		followSystem: '跟随系统',
		lightTheme: '浅色',
		darkTheme: '深色',
	},
};

export async function buildBuiltinLanguagePacks(): Promise<void> {
	const source = path.join(vscodeRoot, '../vscode-loc');
	const i18nPath = path.join(source, 'i18n');
	const packs = (await readdir(i18nPath, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
		if (error.code !== 'ENOENT') { throw error; }
		throw new Error('缺少 vscode-loc 子模块。请运行 git submodule update --init -- packages/vscode-loc。');
	})).filter(entry => entry.isDirectory() && entry.name.startsWith(packPrefix)).map(entry => entry.name).sort();
	if (!packs.length) {
		throw new Error('vscode-loc 子模块中缺少内置语言包。');
	}

	const stagedCommit = await readFile(path.join(source, stagingMarker), 'utf8').catch((error: NodeJS.ErrnoException) => {
		if (error.code !== 'ENOENT') { throw error; }
		return undefined;
	});
	const commit = stagedCommit?.trim() ?? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: source, encoding: 'utf8' }).trim();
	const extensionsPath = path.join(vscodeRoot, 'extensions');
	const marker = path.join(vscodeRoot, '.build', 'builtin-language-packs.json');
	const snapshot = JSON.stringify({ commit, packs, zhCNWorkbenchTranslations });
	const current = await readFile(marker, 'utf8').catch((error: NodeJS.ErrnoException) => {
		if (error.code !== 'ENOENT') { throw error; }
		return undefined;
	});
	const installed = (await readdir(extensionsPath)).filter(name => name.startsWith(packPrefix)).sort();
	if (current === snapshot && JSON.stringify(installed) === JSON.stringify(packs)) {
		const complete = await Promise.all(packs.map(name => readFile(path.join(extensionsPath, name, 'package.json')).then(() => true, () => false)));
		if (complete.every(Boolean)) { return; }
	}

	await rm(marker, { force: true });
	for (const name of installed) {
		await rm(path.join(extensionsPath, name), { recursive: true, force: true });
	}
	for (const name of packs) {
		const packSource = path.join(i18nPath, name);
		const destination = path.join(extensionsPath, name);
		await mkdir(destination, { recursive: true });
		for (const file of ['package.json', 'translations', 'README.md', 'CHANGELOG.md', 'languagepack.png']) {
			await cp(path.join(packSource, file), path.join(destination, file), { recursive: true });
		}
		await cp(path.join(source, 'LICENSE.md'), path.join(destination, 'LICENSE.md'));
		if (name === `${packPrefix}zh-hans`) {
			const translationsPath = path.join(destination, 'translations', 'main.i18n.json');
			const translations = JSON.parse(await readFile(translationsPath, 'utf8'));
			for (const [module, messages] of Object.entries(zhCNWorkbenchTranslations)) {
				translations.contents[module] = { ...translations.contents[module], ...messages };
			}
			await writeFile(translationsPath, JSON.stringify(translations));
		}
	}

	await mkdir(path.dirname(marker), { recursive: true });
	await writeFile(marker, snapshot);
}
