/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/ribbonpart.css';
import { $, addDisposableListener, append, clearNode, EventType, getWindow, isAncestor, trackFocus } from '../../../../base/browser/dom.js';
import { asCSSUrl } from '../../../../base/browser/cssValue.js';
import { IAction, SubmenuAction } from '../../../../base/common/actions.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { mnemonicButtonLabel } from '../../../../base/common/labels.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { language } from '../../../../base/common/platform.js';
import * as resources from '../../../../base/common/resources.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { MenuId, IMenuService, MenuItemAction, MenuRegistry, SubmenuItemAction } from '../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { ContextKeyExpr, ContextKeyExpression, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService, IContextViewService, IOpenContextView } from '../../../../platform/contextview/browser/contextView.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { isDark } from '../../../../platform/theme/common/theme.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { Part } from '../../part.js';
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { IRegisteredRibbonTab, IRibbonCustomContentContribution, IRibbonGroupContribution, IRibbonItemContribution, IRibbonMenuContribution, IRibbonResponsiveLayoutContribution, IRibbonResponsiveMenuContribution, RibbonBuiltinTabId, RibbonItemSize, RibbonItemStyle, ribbonRegistry } from './ribbonExtensionPoint.js';
import { IRibbonPanelDescriptor, IRibbonPanelHandle, IRibbonPanelItem, IRibbonService } from './ribbonService.js';

const EXPANDED_HEIGHT = 130;
const COLLAPSED_HEIGHT = 32;
const STORAGE_COLLAPSED = 'workbench.ribbon.collapsed';
const STORAGE_ACTIVE_TAB = 'workbench.ribbon.activeTab';

interface IBuiltinRibbonTab {
	readonly id: string;
	readonly title: string;
	readonly order: number;
	readonly menuId: MenuId;
}

type RibbonTab = IRegisteredRibbonTab | IBuiltinRibbonTab;

// 注：上游 build/lib/nls-analysis.ts 的 parseLocalizeKeyOrValue 会对源码里每个
// localize(...) 的第一参数做 eval，因此第一参数必须是字面量。所以内置标题的
// 中英切换用 isZhHansLocale ? "中文" : localize('key', "Default") 内联三元，
// 而不是封装成函数（函数内的 localize(key, ...) 会让 NLS 静态分析抛 ReferenceError）。
const isZhHansLocale = language.toLowerCase().startsWith('zh');

const BUILTIN_TABS: readonly IBuiltinRibbonTab[] = [
	{ id: RibbonBuiltinTabId.File, title: isZhHansLocale ? "文件" : localize('ribbon.file', "File"), order: 1000, menuId: MenuId.MenubarFileMenu },
	{ id: RibbonBuiltinTabId.View, title: isZhHansLocale ? "视图" : localize('ribbon.view', "View"), order: 2000, menuId: MenuId.MenubarViewMenu },
	{ id: RibbonBuiltinTabId.Help, title: isZhHansLocale ? "帮助" : localize('ribbon.help', "Help"), order: 3000, menuId: MenuId.MenubarHelpMenu },
];

function isBuiltinTab(tab: RibbonTab): tab is IBuiltinRibbonTab {
	return 'menuId' in tab;
}

function orderOf(tab: RibbonTab): number {
	return tab.order ?? 0;
}

function builtinGroupTitle(tab: IBuiltinRibbonTab, groupId: string, actions: readonly IAction[]): string {
	switch (`${tab.id}/${groupId}`) {
		case `${RibbonBuiltinTabId.File}/1_new`: return isZhHansLocale ? "新建" : localize('ribbon.group.file.new', "New");
		case `${RibbonBuiltinTabId.File}/2_open`: return isZhHansLocale ? "打开" : localize('ribbon.group.file.open', "Open");
		case `${RibbonBuiltinTabId.File}/3_workspace`: return isZhHansLocale ? "工作区" : localize('ribbon.group.file.workspace', "Workspace");
		case `${RibbonBuiltinTabId.File}/4_save`: return isZhHansLocale ? "保存" : localize('ribbon.group.file.save', "Save");
		case `${RibbonBuiltinTabId.File}/45_share`: return isZhHansLocale ? "共享" : localize('ribbon.group.file.share', "Share");
		case `${RibbonBuiltinTabId.File}/5_autosave`: return isZhHansLocale ? "首选项" : localize('ribbon.group.file.preferences', "Preferences");
		case `${RibbonBuiltinTabId.File}/6_close`: return isZhHansLocale ? "关闭" : localize('ribbon.group.file.close', "Close");
		case `${RibbonBuiltinTabId.File}/z_ConfirmClose`: return isZhHansLocale ? "确认关闭" : localize('ribbon.group.file.confirmClose', "Close Confirmation");
		case `${RibbonBuiltinTabId.File}/z_Exit`: return isZhHansLocale ? "退出" : localize('ribbon.group.file.exit', "Exit");
		case `${RibbonBuiltinTabId.View}/1_open`: return isZhHansLocale ? "打开" : localize('ribbon.group.view.open', "Open");
		case `${RibbonBuiltinTabId.View}/2_appearance`: return isZhHansLocale ? "外观" : localize('ribbon.group.view.appearance', "Appearance");
		case `${RibbonBuiltinTabId.View}/3_sidebar`: return isZhHansLocale ? "主侧边栏" : localize('ribbon.group.view.sidebar', "Primary Side Bar");
		case `${RibbonBuiltinTabId.View}/4_auxbar`: return isZhHansLocale ? "辅助侧边栏" : localize('ribbon.group.view.auxiliaryBar', "Secondary Side Bar");
		case `${RibbonBuiltinTabId.View}/5_panel`: return isZhHansLocale ? "面板" : localize('ribbon.group.view.panel', "Panel");
		case `${RibbonBuiltinTabId.View}/5_copilot`: return isZhHansLocale ? "Copilot" : localize('ribbon.group.view.copilot', "Copilot");
		case `${RibbonBuiltinTabId.View}/6_editor`: return isZhHansLocale ? "编辑器" : localize('ribbon.group.view.editor', "Editor");
		case `${RibbonBuiltinTabId.Help}/1_welcome`: return isZhHansLocale ? "入门" : localize('ribbon.group.help.getStarted', "Get Started");
		case `${RibbonBuiltinTabId.Help}/2_reference`: return isZhHansLocale ? "文档" : localize('ribbon.group.help.reference', "Documentation");
		case `${RibbonBuiltinTabId.Help}/3_feedback`: return isZhHansLocale ? "反馈" : localize('ribbon.group.help.feedback', "Feedback");
		case `${RibbonBuiltinTabId.Help}/4_legal`: return isZhHansLocale ? "法律" : localize('ribbon.group.help.legal', "Legal");
		case `${RibbonBuiltinTabId.Help}/5_tools`: return isZhHansLocale ? "工具" : localize('ribbon.group.help.tools', "Tools");
		case `${RibbonBuiltinTabId.Help}/z_about`: return isZhHansLocale ? "关于" : localize('ribbon.group.help.about', "About");
	}

	return mnemonicButtonLabel(actions[0]?.label ?? tab.title, true);
}

function builtinActionFallbackIcon(tab: IBuiltinRibbonTab, action: IAction): ThemeIcon {
	if (action instanceof SubmenuAction) {
		return Codicon.listTree;
	}

	const id = action.id.toLowerCase();
	if (id.includes('new') && id.includes('file')) {
		return Codicon.newFile;
	}
	if (id.includes('new') && id.includes('window')) {
		return Codicon.emptyWindow;
	}
	if (id.includes('openrecent')) {
		return Codicon.history;
	}
	if (id.includes('open') && (id.includes('file') || id.includes('folder') || id.includes('workspace'))) {
		return Codicon.folderOpened;
	}
	if (id.includes('saveall')) {
		return Codicon.saveAll;
	}
	if (id.includes('saveas')) {
		return Codicon.saveAs;
	}
	if (id.includes('autosave')) {
		return Codicon.sync;
	}
	if (id.includes('save')) {
		return Codicon.save;
	}
	if (id.includes('quit') || id.includes('exit') || id.includes('signout')) {
		return Codicon.signOut;
	}
	if (id.includes('close')) {
		return Codicon.close;
	}
	if (id.includes('settings') || id.includes('preferences')) {
		return Codicon.settingsGear;
	}
	if (id.includes('theme') || id.includes('color')) {
		return Codicon.symbolColor;
	}
	if (id.includes('fullscreen') || id.includes('zenmode')) {
		return Codicon.screenFull;
	}
	if (id.includes('zoomin')) {
		return Codicon.zoomIn;
	}
	if (id.includes('zoomout')) {
		return Codicon.zoomOut;
	}
	if (id.includes('auxiliarybar') || id.includes('secondarysidebar')) {
		return Codicon.layoutSidebarRight;
	}
	if (id.includes('sidebar')) {
		return Codicon.layoutSidebarLeft;
	}
	if (id.includes('panel')) {
		return Codicon.layoutPanel;
	}
	if (id.includes('layout') || id.includes('appearance')) {
		return Codicon.layout;
	}
	if (id.includes('terminal')) {
		return Codicon.terminal;
	}
	if (id.includes('output')) {
		return Codicon.output;
	}
	if (id.includes('debug')) {
		return Codicon.debug;
	}
	if (id.includes('extension')) {
		return Codicon.extensions;
	}
	if (id.includes('sourcecontrol')) {
		return Codicon.sourceControl;
	}
	if (id.includes('search') || id.includes('find')) {
		return Codicon.search;
	}
	if (id.includes('documentation') || id.includes('reference') || id.includes('releasenotes')) {
		return Codicon.book;
	}
	if (id.includes('feedback') || id.includes('issue')) {
		return Codicon.feedback;
	}
	if (id.includes('license') || id.includes('privacy')) {
		return Codicon.law;
	}
	if (id.includes('about')) {
		return Codicon.info;
	}
	if (id.includes('share')) {
		return Codicon.share;
	}
	if (id.includes('account') || id.includes('profile')) {
		return Codicon.account;
	}
	if (id.includes('remote')) {
		return Codicon.remote;
	}

	switch (tab.id) {
		case RibbonBuiltinTabId.File: return Codicon.file;
		case RibbonBuiltinTabId.View: return Codicon.eye;
		default: return Codicon.question;
	}
}

export class RibbonPart extends Part implements IRibbonService {
	declare readonly _serviceBrand: undefined;

	readonly minimumWidth = 0;
	readonly maximumWidth = Number.POSITIVE_INFINITY;

	get minimumHeight(): number { return this.collapsed ? COLLAPSED_HEIGHT : EXPANDED_HEIGHT; }
	get maximumHeight(): number { return this.minimumHeight; }

	private readonly tabDisposables = this._register(new DisposableStore());
	private readonly contentDisposables = this._register(new DisposableStore());
	private readonly contributionContextKeys = new Set<string>();
	private root!: HTMLElement;
	private tabList!: HTMLElement;
	private tabButtons: HTMLButtonElement[] = [];
	private content!: HTMLElement;
	private collapseButton!: HTMLButtonElement;
	private activeTabId: string;
	private hasPersistedActiveTab: boolean;
	private collapsed: boolean;
	private overlay: IOpenContextView | undefined;
	/*
	 * 当前已打开的下拉状态。所有下拉（折叠分组下拉 showFoldedGroupDropdown、
	 * 扩展菜单 showContributionMenu、Word 风格面板 showPanelDropdown）都走
	 * IContextViewService 同一单例，用 anchor 引用做 toggle 判定。
	 * selectTab/render/renderActiveContent/refreshActiveContent/showOverlay
	 * 重建 DOM 前会调 closeOpenMenu（→ hideContextView）并清空此状态，避免
	 * "旧的收了、新的没弹"；折叠分组下拉的 onHide 还负责把借出的 .ribbon-items
	 * 节点还回原分组。
	 */
	private openMenuAnchor: HTMLElement | undefined;
	/*
	 * 当前打开的 ContextView 下拉种类标记。当前只有 'contextView'：
	 * 折叠分组下拉 / 扩展菜单 / Word 风格面板下拉都走 IContextViewService
	 * 单例，由 hideContextView() 一并收起。内置 SubmenuAction 子菜单走的是
	 * IContextMenuService（renderActionGroup 中），由它自己的
	 * onDidHideContextMenu 生命周期管理，不纳入统一 toggle 跟踪——用户点击
	 * 其它下拉或 selectTab 触发 closeOpenMenu 时，SubmenuAction 子菜单会跟
	 * 随 ContextView 单例的隐藏被 IContextMenuService 内部联动收起。
	 */
	private openMenuKind: 'contextView' | undefined;

	constructor(
		@IThemeService themeService: IThemeService,
		@IStorageService private readonly storageService: IStorageService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IMenuService private readonly menuService: IMenuService,
		@ICommandService private readonly commandService: ICommandService,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@IContextViewService private readonly contextViewService: IContextViewService,
		@INotificationService private readonly notificationService: INotificationService,
	) {
		super(Parts.RIBBON_PART, { hasTitle: false }, themeService, storageService, layoutService);
		this.collapsed = storageService.getBoolean(STORAGE_COLLAPSED, StorageScope.PROFILE, false);
		this.activeTabId = storageService.get(STORAGE_ACTIVE_TAB, StorageScope.PROFILE, '') ?? '';
		this.hasPersistedActiveTab = this.activeTabId.length > 0;

		this.refreshContributionContextKeys();
		this._register(ribbonRegistry.onDidChange(() => {
			this.refreshContributionContextKeys();
			this.render();
		}));
		this._register(this.contextKeyService.onDidChangeContext(event => {
			if (event.affectsSome(this.contributionContextKeys)) {
				this.render();
			}
		}));
		this._register(themeService.onDidColorThemeChange(() => this.refreshActiveContent()));
	}

	override dispose(): void {
		this.closeOpenMenu();
		this.overlay?.close();
		super.dispose();
	}

	protected override createContentArea(parent: HTMLElement): HTMLElement {
		this.element = parent;
		this.root = append(parent, $('.ribbon-root'));
		this.tabList = append(this.root, $('.ribbon-tabs'));
		this.tabList.setAttribute('role', 'tablist');
		this.tabList.setAttribute('aria-label', localize('ribbon.ariaLabel', "Ribbon"));
		this.content = append(this.root, $('.ribbon-content'));
		this.content.setAttribute('role', 'tabpanel');

		this.collapseButton = append(this.tabList, $('button.ribbon-collapse'));
		this.collapseButton.type = 'button';
		this._register(addDisposableListener(this.collapseButton, EventType.CLICK, () => this.setCollapsed(!this.collapsed)));
		this._register(addDisposableListener(this.tabList, EventType.KEY_DOWN, event => this.onTabKeyDown(event)));
		this.render();
		return this.root;
	}

	private visibleTabs(): RibbonTab[] {
		const contributed = ribbonRegistry.tabs.filter(tab => this.matches(tab.when));
		return [...BUILTIN_TABS, ...contributed].sort((a, b) => orderOf(a) - orderOf(b) || a.id.localeCompare(b.id));
	}

	private refreshContributionContextKeys(): void {
		this.contributionContextKeys.clear();
		for (const tab of ribbonRegistry.tabs) {
			this.addContextKeys(ContextKeyExpr.deserialize(tab.when));
			for (const group of tab.groups) {
				this.addContextKeys(ContextKeyExpr.deserialize(group.when));
				this.visitContributionItems(group.items, item => {
					this.addContextKeys(ContextKeyExpr.deserialize(item.when));
					this.addContextKeys(item.command ? MenuRegistry.getCommand(item.command)?.precondition : undefined);
				});
			}
		}
	}

	private visitContributionItems(items: readonly IRibbonItemContribution[], visitor: (item: IRibbonItemContribution) => void): void {
		for (const item of items) {
			visitor(item);
			if (item.menu?.items) {
				this.visitContributionItems(item.menu.items, visitor);
			}
		}
	}

	private addContextKeys(expression: ContextKeyExpression | undefined): void {
		for (const key of expression?.keys() ?? []) {
			this.contributionContextKeys.add(key);
		}
	}

	private matches(expression: string | undefined): boolean {
		return !expression || this.contextKeyService.contextMatchesRules(ContextKeyExpr.deserialize(expression));
	}

	private ensureActiveTab(tabs: readonly RibbonTab[]): RibbonTab | undefined {
		let active = tabs.find(tab => tab.id === this.activeTabId);
		const defaultTab = tabs.find(tab => !isBuiltinTab(tab) && tab.default);
		if (!active || (!this.hasPersistedActiveTab && defaultTab)) {
			active = defaultTab ?? tabs[0];
			this.activeTabId = active?.id ?? '';
		}
		return active;
	}

	private render(): void {
		if (!this.root) {
			return;
		}

		const focusedTabId = this.getFocusedTabId();
		this.closeOpenMenu();
		this.tabDisposables.clear();
		this.contentDisposables.clear();
		this.overlay?.close();
		this.overlay = undefined;
		for (const button of this.tabButtons) {
			button.remove();
		}
		this.tabButtons = [];

		const tabs = this.visibleTabs();
		const active = this.ensureActiveTab(tabs);
		for (const tab of tabs) {
			const button = this.tabList.ownerDocument.createElement('button');
			button.type = 'button';
			button.className = 'ribbon-tab';
			button.textContent = tab.title;
			button.dataset.tabId = tab.id;
			button.setAttribute('role', 'tab');
			button.setAttribute('aria-selected', String(tab === active));
			button.tabIndex = tab === active ? 0 : -1;
			this.tabList.insertBefore(button, this.collapseButton);
			this.tabButtons.push(button);
			this.tabDisposables.add(addDisposableListener(button, EventType.CLICK, () => this.selectTab(tab)));
			this.tabDisposables.add(addDisposableListener(button, EventType.DBLCLICK, () => this.setCollapsed(!this.collapsed)));
		}

		this.collapseButton.className = `ribbon-collapse codicon codicon-chevron-${this.collapsed ? 'down' : 'up'}`;
		this.collapseButton.setAttribute('aria-label', this.collapsed ? localize('ribbon.expand', "Expand Ribbon") : localize('ribbon.collapse', "Collapse Ribbon"));
		this.root.classList.toggle('collapsed', this.collapsed);
		this.content.hidden = this.collapsed;
		this.renderActiveContent(active);
		this.findTabButton(focusedTabId)?.focus();
	}

	private selectTab(tab: RibbonTab): void {
		this.activeTabId = tab.id;
		this.hasPersistedActiveTab = true;
		this.storageService.store(STORAGE_ACTIVE_TAB, tab.id, StorageScope.PROFILE, StorageTarget.USER);
		for (const button of this.tabButtons) {
			const selected = button.dataset.tabId === tab.id;
			button.setAttribute('aria-selected', String(selected));
			button.tabIndex = selected ? 0 : -1;
		}
		if (this.collapsed) {
			this.showOverlay(tab);
		} else {
			this.renderActiveContent(tab);
		}
	}

	private renderActiveContent(tab: RibbonTab | undefined): void {
		this.closeOpenMenu();
		this.contentDisposables.clear();
		if (tab && !this.collapsed) {
			this.renderTabContent(tab, this.content, false);
		} else {
			clearNode(this.content);
		}
	}

	private refreshActiveContent(): void {
		if (!this.root) {
			return;
		}
		const active = this.ensureActiveTab(this.visibleTabs());
		if (this.collapsed) {
			this.closeOpenMenu();
			if (active && this.overlay) {
				this.showOverlay(active);
			}
		} else {
			this.renderActiveContent(active);
		}
	}

	private getFocusedTabId(): string | undefined {
		const activeElement = getWindow(this.tabList).document.activeElement;
		return this.tabButtons.find(button => button === activeElement)?.dataset.tabId;
	}

	private findTabButton(id: string | undefined): HTMLButtonElement | undefined {
		return this.tabButtons.find(button => button.dataset.tabId === id);
	}

	private setCollapsed(collapsed: boolean): void {
		if (this.collapsed === collapsed) {
			return;
		}
		this.collapsed = collapsed;
		this.storageService.store(STORAGE_COLLAPSED, collapsed, StorageScope.PROFILE, StorageTarget.USER);
		this.render();
		this._onDidChange.fire(undefined);
	}

	private showOverlay(tab: RibbonTab): void {
		this.overlay?.close();
		this.closeOpenMenu();
		let firstFocusableButton: HTMLButtonElement | undefined;
		const open = this.contextViewService.showContextView({
			getAnchor: () => this.root,
			render: container => {
				container.classList.add('ribbon-overlay');
				container.style.width = `${this.dimension?.width ?? this.root.clientWidth}px`;
				const store = new DisposableStore();
				store.add(addDisposableListener(getWindow(this.root).document, EventType.MOUSE_DOWN, event => {
					const eventTarget = event.target as Node | null;
					if (!isAncestor(eventTarget, container) && !isAncestor(eventTarget, this.root)) {
						this.contextViewService.hideContextView();
					}
				}, true));
				firstFocusableButton = this.renderTabContent(tab, container, true, store);
				return store;
			},
			focus: () => firstFocusableButton?.focus(),
			onHide: () => { this.overlay = undefined; },
		});
		this.overlay = open;
	}

	private renderTabContent(tab: RibbonTab, container: HTMLElement, closeAfterRun: boolean, store: DisposableStore = this.contentDisposables): HTMLButtonElement | undefined {
		clearNode(container);
		container.setAttribute('aria-label', tab.title);
		const viewport = append(container, $('.ribbon-scroll-viewport'));
		const groups = append(viewport, $('.ribbon-groups'));
		const collapsibleGroups: HTMLElement[] = [];

		if (isBuiltinTab(tab)) {
			const menu = store.add(this.menuService.createMenu(tab.menuId, this.contextKeyService, { emitEventsForSubmenuChanges: true }));
			store.add(menu.onDidChange(() => {
				if (closeAfterRun) {
					if (this.collapsed && this.activeTabId === tab.id) {
						this.showOverlay(tab);
					}
				} else if (!this.collapsed && this.activeTabId === tab.id) {
					this.renderActiveContent(tab);
				}
			}));
			let firstFocusableButton: HTMLButtonElement | undefined;
			for (const [groupId, actions] of menu.getActions()) {
				const candidate = this.renderActionGroup(groups, tab, groupId, actions, closeAfterRun, store, collapsibleGroups);
				firstFocusableButton ??= candidate;
			}
			this.installResponsiveOverflow(container, viewport, groups, collapsibleGroups, store);
			return firstFocusableButton;
		}

		let firstFocusableButton: HTMLButtonElement | undefined;
		for (const group of tab.groups.filter(group => this.matches(group.when))) {
			const candidate = this.renderContributionGroup(groups, tab, group, closeAfterRun, store, collapsibleGroups);
			firstFocusableButton ??= candidate;
		}
		this.installResponsiveOverflow(container, viewport, groups, collapsibleGroups, store);
		return firstFocusableButton;
	}

	private renderActionGroup(parent: HTMLElement, tab: IBuiltinRibbonTab, groupId: string, actions: readonly IAction[], closeAfterRun: boolean, store: DisposableStore, collapsibleGroups: HTMLElement[]): HTMLButtonElement | undefined {
		const title = builtinGroupTitle(tab, groupId, actions);
		const group = append(parent, $('.ribbon-group'));
		group.setAttribute('role', 'group');
		group.setAttribute('aria-label', title);
		group.dataset.groupId = groupId;
		collapsibleGroups.push(group);
		const items = append(group, $('.ribbon-items.compact'));
		this.renderGroupDropdown(group, tab, title, actions, store);
		let firstFocusableButton: HTMLButtonElement | undefined;
		for (const action of actions) {
			const label = mnemonicButtonLabel(action.label, true);
			const size: RibbonItemSize = actions.length === 1 ? 'full' : actions.length === 2 ? 'half' : 'third';
			const compactLayouts: IRibbonResponsiveLayoutContribution[] = size === 'full'
				? [{ size: 'half' }, { size: 'third' }]
				: size === 'half' ? [{ size: 'third' }] : [];
			if (this.supportsIconOnlyLayout(action.id)) {
				compactLayouts.push({ size: 'third', style: 'icon' });
			}
			const { button, icon } = this.createButton(items, label, action.enabled, size, 'iconAndLabel', compactLayouts);
			this.renderBuiltinActionIcon(icon, tab, action);
			if (!button.disabled) {
				firstFocusableButton ??= button;
			}
			store.add(addDisposableListener(button, EventType.CLICK, () => {
				if (action instanceof SubmenuAction) {
					this.contextMenuService.showContextMenu({ getAnchor: () => button, getActions: () => [...action.actions] });
					return;
				}
				void Promise.resolve(action.run()).catch(error => this.notificationService.error(error));
				if (closeAfterRun) {
					this.contextViewService.hideContextView();
				}
			}));
		}
		append(group, $('div.ribbon-group-title')).textContent = title;
		return firstFocusableButton;
	}

	private supportsIconOnlyLayout(commandId: string): boolean {
		return /(?:^|\.)(?:save|saveAll|print|undo|redo|find|search)$/i.test(commandId)
			|| /(?:save|print|undo|redo|find|search)/i.test(commandId);
	}

	private renderBuiltinActionIcon(container: HTMLElement, tab: IBuiltinRibbonTab, action: IAction): void {
		if (action instanceof MenuItemAction || action instanceof SubmenuItemAction) {
			const actionIcon = action.item.icon;
			if (ThemeIcon.isThemeIcon(actionIcon)) {
				container.classList.add(...ThemeIcon.asClassNameArray(actionIcon));
				return;
			}

			let iconUri: URI | undefined;
			if (URI.isUri(actionIcon)) {
				iconUri = actionIcon;
			} else if (actionIcon) {
				iconUri = isDark(this.themeService.getColorTheme().type) ? actionIcon.dark : actionIcon.light;
			}
			if (iconUri) {
				container.style.backgroundImage = asCSSUrl(iconUri);
				container.classList.add('ribbon-file-icon');
				return;
			}
		}

		container.classList.add(...ThemeIcon.asClassNameArray(builtinActionFallbackIcon(tab, action)));
	}

	private renderContributionGroup(parent: HTMLElement, tab: IRegisteredRibbonTab, contribution: IRibbonGroupContribution, closeAfterRun: boolean, store: DisposableStore, collapsibleGroups: HTMLElement[]): HTMLButtonElement | undefined {
		const group = append(parent, $('.ribbon-group'));
		group.setAttribute('role', 'group');
		group.setAttribute('aria-label', contribution.title);
		collapsibleGroups.push(group);
		const items = append(group, $('.ribbon-items'));
		this.renderContributionGroupDropdown(group, tab, contribution, store);
		const responsiveMenus = new Map<string, { definition: IRibbonResponsiveMenuContribution; items: IRibbonItemContribution[] }>();
		let firstFocusableButton: HTMLButtonElement | undefined;
		for (const item of contribution.items.filter(item => this.matches(item.when))) {
			const button = this.renderContributionItem(items, tab, item, closeAfterRun, store);
			if (item.responsiveMenu) {
				(items.lastElementChild as HTMLElement).dataset.responsiveMenuSource = item.responsiveMenu.id;
				const menu = responsiveMenus.get(item.responsiveMenu.id) ?? { definition: item.responsiveMenu, items: [] };
				menu.items.push(item);
				responsiveMenus.set(item.responsiveMenu.id, menu);
			}
			if (!button.disabled) {
				firstFocusableButton ??= button;
			}
		}
		for (const [id, menu] of responsiveMenus) {
			this.renderContributionItem(items, tab, {
				type: 'dropdown',
				title: menu.definition.title,
				icon: menu.definition.icon,
				menu: { items: menu.items },
			}, closeAfterRun, store);
			const element = items.lastElementChild as HTMLElement;
			element.classList.add('ribbon-responsive-menu');
			element.dataset.responsiveMenuId = id;
			element.hidden = true;
		}
		append(group, $('div.ribbon-group-title')).textContent = contribution.title;
		return firstFocusableButton;
	}

	private renderContributionGroupDropdown(group: HTMLElement, tab: IRegisteredRibbonTab, contribution: IRibbonGroupContribution, store: DisposableStore): void {
		const button = append(group, $<HTMLButtonElement>('button.ribbon-group-dropdown'));
		button.type = 'button';
		button.setAttribute('aria-label', localize('ribbon.openGroup', "Open {0} menu", contribution.title));
		button.dataset.menuId = `group:${contribution.id}`;
		const representativeItem = contribution.items.find(item => this.matches(item.when)) ?? contribution.items[0];
		this.renderContributionIcon(append(button, $('.ribbon-group-dropdown-icon')), tab, representativeItem);
		append(button, $('span.ribbon-group-dropdown-label')).textContent = contribution.title;
		append(button, $('.ribbon-group-dropdown-chevron.codicon.codicon-chevron-down'));
		store.add(addDisposableListener(button, EventType.CLICK, () => {
			/*
			 * 折叠分组下拉直接复用该分组在 ribbon 主区域里已经渲染好的
			 * .ribbon-items 节点（folded 时仅 display:none，DOM 完整保留），
			 * 把它借到弹层里展示，关闭时还回原位。这样按钮形态、事件、命
			 * 令执行、when/enablement、responsive 缩放状态都完全一致，弹出
			 * 的就是"该分组未折叠时的原样内容"。
			 */
			this.showFoldedGroupDropdown(button, group, contribution.title);
		}));
	}

	private renderGroupDropdown(group: HTMLElement, tab: IBuiltinRibbonTab, title: string, actions: readonly IAction[], store: DisposableStore): void {
		const button = append(group, $<HTMLButtonElement>('button.ribbon-group-dropdown'));
		button.type = 'button';
		button.setAttribute('aria-label', localize('ribbon.openGroup', "Open {0} menu", title));
		this.renderBuiltinActionIcon(append(button, $('.ribbon-group-dropdown-icon')), tab, actions[0]);
		append(button, $('span.ribbon-group-dropdown-label')).textContent = title;
		append(button, $('.ribbon-group-dropdown-chevron.codicon.codicon-chevron-down'));
		store.add(addDisposableListener(button, EventType.CLICK, () => {
			/*
			 * 内置 tab 折叠下拉与扩展 tab 统一：复用 .ribbon-items 原样 DOM，
			 * 不再走 IContextMenuService 的原生右键菜单。toggle/切换语义由
			 * showFoldedGroupDropdown 内部基于 openMenuAnchor 处理。
			 */
			this.showFoldedGroupDropdown(button, group, title);
		}));
	}

	private installResponsiveOverflow(container: HTMLElement, viewport: HTMLElement, groups: HTMLElement, collapsibleGroups: readonly HTMLElement[], store: DisposableStore): void {
		const left = append(container, $<HTMLButtonElement>('button.ribbon-scroll-button.left.codicon.codicon-chevron-left'));
		const right = append(container, $<HTMLButtonElement>('button.ribbon-scroll-button.right.codicon.codicon-chevron-right'));
		left.type = right.type = 'button';
		left.setAttribute('aria-label', localize('ribbon.scrollLeft', "Scroll Ribbon left"));
		right.setAttribute('aria-label', localize('ribbon.scrollRight', "Scroll Ribbon right"));
		left.hidden = right.hidden = true;

		const updateScrollButtons = () => {
			const maximum = Math.max(0, groups.scrollWidth - viewport.clientWidth);
			left.hidden = maximum === 0 || viewport.scrollLeft <= 1;
			right.hidden = maximum === 0 || viewport.scrollLeft >= maximum - 1;
		};
		const responsiveButtons = Array.from(groups.querySelectorAll<HTMLButtonElement>('.ribbon-item[data-responsive-layouts]'));
		const responsiveMenus = Array.from(groups.querySelectorAll<HTMLElement>('.ribbon-responsive-menu'));
		const responsiveMenuSources = Array.from(groups.querySelectorAll<HTMLElement>('[data-responsive-menu-source]'));
		const fit = () => {
			for (const group of collapsibleGroups) {
				group.classList.remove('folded');
			}
			for (const button of responsiveButtons) {
				this.applyButtonLayout(button, button.dataset.ribbonSize as RibbonItemSize, button.dataset.ribbonStyle as RibbonItemStyle);
				button.dataset.responsiveIndex = '-1';
			}
			for (const source of responsiveMenuSources) {
				source.hidden = false;
			}
			for (const menu of responsiveMenus) {
				menu.hidden = true;
			}
			viewport.scrollLeft = 0;

			let changed = true;
			while (groups.scrollWidth > viewport.clientWidth && changed) {
				changed = false;
				for (const button of responsiveButtons) {
					const layouts = JSON.parse(button.dataset.responsiveLayouts ?? '[]') as IRibbonResponsiveLayoutContribution[];
					const next = Number(button.dataset.responsiveIndex ?? '-1') + 1;
					const layout = layouts[next];
					if (!layout) {
						continue;
					}
					this.applyButtonLayout(button, layout.size, layout.style);
					button.dataset.responsiveIndex = String(next);
					changed = true;
					if (groups.scrollWidth <= viewport.clientWidth) {
						break;
					}
				}
			}

			for (const menu of responsiveMenus) {
				if (groups.scrollWidth <= viewport.clientWidth) {
					break;
				}
				for (const source of responsiveMenuSources) {
					if (source.dataset.responsiveMenuSource === menu.dataset.responsiveMenuId) {
						source.hidden = true;
					}
				}
				menu.hidden = false;
			}

			for (let index = collapsibleGroups.length - 1; groups.scrollWidth > viewport.clientWidth && index >= 0; index--) {
				collapsibleGroups[index].classList.add('folded');
			}
			updateScrollButtons();
		};
		const scroll = (direction: -1 | 1) => {
			viewport.scrollLeft += direction * Math.max(80, Math.floor(viewport.clientWidth * 0.8));
			updateScrollButtons();
		};

		store.add(addDisposableListener(left, EventType.CLICK, () => scroll(-1)));
		store.add(addDisposableListener(right, EventType.CLICK, () => scroll(1)));
		store.add(addDisposableListener(viewport, EventType.SCROLL, updateScrollButtons));
		store.add(addDisposableListener(getWindow(container), EventType.RESIZE, fit));
		const ResizeObserverCtor = getWindow(container).ResizeObserver;
		if (ResizeObserverCtor) {
			const observer = new ResizeObserverCtor(fit);
			observer.observe(container);
			store.add({ dispose: () => observer.disconnect() });
		}
		fit();
	}

	private renderContributionItem(parent: HTMLElement, tab: IRegisteredRibbonTab, item: IRibbonItemContribution, closeAfterRun: boolean, store: DisposableStore, openNestedMenu?: (menu: IRibbonMenuContribution) => void): HTMLButtonElement {
		const type = item.type ?? 'button';
		const enabled = this.isContributionCommandEnabled(item.command);
		const openMenu = (anchor: HTMLElement) => {
			if (!item.menu) {
				return;
			}
			if (openNestedMenu) {
				openNestedMenu(item.menu);
			} else {
				this.showContributionMenu(anchor, tab, item.menu);
			}
		};

		if (type === 'button') {
			const { button, icon } = this.createButton(parent, item.title, enabled, item.size, item.style, item.responsive);
			this.renderContributionIcon(icon, tab, item);
			store.add(addDisposableListener(button, EventType.CLICK, () => this.runContributionCommand(item, closeAfterRun)));
			return button;
		}

		if (type === 'splitButton') {
			const split = append(parent, $('.ribbon-dropdown-item.ribbon-item-full'));
			split.setAttribute('role', 'group');
			split.setAttribute('aria-label', item.title);
			const primary = append(split, $<HTMLButtonElement>('button.ribbon-dropdown-primary'));
			primary.type = 'button';
			primary.disabled = !enabled;
			primary.setAttribute('aria-label', localize('ribbon.runCommand', "Run {0}", item.title));
			this.renderContributionIcon(append(primary, $('.ribbon-item-icon')), tab, item);
			const trigger = this.createDropdownTrigger(split, item.title, store);
			trigger.dataset.menuId = `item:${item.title}`;
			store.add(addDisposableListener(primary, EventType.CLICK, () => this.runContributionCommand(item, closeAfterRun)));
			store.add(addDisposableListener(trigger, EventType.CLICK, () => openMenu(trigger)));
			return enabled ? primary : trigger;
		}

		const button = append(parent, $<HTMLButtonElement>('button.ribbon-dropdown-item.ribbon-item-full.ribbon-dropdown-single'));
		button.type = 'button';
		button.setAttribute('aria-label', localize('ribbon.openItemMenu', "Open {0} menu", item.title));
		button.setAttribute('aria-haspopup', 'dialog');
		button.dataset.menuId = `item:${item.title}`;
		this.renderContributionIcon(append(button, $('.ribbon-item-icon')), tab, item);
		const footer = append(button, $('.ribbon-dropdown-footer'));
		append(footer, $('span.ribbon-item-label')).textContent = item.title;
		append(footer, $('.codicon.codicon-chevron-down'));
		this.watchRibbonLabelLines(footer, store);
		store.add(addDisposableListener(button, EventType.CLICK, () => openMenu(button)));
		return button;
	}

	private createDropdownTrigger(parent: HTMLElement, title: string, store: DisposableStore): HTMLButtonElement {
		const trigger = append(parent, $<HTMLButtonElement>('button.ribbon-dropdown-trigger'));
		trigger.type = 'button';
		trigger.setAttribute('aria-label', localize('ribbon.openItemMenu', "Open {0} menu", title));
		trigger.setAttribute('aria-haspopup', 'dialog');
		append(trigger, $('span.ribbon-item-label')).textContent = title;
		append(trigger, $('.codicon.codicon-chevron-down'));
		this.watchRibbonLabelLines(trigger, store);
		return trigger;
	}

	/*
	 * Toggles `ribbon-label-single` / `ribbon-label-double` on a dropdown trigger
	 * or footer based on whether its label wraps to a second line at the current
	 * layout. Recomputes on resize via ResizeObserver so the chevron keeps its
	 * horizontal alignment as the group width changes.
	 */
	private watchRibbonLabelLines(container: HTMLElement, store: DisposableStore): void {
		const label = container.querySelector<HTMLElement>('.ribbon-item-label');
		if (!label) {
			return;
		}
		const apply = () => {
			const isDoubleLine = label.offsetHeight > 15;
			container.classList.toggle('ribbon-label-single', !isDoubleLine);
			container.classList.toggle('ribbon-label-double', isDoubleLine);
		};
		apply();
		store.add(addDisposableListener(getWindow(container), EventType.RESIZE, apply));
		const ResizeObserverCtor = getWindow(container).ResizeObserver;
		if (ResizeObserverCtor) {
			const observer = new ResizeObserverCtor(apply);
			observer.observe(label);
			store.add({ dispose: () => observer.disconnect() });
		}
	}

	private isContributionCommandEnabled(commandId: string | undefined): boolean {
		if (!commandId) {
			return false;
		}
		const command = MenuRegistry.getCommand(commandId);
		return !command?.precondition || this.contextKeyService.contextMatchesRules(command.precondition);
	}

	private runContributionCommand(item: IRibbonItemContribution, closeAfterRun: boolean): void {
		if (!item.command) {
			return;
		}
		void this.commandService.executeCommand(item.command, ...(item.arguments ?? [])).catch(error => this.notificationService.error(error));
		if (closeAfterRun) {
			this.contextViewService.hideContextView();
		}
	}

	private renderContributionIcon(icon: HTMLElement, tab: IRegisteredRibbonTab, item: IRibbonItemContribution): void {
		const iconValue = typeof item.icon === 'string' ? item.icon : isDark(this.themeService.getColorTheme().type) ? item.icon.dark : item.icon.light;
		const themeIcon = ThemeIcon.fromString(iconValue);
		if (themeIcon) {
			icon.classList.add(...ThemeIcon.asClassNameArray(themeIcon));
		} else {
			icon.style.backgroundImage = asCSSUrl(resources.joinPath(tab.extensionLocation, iconValue));
			icon.classList.add('ribbon-file-icon');
		}
	}

	private showContributionMenu(anchor: HTMLElement, tab: IRegisteredRibbonTab, menu: IRibbonMenuContribution | undefined): void {
		if (!menu) {
			return;
		}
		/*
		 * 切换语义：如果点击的 anchor 就是当前已打开的扩展菜单的 anchor，先收起再
		 * 返回（toggle）；否则先把旧 view 关掉再 show，确保切换时新菜单一定会弹
		 * 出来，避免上游 ContextView 在 anchor 被销毁时静默吞掉新的 show 调用。
		 */
		if (this.openMenuKind === 'contextView' && this.openMenuAnchor === anchor) {
			this.closeOpenMenu();
			return;
		}
		this.closeOpenMenu();
		this.openMenuAnchor = anchor;
		this.openMenuKind = 'contextView';
		if (menu.layout === 'panel') {
			/*
			 * 面板布局：复用 IRibbonService.showPanelDropdown 公共入口，把声明
			 * 式 items / custom 转成结构化描述符；渲染时通过 renderItem 回调
			 * 复用 renderContributionItem（继承图标解析、命令执行、when 过滤）。
			 * panelStore 跟随面板生命周期，面板关闭时一并释放。renderItem 回调
			 * 的 item 形参在描述符层面泛化为 IRibbonPanelItem，但声明式场景下
			 * 实际传入的恒为 IRibbonItemContribution，故用 as 断言还原类型。
			 */
			const panelStore = new DisposableStore();
			const descriptor: IRibbonPanelDescriptor = {
				title: menu.title,
				columns: menu.columns,
				sections: menu.items?.length ? [{ items: menu.items.filter(item => this.matches(item.when)) }] : [],
				custom: menu.custom,
				renderItem: (parent, item) => this.renderContributionItem(parent, tab, item as IRibbonItemContribution, true, panelStore),
			};
			this.showPanelDropdown(anchor, descriptor, panelStore);
			return;
		}
		let firstFocusableElement: HTMLElement | undefined;
		const menuStack: IRibbonMenuContribution[] = [menu];
		this.contextViewService.showContextView({
			getAnchor: () => anchor,
			render: container => {
				container.classList.add('ribbon-item-menu');
				const menuStore = new DisposableStore();
				const contentStore = menuStore.add(new DisposableStore());
				const renderCurrentMenu = (focus: boolean) => {
					contentStore.clear();
					clearNode(container);
					firstFocusableElement = undefined;

					if (menuStack.length > 1) {
						const backButton = append(container, $<HTMLButtonElement>('button.ribbon-menu-back'));
						backButton.type = 'button';
						backButton.setAttribute('aria-label', localize('ribbon.menuBack', "Back to previous Ribbon menu"));
						append(backButton, $('.codicon.codicon-arrow-left'));
						append(backButton, $('span')).textContent = localize('ribbon.menuBackLabel', "Back");
						contentStore.add(addDisposableListener(backButton, EventType.CLICK, () => {
							menuStack.pop();
							renderCurrentMenu(true);
						}));
						firstFocusableElement = backButton;
					}

					const currentMenu = menuStack[menuStack.length - 1];
					if (currentMenu.items?.length) {
						const items = append(container, $('.ribbon-menu-items'));
						for (const item of currentMenu.items.filter(candidate => this.matches(candidate.when))) {
							const button = this.renderContributionItem(items, tab, item, true, contentStore, nestedMenu => {
								menuStack.push(nestedMenu);
								renderCurrentMenu(true);
							});
							if (!button.disabled) {
								firstFocusableElement ??= button;
							}
						}
					}
					if (currentMenu.custom) {
						firstFocusableElement ??= this.renderCustomMenuContent(container, currentMenu.custom);
					}
					if (focus) {
						firstFocusableElement?.focus();
					}
				};
				renderCurrentMenu(false);
				return menuStore;
			},
			focus: () => firstFocusableElement?.focus(),
			onHide: () => {
				if (this.openMenuAnchor === anchor) {
					this.openMenuAnchor = undefined;
					this.openMenuKind = undefined;
				}
			},
		});
	}

	/*
	 * 主动收起当前打开的下拉菜单（折叠分组下拉 / 扩展面板下拉 / 内置 tab 折叠
	 * 下拉）。三类都最终走 ContextView 单例，hideContextView() 会把它们一并收
	 * 起。状态字段一并清空，方便下次 show 时的 toggle 判定从干净状态出发。
	 *
	 * 注意：这里只覆盖 ContextView 单例下拉。内置 SubmenuAction 子菜单
	 * （renderActionGroup 中走 IContextMenuService.showContextMenu）有自己的
	 * 生命周期，由 IContextMenuService 在 ContextView 隐藏时联动收起，因此不
	 * 纳入 openMenuKind 跟踪——历史上曾有 'contextMenu' 分支，但在改用
	 * IContextViewService 后变成死代码，已删除以避免注释与实现不一致。
	 */
	private closeOpenMenu(): void {
		if (this.openMenuKind === 'contextView') {
			this.contextViewService.hideContextView();
		}
		this.openMenuAnchor = undefined;
		this.openMenuKind = undefined;
	}

	/*
	 * 折叠分组下拉：把分组在 ribbon 主区域里已经渲染好的 .ribbon-items 节点
	 * "借"到 ContextView 弹层里展示，关闭时原样还回。
	 *
	 * 设计动机：折叠（.ribbon-group.folded）只是给 .ribbon-items 加
	 * display:none，DOM 与所有按钮事件、命令绑定、when/enablement、responsive
	 * 缩放状态（dataset.responsiveIndex / hidden）都完整保留。直接复用原节点
	 * 比"按 contribution.items 重新渲染一份"更一致——用户看到的就是该分组未
	 * 折叠时的原样内容（横向 6 行网格、full/half/third 三种尺寸、splitButton
	 * 双层结构），无需任何额外声明。
	 *
	 * DOM 借还：在原 .ribbon-items 位置插入一个 <template> 占位（不可见、不参
	 * 与布局），弹层关闭时通过 insertBefore 把 .ribbon-items 还回占位之前。
	 * 即使 ribbon 在弹层打开期间被展开（setCollapsed(false) → render() 重建
	 * content），onHide 也会先被触发（render 开头调 closeOpenMenu）把节点还回
	 * 原分组、随后该分组 DOM 被 clearNode 销毁——这是正确行为，重建会生成新
	 * 的 .ribbon-items。
	 *
	 * 外壳复用 .ribbon-panel-dropdown 的 --vscode-ribbon-dropdown-* 色板（PR
	 * 已有的 Word 风格浮层外观），叠加 .ribbon-folded-dropdown 标记内部按原
	 * ribbon 网格规则排版。容器显式设 --ribbon-item-full-height:74px，因为弹
	 * 层不在 .ribbon-group 子树里、不会继承该变量，不设会导致网格高度塌缩。
	 */
	private showFoldedGroupDropdown(anchor: HTMLButtonElement, group: HTMLElement, title: string): void {
		/*
		 * toggle：点击的就是当前已打开下拉的 anchor → 收起返回。沿用
		 * showContributionMenu 的判定模式（openMenuKind + openMenuAnchor）。
		 */
		if (this.openMenuKind === 'contextView' && this.openMenuAnchor === anchor) {
			this.closeOpenMenu();
			return;
		}
		const items = group.querySelector<HTMLElement>(':scope > .ribbon-items');
		if (!items) {
			return;
		}
		this.closeOpenMenu();
		this.openMenuAnchor = anchor;
		this.openMenuKind = 'contextView';
		/*
		 * 占位节点：用 <template> 而非 <div>，避免被 .ribbon-group 的子选择器
		 * （如 :scope > .ribbon-items）误命中，也不参与 flex/grid 布局。记录
		 * 在 items 节点上，onHide 时反向取回。
		 */
		const placeholder = group.ownerDocument.createElement('template');
		placeholder.className = 'ribbon-items-placeholder';
		group.insertBefore(placeholder, items);
		let firstFocusableElement: HTMLElement | undefined;
		this.contextViewService.showContextView({
			getAnchor: () => anchor,
			render: container => {
				container.classList.add('ribbon-panel-dropdown', 'ribbon-folded-dropdown');
				container.style.setProperty('--ribbon-item-full-height', '74px');
				container.dataset.foldedGroup = title;
				clearNode(container);
				container.appendChild(items);
				firstFocusableElement = items.querySelector<HTMLElement>('button:not([disabled])') ?? undefined;
				/*
				 * 失焦自动收起：与 vscode 自家 breadcrumbsControl 一致，用 trackFocus
				 * 监听浮层焦点进出，焦点移出浮层（点击浮层外任意元素、Tab 切到别处、
				 * 切换窗口、DevTools 抢焦点等）时调 closeOpenMenu()。上游 ContextView
				 * 默认的"外部点击关闭"只在 BUBBLE_DOWN 的 click 事件 + isAncestor 判定
				 * 下生效，但 contextView 的容器是 layoutService.activeContainer（整个
				 * 工作台），几乎所有点击都被判定为"在容器内"，默认 hide 路径触发不了，
				 * 故必须显式挂 focusTracker 兜底。
				 *
				 * ContextView 隐藏时释放焦点跟踪器和失焦事件订阅。
				 * 借出的 .ribbon-items 节点由 onHide 归还。
				 */
				const store = new DisposableStore();
				const focusTracker = store.add(trackFocus(container));
				store.add(focusTracker.onDidBlur(() => this.closeOpenMenu()));
				return store;
			},
			focus: () => firstFocusableElement?.focus(),
			onHide: () => {
				/*
				 * 还节点：只有 placeholder 仍在 group 里时才还（如果 group 已
				 * 被 clearNode 销毁、placeholder.parentNode 为 null，节点就让
				 * ContextView 容器随销毁一并清理）。
				 */
				if (placeholder.parentNode) {
					placeholder.parentNode.insertBefore(items, placeholder);
					placeholder.remove();
				}
				if (this.openMenuAnchor === anchor) {
					this.openMenuAnchor = undefined;
					this.openMenuKind = undefined;
				}
			},
		});
	}

	/*
	 * Word 风格面板下拉的统一实现。声明式 contributes.ribbon（layout:'panel'）
	 * 和运行时 IRibbonService.showPanelDropdown 都走这里。
	 *
	 * 结构：
	 *   .ribbon-panel-dropdown            ← 外壳（边框/阴影/色板）
	 *   ├── .ribbon-panel-header?          ← 可选标题栏（含关闭按钮）
	 *   ├── .ribbon-panel-body            ← 主体（sections + custom）
	 *   │   ├── .ribbon-panel-section?     ← 每个 section
	 *   │   │   ├── .ribbon-panel-section-title?
	 *   │   │   └── .ribbon-panel-grid     ← 网格容器（columns 控制列数）
	 *   │   │       └── .ribbon-panel-cell ← 单格（大图标 + label）
	 *   │   └── iframe.ribbon-custom-content?
	 *   └── .ribbon-panel-footer?          ← 预留（当前未渲染）
	 *
	 * 与竖排菜单的区别：使用 --vscode-ribbon-dropdown-* 专用色板，不依赖
	 * --vscode-menu-*，避免观感被误认为"菜单栏"。
	 */
	showPanelDropdown(anchor: HTMLElement, descriptor: IRibbonPanelDescriptor, externalStore?: DisposableStore): IRibbonPanelHandle {
		this.closeOpenMenu();
		this.openMenuAnchor = anchor;
		this.openMenuKind = 'contextView';
		const panelStore = externalStore ?? new DisposableStore();
		const columns = Math.min(8, Math.max(1, descriptor.columns ?? 3));
		let firstFocusableElement: HTMLElement | undefined;
		this.contextViewService.showContextView({
			getAnchor: () => anchor,
			render: container => {
				container.classList.add('ribbon-panel-dropdown');
				container.style.setProperty('--ribbon-panel-columns', String(columns));
				clearNode(container);

				if (descriptor.title) {
					const header = append(container, $('.ribbon-panel-header'));
					append(header, $('span.ribbon-panel-title')).textContent = descriptor.title;
					const closeButton = append(header, $<HTMLButtonElement>('button.ribbon-panel-close.codicon.codicon-close'));
					closeButton.type = 'button';
					closeButton.setAttribute('aria-label', localize('ribbon.panelClose', "Close Ribbon panel"));
					panelStore.add(addDisposableListener(closeButton, EventType.CLICK, () => this.closeOpenMenu()));
					firstFocusableElement = closeButton;
				}

				const body = append(container, $('.ribbon-panel-body'));
				const sections = descriptor.sections ?? [];
				for (const section of sections) {
					const sectionEl = append(body, $('.ribbon-panel-section'));
					if (section.title) {
						append(sectionEl, $('.ribbon-panel-section-title')).textContent = section.title;
					}
					if (section.items.length === 0) {
						continue;
					}
					const grid = append(sectionEl, $('.ribbon-panel-grid'));
					for (const item of section.items) {
						let cell: HTMLElement;
						if (descriptor.renderItem) {
							cell = descriptor.renderItem(grid, item);
						} else {
							cell = this.renderDefaultPanelCell(grid, item, panelStore);
						}
						cell.classList.add('ribbon-panel-cell');
						if (!cell.hasAttribute('tabindex')) {
							cell.setAttribute('tabindex', '0');
						}
						firstFocusableElement ??= cell as HTMLElement;
					}
				}

				if (descriptor.custom) {
					firstFocusableElement ??= this.renderCustomMenuContent(body, descriptor.custom);
				}
				return panelStore;
			},
			focus: () => firstFocusableElement?.focus(),
			onHide: () => {
				if (this.openMenuAnchor === anchor) {
					this.openMenuAnchor = undefined;
					this.openMenuKind = undefined;
				}
			},
		});
		// ContextView 单例：handle.close 通过 closeOpenMenu 复用 hideContextView。
		return {
			close: () => {
				if (this.openMenuAnchor === anchor) {
					this.closeOpenMenu();
				}
			},
		};
	}

	/*
	 * 默认面板格子渲染：用于扩展运行时调用 showPanelDropdown 但未提供
	 * renderItem 时。生成"大图标 + label"的 button，点击执行 command。声明
	 * 式 contributes.ribbon 走 showContributionMenu → renderItem 回调，不会
	 * 走到这里。
	 */
	private renderDefaultPanelCell(parent: HTMLElement, item: IRibbonPanelItem, panelStore: DisposableStore): HTMLButtonElement {
		const button = append(parent, $<HTMLButtonElement>('button.ribbon-panel-cell-button'));
		button.type = 'button';
		button.setAttribute('aria-label', item.title);
		const icon = append(button, $('.ribbon-panel-cell-icon'));
		if (item.icon) {
			const value = typeof item.icon === 'string' ? item.icon : item.icon.dark;
			const themeIcon = ThemeIcon.fromString(value);
			if (themeIcon) {
				icon.classList.add(...ThemeIcon.asClassNameArray(themeIcon));
			}
		}
		append(button, $('span.ribbon-panel-cell-label')).textContent = item.title;
		button.disabled = !item.command;
		if (item.command) {
			panelStore.add(addDisposableListener(button, EventType.CLICK, () => {
				void this.commandService.executeCommand(item.command!, ...(item.arguments ?? []))
					.catch(error => this.notificationService.error(error));
				this.closeOpenMenu();
			}));
		}
		return button;
	}

	private renderCustomMenuContent(parent: HTMLElement, content: IRibbonCustomContentContribution): HTMLIFrameElement {
		const frame = append(parent, $<HTMLIFrameElement>('iframe.ribbon-custom-content'));
		frame.title = localize('ribbon.customContent', "Custom Ribbon menu content");
		frame.setAttribute('sandbox', '');
		frame.style.width = `${content.width ?? 360}px`;
		frame.style.height = `${content.height ?? 280}px`;
		frame.srcdoc = this.customFrameSource(content);
		return frame;
	}

	private customFrameSource(content: IRibbonCustomContentContribution): string {
		const css = (content.css ?? '').replace(/<\/style/gi, '<\\/style');
		return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'none'; font-src data:"><style>html,body{box-sizing:border-box;margin:0;min-height:100%;font:13px sans-serif}${css}</style></head><body>${content.html}</body></html>`;
	}

	private createButton(parent: HTMLElement, label: string, enabled: boolean, size: RibbonItemSize = 'full', style: RibbonItemStyle = 'iconAndLabel', responsive: readonly IRibbonResponsiveLayoutContribution[] = []): { button: HTMLButtonElement; icon: HTMLElement } {
		const button = append(parent, $<HTMLButtonElement>('button.ribbon-item'));
		button.dataset.ribbonSize = size;
		button.dataset.ribbonStyle = style;
		if (responsive.length > 0) {
			button.dataset.responsiveLayouts = JSON.stringify(responsive);
			button.dataset.responsiveIndex = '-1';
		}
		button.type = 'button';
		button.disabled = !enabled;
		button.setAttribute('aria-label', label);
		this.applyButtonLayout(button, size, style);
		const icon = append(button, $('.ribbon-item-icon'));
		append(button, $('span.ribbon-item-label')).textContent = label;
		return { button, icon };
	}

	private applyButtonLayout(button: HTMLButtonElement, size: RibbonItemSize, style: RibbonItemStyle = 'iconAndLabel'): void {
		const layout = size === 'full' ? 'vertical' : style === 'icon' ? 'icon-only' : 'horizontal';
		for (const candidate of ['full', 'half', 'third']) {
			button.classList.remove(`ribbon-item-${candidate}`);
		}
		for (const candidate of ['vertical', 'horizontal', 'icon-only']) {
			button.classList.remove(`ribbon-item-${candidate}`);
		}
		button.classList.add(`ribbon-item-${size}`, `ribbon-item-${layout}`);
		button.title = layout === 'icon-only' ? button.getAttribute('aria-label') ?? '' : '';
	}

	private onTabKeyDown(event: KeyboardEvent): void {
		const tabs = this.tabButtons;
		const current = tabs.indexOf(getWindow(this.tabList).document.activeElement as HTMLButtonElement);
		if (current < 0) {
			return;
		}
		let target = current;
		if (event.key === 'ArrowRight') {
			target = (current + 1) % tabs.length;
		} else if (event.key === 'ArrowLeft') {
			target = (current - 1 + tabs.length) % tabs.length;
		} else if (event.key === 'Home') {
			target = 0;
		} else if (event.key === 'End') {
			target = tabs.length - 1;
		} else {
			return;
		}
		event.preventDefault();
		tabs[target].focus();
		tabs[target].click();
	}

	focus(): void {
		this.findTabButton(this.activeTabId)?.focus();
	}

	toJSON(): object {
		return { type: Parts.RIBBON_PART };
	}
}

registerSingleton(IRibbonService, RibbonPart, InstantiationType.Eager);
