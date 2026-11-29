/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../base/common/event.js';
import { IJSONSchema } from '../../../../base/common/jsonSchema.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { commandsExtensionPoint } from '../../../services/actions/common/menusExtensionPoint.js';
import { ExtensionsRegistry } from '../../../services/extensions/common/extensionsRegistry.js';

export interface IRibbonIconPath {
	readonly light: string;
	readonly dark: string;
}

export type RibbonItemSize = 'full' | 'half' | 'third';
export type RibbonItemStyle = 'icon' | 'iconAndLabel';
export type RibbonItemType = 'button' | 'splitButton' | 'dropdown';
/*
 * 下拉浮层布局：
 * - `menu`（默认）：竖排命令列表，复用 `--vscode-menu-*` 色板，适合纯命令。
 * - `panel`：Word 风格的紧凑面板，带可选标题、网格化大图标按钮、可选自定义
 *   内容区，使用 `--vscode-ribbon-dropdown-*` 专用色板。扩展声明 `layout:
 *   'panel'` 即可让分组/单体/分割下拉弹出面板而非菜单。
 */
export type RibbonMenuLayout = 'menu' | 'panel' | 'gallery';

export interface IRibbonResponsiveLayoutContribution {
	readonly size?: RibbonItemSize;
	readonly style?: RibbonItemStyle;
}

export interface IRibbonResponsiveMenuContribution {
	readonly id: string;
	readonly title: string;
	readonly icon: string | IRibbonIconPath;
}

export interface IRibbonCustomContentContribution {
	readonly html: string;
	readonly css?: string;
	readonly width?: number;
	readonly height?: number;
}

export interface IRibbonMenuContribution {
	readonly items?: readonly IRibbonItemContribution[];
	readonly custom?: IRibbonCustomContentContribution;
	/** Actions rendered at the bottom of a panel; ignored unless `layout` is `panel`. */
	readonly footer?: readonly IRibbonItemContribution[];
	readonly layout?: RibbonMenuLayout;
	readonly title?: string;
	readonly columns?: number;
}

export interface IRibbonItemContribution {
	readonly type?: RibbonItemType;
	readonly command?: string;
	readonly title?: string;
	readonly icon?: string | IRibbonIconPath;
	readonly menu?: IRibbonMenuContribution;
	readonly submenuMode?: 'replace' | 'flyout';
	readonly description?: string;
	readonly tooltip?: string;
	readonly keybinding?: string;
	readonly preview?: string;
	/** Only rendered in menus, panels and galleries. */
	readonly heading?: boolean;
	/** Only rendered in menus, panels and galleries. */
	readonly separator?: boolean;
	readonly disabled?: boolean;
	readonly placeholder?: boolean;
	readonly pressed?: boolean;
	readonly size?: RibbonItemSize;
	readonly style?: RibbonItemStyle;
	readonly responsive?: readonly IRibbonResponsiveLayoutContribution[];
	readonly responsiveMenu?: IRibbonResponsiveMenuContribution;
	readonly order?: number;
	readonly when?: string;
	readonly arguments?: readonly unknown[];
}

export interface IRibbonGroupContribution {
	readonly id: string;
	readonly title: string;
	readonly order?: number;
	readonly when?: string;
	readonly items: readonly IRibbonItemContribution[];
	readonly layout?: 'default' | 'gallery';
	readonly dialogLauncher?: {
		readonly command: string;
		readonly arguments?: readonly unknown[];
		readonly title?: string;
		readonly icon?: IRibbonItemContribution['icon'];
	};
}

export interface IRibbonTabContribution {
	readonly id: string;
	readonly title: string;
	readonly order?: number;
	readonly default?: boolean;
	readonly when?: string;
	readonly groups: readonly IRibbonGroupContribution[];
}

interface IRibbonContribution {
	readonly tabs: readonly IRibbonTabContribution[];
}

export interface IRegisteredRibbonTab extends IRibbonTabContribution {
	readonly extensionId: string;
	readonly extensionLocation: URI;
}

export const enum RibbonBuiltinTabId {
	File = 'workbench.ribbon.file',
	View = 'workbench.ribbon.view',
	Help = 'workbench.ribbon.help',
}

const reservedTabIds = new Set<string>([
	RibbonBuiltinTabId.File,
	RibbonBuiltinTabId.View,
	RibbonBuiltinTabId.Help,
]);

export function isReservedRibbonTabId(id: string): boolean {
	return reservedTabIds.has(id);
}

class RibbonRegistry {
	private readonly _onDidChange = new Emitter<void>();
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private _tabs: readonly IRegisteredRibbonTab[] = [];

	get tabs(): readonly IRegisteredRibbonTab[] {
		return this._tabs;
	}

	setTabs(tabs: readonly IRegisteredRibbonTab[]): void {
		this._tabs = tabs;
		this._onDidChange.fire();
	}
}

export const ribbonRegistry = new RibbonRegistry();

const orderProperty: IJSONSchema = {
	type: 'number',
	description: localize('ribbon.order', "Controls the order of the contributed Ribbon element."),
};

const whenProperty: IJSONSchema = {
	type: 'string',
	description: localize('ribbon.when', "Condition which must be true to show this Ribbon element."),
};

const ribbonCustomContentSchema: IJSONSchema = {
	type: 'object',
	additionalProperties: false,
	required: ['html'],
	properties: {
		html: { type: 'string', description: localize('ribbon.customHtml', "HTML rendered inside an isolated Ribbon menu frame.") },
		css: { type: 'string', description: localize('ribbon.customCss', "CSS applied only inside the isolated Ribbon menu frame.") },
		width: { type: 'number', minimum: 160, maximum: 1200, default: 360 },
		height: { type: 'number', minimum: 80, maximum: 800, default: 280 },
	},
};

const ribbonIconProperty: IJSONSchema = {
	description: localize('ribbon.icon', "Theme icon such as `{0}`, an extension-relative icon path, or light and dark icon paths.", '$(add)'),
	anyOf: [
		{ type: 'string' },
		{ type: 'object', required: ['light', 'dark'], additionalProperties: false, properties: { light: { type: 'string' }, dark: { type: 'string' } } },
	],
};

const ribbonItemBranches: IJSONSchema[] = [
	{ required: ['title', 'heading'], properties: { heading: { const: true } }, not: { anyOf: [{ required: ['command'] }, { required: ['menu'] }] } },
	{ required: ['separator'], properties: { separator: { const: true } }, not: { anyOf: [{ required: ['command'] }, { required: ['menu'] }] } },
	{ required: ['title', 'placeholder'], properties: { placeholder: { const: true } }, not: { anyOf: [{ required: ['command'] }, { required: ['menu'] }] } },
	{ required: ['title', 'icon', 'command'], not: { required: ['menu'] }, properties: { type: { enum: ['button'] } } },
	{ required: ['title', 'icon', 'type', 'command', 'menu'], properties: { type: { enum: ['splitButton'] } } },
	{ required: ['title', 'icon', 'type', 'menu'], not: { required: ['command'] }, properties: { type: { enum: ['dropdown'] } } },
];

const ribbonItemSchema: IJSONSchema = {
	type: 'object',
	additionalProperties: false,
	oneOf: ribbonItemBranches,
	properties: {
		type: { type: 'string', enum: ['button', 'splitButton', 'dropdown'], default: 'button', description: localize('ribbon.itemType', "A command button, an Office-style split button, or a menu-only dropdown button.") },
		command: { type: 'string', description: localize('ribbon.command', "Identifier of a command declared in the commands contribution point.") },
		title: { type: 'string', description: localize('ribbon.itemTitle', "Human readable label of the Ribbon command.") },
		icon: ribbonIconProperty,
		submenuMode: { type: 'string', enum: ['replace', 'flyout'], default: 'replace' },
		description: { type: 'string', description: localize('ribbon.description', "Additional text displayed in menus, panels and galleries.") },
		tooltip: { type: 'string' },
		keybinding: { type: 'string' },
		preview: { type: 'string', description: localize('ribbon.preview', "Gallery preview image relative to the extension folder, or a data URI.") },
		heading: { type: 'boolean' },
		separator: { type: 'boolean' },
		disabled: { type: 'boolean' },
		placeholder: { type: 'boolean' },
		pressed: { type: 'boolean' },
		order: orderProperty,
		size: { type: 'string', enum: ['full', 'half', 'third'], default: 'full', description: localize('ribbon.itemSize', "Button height relative to the Ribbon content: full, half, or third.") },
		style: { type: 'string', enum: ['icon', 'iconAndLabel'], default: 'iconAndLabel', description: localize('ribbon.itemStyle', "Compact button content: icon only, or an icon followed by its label. Full-height buttons always place the icon above the label.") },
		responsive: {
			type: 'array',
			items: {
				type: 'object',
				additionalProperties: false,
				minProperties: 1,
				properties: {
					size: { type: 'string', enum: ['full', 'half', 'third'] },
					style: { type: 'string', enum: ['icon', 'iconAndLabel'], default: 'iconAndLabel' },
				},
			},
			description: localize('ribbon.itemResponsive', "Ordered compact layouts used when the Ribbon does not have enough width."),
		},
		responsiveMenu: {
			type: 'object',
			additionalProperties: false,
			required: ['id', 'title', 'icon'],
			properties: {
				id: { type: 'string' },
				title: { type: 'string' },
				icon: {
					anyOf: [
						{ type: 'string' },
						{ type: 'object', required: ['light', 'dark'], additionalProperties: false, properties: { light: { type: 'string' }, dark: { type: 'string' } } },
					],
				},
			},
			description: localize('ribbon.itemResponsiveMenu', "Combines items with the same id into this dropdown when compact layouts are not enough."),
		},
		when: whenProperty,
		arguments: { type: 'array', description: localize('ribbon.arguments', "Arguments passed to the command."), items: {} },
		menu: {
			type: 'object',
			additionalProperties: false,
			minProperties: 1,
			properties: {
				items: { type: 'array', minItems: 1, items: { $ref: '#/definitions/ribbonItem' } },
				custom: ribbonCustomContentSchema,
				footer: {
					type: 'array',
					items: { $ref: '#/definitions/ribbonItem' },
					description: localize('ribbon.menuFooter', "Actions rendered at the bottom of a panel; ignored unless layout is 'panel'."),
				},
				layout: { type: 'string', enum: ['menu', 'panel', 'gallery'], default: 'menu', description: localize('ribbon.menuLayout', "Popup style: a vertical command menu, a panel with large-icon buttons, or a gallery of previews.") },
				title: { type: 'string', description: localize('ribbon.menuTitle', "Optional panel header shown when layout is 'panel'.") },
				columns: { type: 'number', minimum: 1, maximum: 8, description: localize('ribbon.menuColumns', "Suggested column count. Defaults to 3 for panel and 4 for gallery.") },
			},
		},
	},
};

const ribbonGroupItemSchema: IJSONSchema = {
	...ribbonItemSchema,
	oneOf: ribbonItemBranches.slice(2),
	not: { anyOf: [{ required: ['heading'] }, { required: ['separator'] }] },
};

const ribbonGroupSchema: IJSONSchema = {
	type: 'object',
	additionalProperties: false,
	required: ['id', 'title', 'items'],
	properties: {
		id: { type: 'string' },
		title: { type: 'string' },
		order: orderProperty,
		when: whenProperty,
		items: { type: 'array', minItems: 1, items: ribbonGroupItemSchema },
		layout: { type: 'string', enum: ['default', 'gallery'], default: 'default' },
		dialogLauncher: {
			type: 'object',
			additionalProperties: false,
			required: ['command'],
			properties: {
				command: { type: 'string' },
				arguments: { type: 'array', items: {} },
				title: { type: 'string' },
				icon: ribbonIconProperty,
			},
		},
	},
};

const ribbonContributionSchema: IJSONSchema = {
	description: localize('vscode.extension.contributes.ribbon', "Contributes tabs, groups, and commands to the Workbench Ribbon."),
	type: 'object',
	additionalProperties: false,
	required: ['tabs'],
	definitions: { ribbonItem: ribbonItemSchema },
	properties: {
		tabs: {
			type: 'array',
			minItems: 1,
			items: {
				type: 'object',
				additionalProperties: false,
				required: ['id', 'title', 'groups'],
				properties: {
					id: { type: 'string' },
					title: { type: 'string' },
					order: orderProperty,
					default: { type: 'boolean' },
					when: whenProperty,
					groups: { type: 'array', minItems: 1, items: ribbonGroupSchema },
				},
			},
		},
	},
};

const ribbonExtensionPoint = ExtensionsRegistry.registerExtensionPoint<IRibbonContribution>({
	extensionPoint: 'ribbon',
	deps: [commandsExtensionPoint],
	jsonSchema: ribbonContributionSchema,
});

function orderOf(value: { readonly order?: number }): number {
	return typeof value.order === 'number' ? value.order : 0;
}

function sortItems(items: readonly IRibbonItemContribution[]): IRibbonItemContribution[] {
	return items.map(item => item.menu ? {
		...item,
		menu: {
			...item.menu,
			items: item.menu.items && sortItems(item.menu.items),
			footer: item.menu.footer && sortItems(item.menu.footer),
		},
	} : item).sort((a, b) => orderOf(a) - orderOf(b) || (a.command ?? a.title ?? '').localeCompare(b.command ?? b.title ?? ''));
}

ribbonExtensionPoint.setHandler((extensions) => {
	const tabs: IRegisteredRibbonTab[] = [];
	const tabIds = new Set<string>();

	for (const extension of extensions) {
		const contribution = extension.value as IRibbonContribution;
		if (!contribution || !Array.isArray(contribution.tabs)) {
			extension.collector.error(localize('ribbon.invalidRoot', "The Ribbon contribution must contain a tabs array."));
			continue;
		}

		for (const tab of contribution.tabs as readonly IRibbonTabContribution[]) {
			if (!tab?.id || !tab.title || !Array.isArray(tab.groups)) {
				extension.collector.error(localize('ribbon.invalidTab', "Each Ribbon tab must define id, title, and groups."));
				continue;
			}
			if (tabIds.has(tab.id)) {
				extension.collector.error(localize('ribbon.duplicateTab', "Ribbon tab id '{0}' is already registered.", tab.id));
				continue;
			}
			if (isReservedRibbonTabId(tab.id)) {
				extension.collector.error(localize('ribbon.reservedTab', "Ribbon tab id '{0}' is reserved by the Workbench.", tab.id));
				continue;
			}

			const groupIds = new Set<string>();
			const groups = tab.groups.filter((group: IRibbonGroupContribution) => {
				if (!group?.id || !group.title || !Array.isArray(group.items)) {
					extension.collector.error(localize('ribbon.invalidGroup', "Each Ribbon group must define id, title, and items."));
					return false;
				}
				if (groupIds.has(group.id)) {
					extension.collector.error(localize('ribbon.duplicateGroup', "Ribbon group id '{0}' is duplicated in tab '{1}'.", group.id, tab.id));
					return false;
				}
				groupIds.add(group.id);
				return true;
			}).map((group: IRibbonGroupContribution) => ({ ...group, items: sortItems(group.items) }))
				.sort((a: IRibbonGroupContribution, b: IRibbonGroupContribution) => orderOf(a) - orderOf(b) || a.id.localeCompare(b.id));

			tabIds.add(tab.id);
			tabs.push({
				...tab,
				groups,
				extensionId: extension.description.identifier.value,
				extensionLocation: extension.description.extensionLocation,
			});
		}
	}

	tabs.sort((a, b) => orderOf(a) - orderOf(b) || a.extensionId.localeCompare(b.extensionId) || a.id.localeCompare(b.id));
	ribbonRegistry.setTabs(tabs);
});
