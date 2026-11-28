/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// 供开发宿主下载构建产物时使用代理环境变量和 Windows 系统代理。
import { setTimeout } from 'node:timers/promises';
import { EnvHttpProxyAgent } from 'undici';

export async function getDownloadDispatcher(target: string): Promise<EnvHttpProxyAgent> {
	return new EnvHttpProxyAgent({ httpsProxy: await getWindowsSystemProxy(target) });
}

async function getWindowsSystemProxy(target: string): Promise<string | undefined> {
	if (process.platform !== 'win32' || process.env.HTTPS_PROXY || process.env.HTTP_PROXY) {
		return undefined;
	}

	try {
		const { resolveProxy } = await import('@vscodium/os-proxy-resolver');
		const proxies = await Promise.race([resolveProxy(target), setTimeout(5000, undefined, { ref: false })]);
		const proxy = proxies?.[0];
		if (proxy?.kind === 'http' && proxy.host) {
			console.log('Using the Windows system proxy for development downloads.');
			return proxy.host.startsWith('https://') ? proxy.host : `http://${proxy.host}`;
		}
	} catch {
		// The platform-specific resolver may be unavailable in a cross-platform checkout.
	}
	return undefined;
}
