import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export function releaseAssets(version) {
	const app = 'VSCodemo';
	const binary = 'vscodemo';
	const files = [];

	function remote(platform, arch) {
		files.push(`${binary}-reh-${platform}-${arch}-${version}.tar.gz`,
			`${binary}-reh-web-${platform}-${arch}-${version}.tar.gz`);
	}

	function cli(platform, arch) {
		files.push(`${binary}-cli-${platform}-${arch}-${version}.tar.gz`);
	}

	for (const arch of ['x64', 'arm64']) {
		files.push(`${app}Setup-${arch}-${version}.exe`, `${app}UserSetup-${arch}-${version}.exe`,
			`${app}-win32-${arch}-${version}.zip`, `${app}.${arch}.${version}.dmg`,
			`${app}-darwin-${arch}-${version}.zip`);
		cli('win32', arch);
		cli('darwin', arch);
		remote('darwin', arch);
		remote('alpine', arch);
	}
	files.push(`${app}-x64-${version}.msi`, `${app}-x64-updates-disabled-${version}.msi`);
	remote('win32', 'x64');

	for (const [arch, deb, rpm] of [
		['x64', 'amd64', 'x86_64'],
		['arm64', 'arm64', 'aarch64'],
		['ppc64le', 'ppc64el', 'ppc64le'],
	]) {
		files.push(`${binary}_${version}_${deb}.deb`, `${binary}-${version}-el8.${rpm}.rpm`);
		cli('linux', arch);
	}
	for (const arch of ['x64', 'arm64', 'ppc64le', 'riscv64', 'loong64']) {
		files.push(`${app}-linux-${arch}-${version}.tar.gz`);
	}
	for (const arch of ['x64', 'arm64', 'armhf', 'ppc64le', 'riscv64', 'loong64', 's390x']) {
		remote('linux', arch);
	}
	for (const arch of ['x86_64', 'aarch64']) {
		const appImage = `${app}-${version}-anylinux-${arch}.AppImage`;
		files.push(appImage, appImage + '.zsync');
	}
	return [...files, `${app}-${version}-src.tar.gz`, `${app}-${version}-src.zip`];
}

async function verifyAssets(directory, version) {
	const files = releaseAssets(version);
	const entries = new Set(await readdir(directory));
	for (const name of files) {
		for (const suffix of ['', '.sha1', '.sha256']) {
			if (!entries.delete(name + suffix)) {
				throw new Error(`缺少发行文件 ${name}${suffix}`);
			}
		}
	}
	if (entries.size) {
		throw new Error(`存在未登记的发行文件 ${[...entries].join(', ')}`);
	}

	for (const name of files) {
		const file = path.join(directory, name);
		const digests = ['sha1', 'sha256'].map(algorithm => [algorithm, createHash(algorithm)]);
		for await (const chunk of createReadStream(file)) {
			for (const [, digest] of digests) {
				digest.update(chunk);
			}
		}
		for (const [algorithm, digest] of digests) {
			const checksum = (await readFile(`${file}.${algorithm}`, 'utf8')).trim().split(/\s+/, 1)[0];
			if (checksum !== digest.digest('hex')) {
				throw new Error(`${name} 的 ${algorithm} 校验失败`);
			}
		}
	}
	console.log(`已验证 ${files.length} 个发行文件及其 SHA-1、SHA-256 校验和。`);
}

if (import.meta.main) {
	const [directory, version] = process.argv.slice(2);
	if (!directory || !version) {
		throw new Error('用法: node verify-release-assets.mjs <发行目录> <版本>');
	}
	await verifyAssets(directory, version);
}
