/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// 供开发宿主下载构建产物时使用代理环境变量和 Windows 系统代理。
import { execFileSync } from 'node:child_process';
import { EnvHttpProxyAgent } from 'undici';

export function getDownloadDispatcher(target: string): EnvHttpProxyAgent {
	return new EnvHttpProxyAgent({ httpsProxy: getWindowsSystemProxy(target) });
}

function getWindowsSystemProxy(target: string): string | undefined {
	if (process.platform !== 'win32' || process.env.HTTPS_PROXY || process.env.HTTP_PROXY) {
		return undefined;
	}

	try {
		const proxy = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
			$target = [Uri]$env:VSCODE_DOWNLOAD_PROXY_TARGET
			$proxy = [Net.WebRequest]::GetSystemWebProxy()
			if (!$proxy.IsBypassed($target)) { $proxy.GetProxy($target).AbsoluteUri }
		`], {
			env: { ...process.env, VSCODE_DOWNLOAD_PROXY_TARGET: target },
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
			timeout: 5000,
			windowsHide: true,
		}).trim();

		if (proxy) {
			console.log('Using the Windows system proxy for development downloads.');
		}
		return proxy || undefined;
	} catch {
		return undefined;
	}
}
