/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Builds one per-target tarball for one agent SDK. Callable as both a Node
 * library function (`buildOne(...)`) and a thin CLI (the bottom of this file).
 *
 * The library form is what `produce.ts` calls during the per-platform
 * "Agent SDK: build + upload" pipeline step; the CLI form is for local
 * one-off builds during development.
 *
 * Runs on any OS — `pnpm install` with explicit platform arguments fetches
 * the foreign platform's pre-built binary package as-is from the registry,
 * no compilation involved. The tarball is then `tar`'d on whatever host is
 * doing the packaging. Each `(sdk, target)` pair has exactly one producer
 * per pipeline run (no cross-host race), so we don't need byte-identical
 * tarballs across OSes — only across re-runs on the same host, which the
 * same pnpm install + same tar version produces naturally.
 *
 * SDK version pinning:
 *   - Pinned in `agents/<sdk>/package.json` (`getAgentMeta`), with the
 *     `pnpm-lock.yaml` alongside it fixing the transitive graph.
 *   - Peer dependencies are omitted from the install (see `installSdkDependencies`), so the
 *     tarball is a function of the SDK version and target alone. A peer bump
 *     in the lockfile can no longer change the bytes at a CDN path that is
 *     already published.
 *
 * Uses node-tar (pure JS) for tar creation rather than system tar so that
 * tarballs produced on a Windows or macOS host have the same shape as ones
 * produced on Linux — same library, same flags, same output bytes given
 * the same input tree.
 */

import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as tar from 'tar';
import { pathToFileURL } from 'url';
import { findMissingNativeOptionalDep } from '../azure-pipelines/common/checkNativeOptionalDeps.ts';
import { getAgentDir, getAgentMeta, parseFlags, type Sdk, sha256OfFile } from './common.ts';

const SCRIPT = 'package.ts';

export interface IBuildResult {
	readonly tgzPath: string;
	readonly sha256: string;
	readonly sdkVersion: string;
	readonly sizeBytes: number;
}

export interface IBuildArgs {
	readonly sdk: Sdk;
	readonly sdkTarget: string;
	readonly outDir: string;
}

/**
 * Build one tarball. Copies the SDK's pinned `agents/<sdk>/{package.json,
 * pnpm-lock.yaml}` into a scratch dir, runs `pnpm install` against the
 * lockfile (byte-deterministic dep graph), chmods+normalises+tars the
 * result. Returns the produced `.tgz` path and its sha256.
 *
 * Determinism comes from the lockfile + node-tar's portable mode. Two
 * runs against the same lockfile on different hosts should produce the
 * same bytes — that's what the CDN's HEAD-then-fail upload depends on.
 */
export async function buildOne(args: IBuildArgs): Promise<IBuildResult> {
	const { name: packageName, version: sdkVersion } = getAgentMeta(args.sdk);
	const agentDir = getAgentDir(args.sdk);

	const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-sdk-pkg-'));
	try {
		for (const file of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']) {
			fs.copyFileSync(path.join(agentDir, file), path.join(stagingDir, file));
		}

		console.log(`[${SCRIPT}] Building ${packageName}@${sdkVersion} for ${args.sdkTarget} in ${stagingDir}`);
		installSdkDependencies(stagingDir, parseTargetTriple(args.sdkTarget));

		const nodeModulesDir = path.join(stagingDir, 'node_modules');

		// The SDK ships its native binary in a per-platform package declared as
		// an *optional* dependency (e.g. `@openai/codex-linux-x64`). npm does not
		// fail when an optional dependency can't be installed, so a transient
		// registry hiccup can leave the base package present but the native
		// package missing — which would silently produce a binary-less tarball
		// and upload it to the (immutable, content-addressed) CDN path, failing
		// only at runtime for end users. Fail loud here instead.
		// See https://github.com/microsoft/vscode/pull/323881.
		const missingNativeDep = findMissingNativeOptionalDep(nodeModulesDir, packageName, args.sdkTarget);
		if (missingNativeDep) {
			throw new Error(`[${SCRIPT}] pnpm install left ${packageName}@${sdkVersion} without its native package '${missingNativeDep}' for target ${args.sdkTarget} — the optional dependency was silently skipped. Refusing to build a binary-less tarball; re-run to re-fetch it.`);
		}

		chmodPlatformBinaries(nodeModulesDir, args.sdk, args.sdkTarget);

		// Runs last, so it inspects the tree exactly as `buildTarball` will
		// collect it, including the executable bits just set above.
		verifyStagedTree(args.sdk, stagingDir, args.sdkTarget, sdkVersion);

		fs.mkdirSync(args.outDir, { recursive: true });
		const tgzPath = path.join(args.outDir, `${args.sdk}-${sdkVersion}-${args.sdkTarget}.tgz`);
		await buildTarball(stagingDir, tgzPath);

		const sha256 = await sha256OfFile(tgzPath);
		const sizeBytes = fs.statSync(tgzPath).size;

		console.log(`[${SCRIPT}] Wrote ${tgzPath} (${sizeBytes} bytes, sha256=${sha256})`);
		return { tgzPath, sha256, sdkVersion, sizeBytes };
	} finally {
		fs.rmSync(stagingDir, { recursive: true, force: true });
	}
}

function parseTargetTriple(sdkTarget: string): { os: string; cpu: string; libc?: string } {
	// `darwin-arm64`, `linux-x64`, `linux-x64-musl`, `win32-x64`, …
	const match = /^([a-z0-9]+)-([a-z0-9]+)(?:-([a-z0-9]+))?$/.exec(sdkTarget);
	if (!match) {
		throw new Error(`[${SCRIPT}] Cannot parse target '${sdkTarget}'`);
	}
	const [, osStr, cpu, libc] = match;
	return { os: osStr, cpu, libc };
}


/** Subdirectories of `dir` whose name starts with `prefix`, as full paths. */
function subdirectories(dir: string, prefix = ''): string[] {
	if (!fs.existsSync(dir)) {
		return [];
	}
	return fs.readdirSync(dir, { withFileTypes: true })
		.filter(e => e.isDirectory() && e.name.startsWith(prefix))
		.map(e => path.join(dir, e.name));
}

/**
 * Every native binary in a staged tree.
 *
 * The one place that knows the per-SDK layout, since nothing in the package
 * manifests describes it: claude ships a single binary at the root of its
 * platform package, codex fills a `vendor/<rust-triple>/bin/` directory.
 * `chmodPlatformBinaries` and `verifyStagedTree` both read from here, so the
 * two can't drift.
 *
 * Returns nothing for an SDK with no entry above, which `verifyStagedTree`
 * turns into a build failure.
 */
function listPlatformBinaries(nodeModulesDir: string, sdk: Sdk, sdkTarget: string): string[] {
	const exe = sdkTarget.startsWith('win32') ? '.exe' : '';
	if (sdk === 'claude') {
		return subdirectories(path.join(nodeModulesDir, '@anthropic-ai'), 'claude-agent-sdk-')
			.map(pkgDir => path.join(pkgDir, `claude${exe}`))
			.filter(binary => fs.existsSync(binary));
	}
	if (sdk === 'codex') {
		return subdirectories(path.join(nodeModulesDir, '@openai'), 'codex-')
			.flatMap(pkgDir => subdirectories(path.join(pkgDir, 'vendor')))
			.map(tripleDir => path.join(tripleDir, 'bin'))
			.flatMap(binDir => fs.existsSync(binDir) ? fs.readdirSync(binDir).map(f => path.join(binDir, f)) : []);
	}
	return [];
}

function chmodPlatformBinaries(nodeModulesDir: string, sdk: Sdk, sdkTarget: string): void {
	for (const binary of listPlatformBinaries(nodeModulesDir, sdk, sdkTarget)) {
		fs.chmodSync(binary, 0o755);
	}
}

/**
 * Checks the staged tree the way the agent host will consume it, before the
 * bytes become immutable on the CDN. Applies to every SDK: nothing here is
 * conditioned on which one, so a new folder under `agents/` can't skip peer installation unchecked. See "Keeping the assumption honest" in README.md.
 */
function verifyStagedTree(sdk: Sdk, stagingDir: string, sdkTarget: string, sdkVersion: string): void {
	const nodeModulesDir = path.join(stagingDir, 'node_modules');
	const { name: packageName } = getAgentMeta(sdk);
	const context = `${packageName}@${sdkVersion} (${sdkTarget})`;

	const entry = resolvePackageEntry(nodeModulesDir, packageName);
	if (entry) {
		verifySdkLoads(stagingDir, entry, context);
	}

	const binaries = listPlatformBinaries(nodeModulesDir, sdk, sdkTarget);
	if (binaries.length === 0) {
		throw new Error(`[${SCRIPT}] ${context}: found no native binaries in the staged tree. Either the package layout changed, or '${sdk}' is new and needs an entry in listPlatformBinaries(); see build/agent-sdk/README.md.`);
	}
	for (const binary of binaries) {
		assertStagedBinary(binary, context);
	}
}

/**
 * The package's own importable entry, or undefined when it declares none.
 * codex ships only a `bin`, so there is nothing to import.
 *
 * Reads `main` rather than resolving `exports`, because `<package>/<main>` is
 * the literal path `claudeAgentSdkService.ts` imports at runtime.
 */
function resolvePackageEntry(nodeModulesDir: string, packageName: string): string | undefined {
	const packageDir = path.join(nodeModulesDir, ...packageName.split('/'));
	const manifestPath = path.join(packageDir, 'package.json');
	if (!fs.existsSync(manifestPath)) {
		return undefined;
	}
	const manifest: { main?: string } = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
	if (!manifest.main) {
		return undefined;
	}
	const entry = path.join(packageDir, manifest.main);
	return fs.existsSync(entry) ? entry : undefined;
}

/**
 * Present, non-empty, executable. The mode check is skipped on Windows hosts,
 * where `fs.chmodSync` only toggles the read-only flag so the POSIX bits it
 * reports back mean nothing.
 */
function assertStagedBinary(binaryPath: string, context: string): void {
	let stat: fs.Stats;
	try {
		stat = fs.statSync(binaryPath);
	} catch {
		throw new Error(`[${SCRIPT}] ${context}: no native binary at '${binaryPath}'. The agent host resolves exactly this path at runtime.`);
	}
	if (stat.size === 0) {
		throw new Error(`[${SCRIPT}] ${context}: the native binary at '${binaryPath}' is empty.`);
	}
	if (process.platform !== 'win32' && (stat.mode & 0o111) === 0) {
		throw new Error(`[${SCRIPT}] ${context}: '${binaryPath}' is not executable (mode ${(stat.mode & 0o777).toString(8)}). chmodPlatformBinaries did not reach it.`);
	}
}

const PROBE_TIMEOUT_MS = 2 * 60 * 1000;

/**
 * Imports the packaged entry point with the peers absent (see `installSdkDependencies`).
 *
 * The SDK inlines MCP, zod and ajv today but never promised to, and its
 * `peerDependencies` block says otherwise. If a future version static-imports
 * one for real, this fails the build with ERR_MODULE_NOT_FOUND instead of
 * failing on a user's machine against a tarball that is already immutable.
 *
 * Child process to keep the module out of this process's cache; timeout so a
 * stray handle fails the build instead of hanging the release job.
 */
function verifySdkLoads(stagingDir: string, entry: string, context: string): void {
	// At the staging root, so it is outside what `buildTarball` collects.
	const probePath = path.join(stagingDir, 'sdk-load-probe.mjs');
	// File-URL dynamic import, as in `claudeAgentSdkService.ts`.
	fs.writeFileSync(probePath, `await import(${JSON.stringify(pathToFileURL(entry).href)});\n`);

	console.log(`[${SCRIPT}] Verifying ${context} loads without its peerDependencies…`);
	const result = spawnSync(process.execPath, [probePath], { cwd: stagingDir, stdio: 'inherit', timeout: PROBE_TIMEOUT_MS });
	if (result.signal) {
		throw new Error(`[${SCRIPT}] ${context}: load probe was killed by ${result.signal}. For SIGTERM that means it hit the ${PROBE_TIMEOUT_MS}ms timeout, so importing '${entry}' left a timer or handle open instead of exiting.`);
	}
	if (result.error) {
		throw new Error(`[${SCRIPT}] ${context}: load probe failed to spawn: ${result.error.message}`);
	}
	if (result.status !== 0) {
		throw new Error(`[${SCRIPT}] ${context}: does not load with its peerDependencies omitted (probe exited ${result.status}; see output above). It likely started importing a peer such as '@modelcontextprotocol/sdk' or 'zod'. Either enable automatic peer installation or add that package as a real dependency in build/agent-sdk/agents/<sdk>/package.json.`);
	}
}

function installSdkDependencies(workDir: string, target: ReturnType<typeof parseTargetTriple>): void {
	// The standalone pnpm workspace disables automatic peer installation.
	const args = ['install', '--frozen-lockfile', '--prod', '--ignore-scripts', '--node-linker=hoisted',
		'--os', target.os, '--cpu', target.cpu, ...(target.libc ? ['--libc', target.libc] : [])];
	const result = spawnSync('pnpm', args, {
		cwd: workDir,
		stdio: 'inherit',
		shell: process.platform === 'win32',
	});
	if (result.error) {
		throw result.error;
	}
	if (result.status !== 0) {
		throw new Error(`[${SCRIPT}] pnpm install exited ${result.status}`);
	}
}

/**
 * Builds the gzipped tar via node-tar. Same library on every host, so the
 * output is consistent regardless of whether GNU/BSD/Windows tar is what
 * the host normally ships.
 */
async function buildTarball(stagingDir: string, outTgz: string): Promise<void> {
	await tar.c(
		{
			file: outTgz,
			cwd: stagingDir,
			gzip: { level: 9 },
			portable: true, // omit user/group names and similar host-specific metadata
			mtime: new Date(0),
			filter: name => !/^node_modules\/[.]/.test(name.replaceAll('\\', '/')),
		},
		['node_modules'],
	);
}

// #region CLI entry point
//
// Lets a developer run `node build/agent-sdk/package.ts --sdk=claude
// --target=darwin-arm64 --out=/tmp/out` to produce one tarball locally.
// The gulpfile-side packaging uses `buildOne()` directly.

function isCliInvocation(): boolean {
	// `import.meta.filename` is already a real filesystem path; comparing
	// it directly to `process.argv[1]` works on Windows (where the
	// manual `file://${argv}` construction breaks because Node URL-encodes
	// drive letters and spaces). Pattern matches `build/npm/installStateHash.ts:143`.
	return import.meta.filename === process.argv[1];
}

function parseCliArgs(): IBuildArgs {
	const flags = parseFlags(process.argv.slice(2));
	const sdk = flags.get('sdk');
	if (sdk !== 'claude' && sdk !== 'codex') {
		throw new Error(`--sdk must be 'claude' or 'codex'; got '${sdk}'`);
	}
	const sdkTarget = flags.get('target');
	if (!sdkTarget) {
		throw new Error('--target=<sdkTarget> is required');
	}
	const outDir = flags.get('out') ?? path.resolve(process.cwd(), 'out');
	return { sdk, sdkTarget, outDir };
}

if (isCliInvocation()) {
	buildOne(parseCliArgs()).catch(err => {
		console.error(err);
		process.exit(1);
	});
}

// #endregion
