/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile, spawnSync } from 'child_process';
import { constants, mkdtempSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';
import { promisify } from 'util';
import manifests from '../../../cgmanifest.json' with { type: 'json' };
import { additionalDeps } from './dep-lists.ts';
import type { DebianArchString } from './types.ts';

const execFileAsync = promisify(execFile);

export async function generatePackageDeps(files: string[], arch: DebianArchString, chromiumSysroot: string, vscodeSysroot: string): Promise<Set<string>[]> {
	const script = await downloadDpkgShlibdeps();
	const directory = mkdtempSync(path.join(tmpdir(), 'vscode-dpkg-shlibdeps-'));
	try {
		const scriptPath = path.join(directory, 'dpkg-shlibdeps.pl');
		writeFileSync(scriptPath, script);
		return [...files.map(file => calculatePackageDeps(file, arch, chromiumSysroot, vscodeSysroot, scriptPath)), new Set(additionalDeps)];
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

async function downloadDpkgShlibdeps(): Promise<string> {
	const chromium = manifests.registrations.find(registration => registration.component.git?.name === 'chromium');
	if (!chromium?.version) {
		throw new Error('Chromium revision is missing from cgmanifest.json.');
	}
	const scriptPath = 'third_party/dpkg-shlibdeps/dpkg-shlibdeps.pl';
	const version = encodeURIComponent(chromium.version);
	const mirror = `https://raw.githubusercontent.com/chromium/chromium/${version}/${scriptPath}`;
	const gitiles = `https://chromium.googlesource.com/chromium/src/+/refs/tags/${version}/${scriptPath}?format=TEXT`;
	// curl honors the environment proxy and bypass settings used by Linux builders.
	const curlArgs = ['--fail', '--silent', '--show-error', '--location', '--retry', '1', '--retry-max-time', '25', '--max-time', '15'];
	let script: string;
	try {
		({ stdout: script } = await execFileAsync('curl', [...curlArgs, mirror], { encoding: 'utf-8' }));
	} catch (error) {
		console.warn(`Could not fetch Chromium dpkg-shlibdeps from GitHub (${error}). Retrying via Chromium Gitiles.`);
		const { stdout } = await execFileAsync('curl', [...curlArgs, gitiles], { encoding: 'utf-8' });
		script = Buffer.from(stdout, 'base64').toString('utf-8');
	}
	if (!script.startsWith('#!/usr/bin/perl\n')) {
		throw new Error(`Chromium dpkg-shlibdeps for ${chromium.version} did not return a Perl script.`);
	}
	return script;
}

// Based on https://source.chromium.org/chromium/chromium/src/+/main:chrome/installer/linux/debian/calculate_package_deps.py.
function calculatePackageDeps(binaryPath: string, arch: DebianArchString, chromiumSysroot: string, vscodeSysroot: string, scriptPath: string): Set<string> {
	try {
		if (!(statSync(binaryPath).mode & constants.S_IXUSR)) {
			throw new Error(`Binary ${binaryPath} needs to have an executable bit set.`);
		}
	} catch (e) {
		// The package might not exist. Don't re-throw the error here.
		console.error('Tried to stat ' + binaryPath + ' but failed.');
	}

	const cmd = [scriptPath, '--ignore-weak-undefined', '--ignore-missing-info'];
	switch (arch) {
		case 'amd64':
			cmd.push(`-l${chromiumSysroot}/usr/lib/x86_64-linux-gnu`,
				`-l${chromiumSysroot}/lib/x86_64-linux-gnu`,
				`-l${vscodeSysroot}/usr/lib/x86_64-linux-gnu`,
				`-l${vscodeSysroot}/lib/x86_64-linux-gnu`);
			break;
		case 'armhf':
			cmd.push(`-l${chromiumSysroot}/usr/lib/arm-linux-gnueabihf`,
				`-l${chromiumSysroot}/lib/arm-linux-gnueabihf`,
				`-l${vscodeSysroot}/usr/lib/arm-linux-gnueabihf`,
				`-l${vscodeSysroot}/lib/arm-linux-gnueabihf`);
			break;
		case 'arm64':
			cmd.push(`-l${chromiumSysroot}/usr/lib/aarch64-linux-gnu`,
				`-l${chromiumSysroot}/lib/aarch64-linux-gnu`,
				`-l${vscodeSysroot}/usr/lib/aarch64-linux-gnu`,
				`-l${vscodeSysroot}/lib/aarch64-linux-gnu`);
			break;
		case 'ppc64el':
		case 'ppc64le':
			cmd.push(`-l${chromiumSysroot}/usr/lib/powerpc64le-linux-gnu`,
				`-l${chromiumSysroot}/lib/powerpc64le-linux-gnu`,
				`-l${vscodeSysroot}/usr/lib/powerpc64le-linux-gnu`,
				`-l${vscodeSysroot}/lib/powerpc64le-linux-gnu`);
			break;
		case 'riscv64':
			cmd.push(`-l${chromiumSysroot}/usr/lib/riscv64-linux-gnu`,
				`-l${chromiumSysroot}/lib/riscv64-linux-gnu`,
				`-l${vscodeSysroot}/usr/lib/riscv64-linux-gnu`,
				`-l${vscodeSysroot}/lib/riscv64-linux-gnu`);
			break;
		case 's390x':
			cmd.push(`-l${chromiumSysroot}/usr/lib/s390x-linux-gnu`,
				`-l${chromiumSysroot}/lib/s390x-linux-gnu`,
				`-l${vscodeSysroot}/usr/lib/s390x-linux-gnu`,
				`-l${vscodeSysroot}/lib/s390x-linux-gnu`);
			break;
	}
	cmd.push(`-l${chromiumSysroot}/usr/lib`);
	cmd.push(`-l${path.dirname(path.resolve(binaryPath))}`);
	cmd.push(`-L${vscodeSysroot}/debian/libxkbfile1/DEBIAN/shlibs`);
	cmd.push('-O', '-e', path.resolve(binaryPath));

	const dpkgShlibdepsResult = spawnSync('perl', cmd, { cwd: chromiumSysroot });
	if (dpkgShlibdepsResult.status !== 0) {
		throw new Error(`dpkg-shlibdeps failed with exit code ${dpkgShlibdepsResult.status}. stderr:\n${dpkgShlibdepsResult.stderr} `);
	}

	const shlibsDependsPrefix = 'shlibs:Depends=';
	const requiresList = dpkgShlibdepsResult.stdout.toString('utf-8').trimEnd().split('\n');
	let depsStr = '';
	for (const line of requiresList) {
		if (line.startsWith(shlibsDependsPrefix)) {
			depsStr = line.substring(shlibsDependsPrefix.length);
		}
	}
	// Refs https://chromium-review.googlesource.com/c/chromium/src/+/3572926
	// Chromium depends on libgcc_s, is from the package libgcc1.  However, in
	// Bullseye, the package was renamed to libgcc-s1.  To avoid adding a dep
	// on the newer package, this hack skips the dep.  This is safe because
	// libgcc-s1 is a dependency of libc6.  This hack can be removed once
	// support for Debian Buster and Ubuntu Bionic are dropped.
	//
	// Remove kerberos native module related dependencies as the versions
	// computed from sysroot will not satisfy the minimum supported distros
	// Refs https://github.com/microsoft/vscode/issues/188881.
	// TODO(deepak1556): remove this workaround in favor of computing the
	// versions from build container for native modules.
	const filteredDeps = depsStr.split(', ').filter(dependency => {
		return !dependency.startsWith('libgcc-s1');
	}).map(dependency => {
		return dependency.startsWith('libasound2 (>= 1.0.17)') ? 'libasound2t64 (>= 1.2.12) | libasound2 (>= 1.0.17) | liboss4-salsa-asound2' : dependency;
	}).sort();
	const requires = new Set(filteredDeps);
	return requires;
}
