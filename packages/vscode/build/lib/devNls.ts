// 为未打包的宿主代码生成稳定的模块级翻译键，增量编译时无需重排消息索引。
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { analyzeLocalizeCalls, TextModel, generateNLSSourceMap, type NLSEdit } from './nls-analysis.ts';

const sourceRoot = path.resolve(import.meta.dirname, '../../src');

export const devNlsMarker = '.vscodemo-dev-nls-v2';

export function writeDevNlsMarker(outDir: string): Promise<void> {
	return writeFile(path.join(outDir, devNlsMarker), '1');
}

export function qualifyDevelopmentNlsKeys(source: string, sourcePath: string): string {
	const relativePath = path.relative(sourceRoot, sourcePath);
	if (relativePath.startsWith('..') || path.isAbsolute(relativePath)
		|| !source.includes('/nls.js') || !source.includes('localize')) {
		return source;
	}

	const moduleId = relativePath.replaceAll(path.sep, '/').replace(/\.ts$/, '');
	const prefix = moduleId + '#';
	const starts = [...analyzeLocalizeCalls(source, 'localize'), ...analyzeLocalizeCalls(source, 'localize2')]
		.flatMap(call => call.keyLiteralStart ? [call.keyLiteralStart] : [])
		.sort((a, b) => b.line - a.line || b.character - a.character);
	if (starts.length === 0) {
		return source;
	}

	const model = new TextModel(source);
	const edits: NLSEdit[] = [];
	for (const start of starts) {
		model.apply({ start, end: start }, prefix);
		edits.push({ line: start.line, startCol: start.character, endCol: start.character, newLength: prefix.length });
	}
	const sourceMap = generateNLSSourceMap(source, sourcePath, edits);
	return model.toString() + '\n//# sourceMappingURL=data:application/json;base64,' + Buffer.from(sourceMap).toString('base64');
}
