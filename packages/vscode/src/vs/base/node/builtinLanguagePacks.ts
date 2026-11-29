/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from 'crypto';
import { promises } from 'fs';
import { join } from '../common/path.js';
import type { ILanguagePack } from '../../nls.js';

interface IBuiltinLanguagePackManifest {
	readonly name: string;
	readonly publisher: string;
	readonly version: string;
	readonly contributes: {
		readonly localizations: readonly {
			readonly languageId: string;
			readonly languageName: string;
			readonly localizedLanguageName?: string;
			readonly translations: readonly { readonly id: string; readonly path: string }[];
		}[];
	};
}

/** Read bundled language packs directly so that they are available before the extension host starts. */
export async function readBuiltinLanguagePacks(extensionsPath: string): Promise<Record<string, ILanguagePack>> {
	const entries = await promises.readdir(extensionsPath, { withFileTypes: true }).catch(() => []);
	const packs: Record<string, ILanguagePack> = Object.create(null);
	await Promise.all(entries.filter(entry => entry.isDirectory() && entry.name.startsWith('vscode-language-pack-')).map(async entry => {
		const extensionPath = join(extensionsPath, entry.name);
		try {
			const manifest = JSON.parse(await promises.readFile(join(extensionPath, 'package.json'), 'utf8')) as IBuiltinLanguagePackManifest;
			if (manifest.publisher !== 'MS-CEINTL' || manifest.name !== entry.name) {
				return;
			}
			for (const localization of manifest.contributes.localizations) {
				const translations = Object.fromEntries(localization.translations.map(translation => [translation.id, join(extensionPath, translation.path)]));
				const main = await promises.stat(translations.vscode);
				const hash = createHash('sha256').update(JSON.stringify([manifest.version, translations, main.mtimeMs, main.size])).digest('hex');
				packs[localization.languageId.toLowerCase()] = {
					hash,
					label: localization.localizedLanguageName ?? localization.languageName,
					extensions: [{ extensionIdentifier: { id: 'ms-ceintl.' + manifest.name.toLowerCase() }, version: manifest.version }],
					translations,
				};
			}
		} catch {
			// An incomplete language pack must not prevent the editor from starting.
		}
	}));
	return packs;
}
