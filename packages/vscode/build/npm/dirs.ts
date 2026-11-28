/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from 'fs';

/**
 * Complete list of directories where pnpm should be executed to install node modules
 */
export const dirs = [
	'',
	'build',
	'build/rspack',
	'build/vite',
	'extensions',
	'extensions/configuration-editing',
	'extensions/github-authentication',
	'extensions/json-language-features',
	'extensions/json-language-features/server',
	'extensions/markdown-language-features',
	'extensions/markdown-math',
	'extensions/mermaid-markdown-features',
	'extensions/search-result',
	'extensions/vscode-api-tests',
	'extensions/vscode-test-resolver',
	...(process.env['VSCODE_SKIP_REMOTE_DEPENDENCIES'] === '1' ? [] : ['remote', 'remote/web']),
	'test/automation',
	'test/integration/browser',
	'test/monaco',
	'test/smoke',
	'test/scenario',
	'test/mcp',
	'.vscode/extensions/vscode-selfhost-import-aid',
	'.vscode/extensions/vscode-selfhost-test-provider',
	'.vscode/extensions/vscode-extras',
	'.vscode/extensions/vscode-pr-pinger',
];

if (existsSync(`${import.meta.dirname}/../../.build/distro/npm`)) {
	dirs.push('.build/distro/npm');
	if (process.env['VSCODE_SKIP_REMOTE_DEPENDENCIES'] !== '1') {
		dirs.push('.build/distro/npm/remote', '.build/distro/npm/remote/web');
	}
}
