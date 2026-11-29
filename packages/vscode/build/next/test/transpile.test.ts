/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { suite, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { transform } from 'esbuild';
import { SourceMapConsumer } from 'source-map';
import { qualifyDevelopmentNlsKeys } from '../../lib/devNls.ts';
import { mapWithConcurrency, transpileFile } from '../transpile.ts';

suite('transpile', () => {
	test('preserves JSON import attributes in development output', async () => {
		const directory = await mkdtemp(path.join(tmpdir(), 'vscode-transpile-json-'));
		try {
			const source = path.join(directory, 'source.ts');
			const output = path.join(directory, 'output.mjs');
			await writeFile(path.join(directory, 'payload.json'), '{"value":42}');
			await writeFile(source, "import payload from './payload.json' with { type: 'json' }; export default payload.value;");
			await transpileFile(source, output);
			const { default: value } = await import(pathToFileURL(output).href);
			assert.strictEqual(value, 42);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	test('preserves source columns around localized keys after esbuild composes source maps', async () => {
		const filename = path.resolve(import.meta.dirname, '../../../src/vs/nls-test-fixture.ts');
		const lines = [
			"import { localize } from './nls.js';",
			"export function crash() { throw new Error('Boom'); }",
			"export const row = [beforeNls(), localize('hello', 'Hello'), afterNls()];",
		];
		const source = lines.join('\n');
		const transformed = qualifyDevelopmentNlsKeys(source, filename);
		assert.ok(transformed.includes('vs/nls-test-fixture#hello'));
		const output = await transform(transformed, { loader: 'ts', format: 'esm', sourcemap: 'external', sourcefile: filename });
		const map = new SourceMapConsumer(JSON.parse(output.map));
		const generated = output.code.split('\n');

		for (const [token, sourceLine] of [['new Error', 2], ['beforeNls', 3], ['afterNls', 3]] as const) {
			const generatedLine = generated.findIndex(line => line.includes(token));
			assert.notStrictEqual(generatedLine, -1, token);
			const position = map.originalPositionFor({ line: generatedLine + 1, column: generated[generatedLine].indexOf(token) });
			assert.deepStrictEqual({ line: position.line, column: position.column }, {
				line: sourceLine,
				column: lines[sourceLine - 1].indexOf(token),
			}, token);
		}
	});

	test('bounds concurrent work and preserves result order', async () => {
		let active = 0;
		let maximumActive = 0;

		const results = await mapWithConcurrency([0, 1, 2, 3, 4], 2, async item => {
			active++;
			maximumActive = Math.max(maximumActive, active);
			await new Promise(resolve => setImmediate(resolve));
			active--;
			return item * 2;
		});

		assert.deepStrictEqual({ maximumActive, results }, {
			maximumActive: 2,
			results: [0, 2, 4, 6, 8],
		});
	});

	test('propagates errors and stops scheduling work', async () => {
		const started: number[] = [];

		await assert.rejects(mapWithConcurrency([0, 1, 2, 3], 2, async item => {
			started.push(item);
			if (item === 0) {
				throw new Error('expected failure');
			}
			await new Promise(resolve => setImmediate(resolve));
		}), /expected failure/);

		assert.deepStrictEqual(started, [0, 1]);
	});
});
