/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/ribbonpart.css';
import { $, addDisposableListener, append, clearNode, EventType, getWindow, isAncestor } from '../../../../base/browser/dom.js';
import { asCSSUrl } from '../../../../base/browser/cssValue.js';
import { IAction, SubmenuAction } from '../../../../base/common/actions.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { mnemonicButtonLabel } from '../../../../base/common/labels.js';
import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../base/common/network.js';
import { language } from '../../../../base/common/platform.js';
import * as resources from '../../../../base/common/resources.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { MenuId, IMenuService, MenuItemAction, MenuRegistry, SubmenuItemAction } from '../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { ContextKeyExpr, ContextKeyExpression, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService, IContextViewService } from '../../../../platform/contextview/browser/contextView.js';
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
type OpenRibbonSubmenu = (menu: IRibbonMenuContribution, anchor: HTMLButtonElement, last: boolean, flyout?: boolean, hover?: boolean) => void;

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
	private displayModeButton!: HTMLButtonElement;
	private readonly overlayDisposables = this._register(new DisposableStore());
	private activeTabId: string;
	private hasPersistedActiveTab: boolean;
	private collapsed: boolean;
	private overlay: HTMLElement | undefined;
	private openMenuAnchor: HTMLElement | undefined;
	private openMenuElement: HTMLElement | undefined;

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
		this.closeOverlay();
		super.dispose();
	}

	protected override createContentArea(parent: HTMLElement): HTMLElement {
		this.element = parent;
		this.root = append(parent, $('.ribbon-root'));
		const tabs = append(this.root, $('.ribbon-tabs'));
		this.tabList = append(tabs, $('.ribbon-tabs-list'));
		this.tabList.setAttribute('role', 'tablist');
		this.tabList.setAttribute('aria-label', localize('ribbon.ariaLabel', "Ribbon"));
		this.content = append(this.root, $('.ribbon-content'));
		this.content.setAttribute('role', 'tabpanel');
		this.content.id = 'workbench-ribbon-panel';

		this.displayModeButton = this.renderDisplayModeButton(tabs, this._store, false);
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
				this.addContextKeys(group.dialogLauncher ? MenuRegistry.getCommand(group.dialogLauncher.command)?.precondition : undefined);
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
			if (item.menu) {
				this.visitContributionItems(item.menu.items ?? [], visitor);
				this.visitContributionItems(item.menu.footer ?? [], visitor);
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
		this.closeOverlay();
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
			button.id = 'workbench-ribbon-tab-' + this.tabButtons.length;
			button.setAttribute('aria-controls', this.content.id);
			button.setAttribute('role', 'tab');
			button.setAttribute('aria-selected', String(tab === active));
			button.tabIndex = tab === active ? 0 : -1;
			this.tabList.appendChild(button);
			this.tabButtons.push(button);
			this.tabDisposables.add(addDisposableListener(button, EventType.CLICK, () => this.selectTab(tab)));
			this.tabDisposables.add(addDisposableListener(button, EventType.DBLCLICK, () => this.setCollapsed(!this.collapsed)));
		}

		this.displayModeButton.hidden = !this.collapsed;
		this.root.classList.toggle('collapsed', this.collapsed);
		this.element?.classList.toggle('ribbon-collapsed', this.collapsed);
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

	private showOverlay(tab: RibbonTab, focusContent = false): void {
		this.closeOverlay();
		this.closeOpenMenu();
		const window = getWindow(this.root);
		const container = this.overlay = append(this.layoutService.getContainer(window), $('.ribbon-overlay'));
		container.setAttribute('role', 'tabpanel');
		container.id = 'workbench-ribbon-overlay';
		this.displayModeButton.hidden = true;
		const button = this.findTabButton(tab.id);
		button?.setAttribute('aria-controls', container.id);
		const store = this.overlayDisposables;
		store.add({ dispose: () => {
			container.remove();
			button?.setAttribute('aria-controls', this.content.id);
		} });
		store.add(addDisposableListener(window.document, EventType.MOUSE_DOWN, event => {
			const target = event.target as Node;
			if (!isAncestor(target, container) && !isAncestor(target, this.root)
				&& (!this.openMenuElement || !isAncestor(target, this.openMenuElement))) {
				this.closeOverlay();
			}
		}, true));
		store.add(addDisposableListener(window.document, EventType.KEY_DOWN, event => {
			if (event.key === 'Escape' && !event.defaultPrevented && !this.openMenuAnchor) {
				event.preventDefault();
				this.closeOverlay(true);
			}
		}));
		this.positionOverlay();
		this.renderTabContent(tab, container, true, store);
		if (focusContent) {
			container.focus();
		}
	}

	private closeOverlay(restoreFocus = false): void {
		if (!this.overlay) {
			return;
		}
		this.closeOpenMenu();
		this.overlay = undefined;
		this.overlayDisposables.clear();
		if (this.displayModeButton) {
			this.displayModeButton.hidden = !this.collapsed;
		}
		if (restoreFocus) {
			this.focus();
		}
	}

	private positionOverlay(): void {
		if (this.overlay) {
			const { left, bottom, width } = this.root.getBoundingClientRect();
			this.overlay.style.left = left + 'px';
			this.overlay.style.top = bottom + 'px';
			this.overlay.style.width = width + 'px';
		}
	}

	override layout(width: number, height: number, top: number, left: number): void {
		super.layout(width, height, top, left);
		this.positionOverlay();
	}

	private renderDisplayModeButton(parent: HTMLElement, store: DisposableStore, inPanel: boolean): HTMLButtonElement {
		const button = append(parent, $<HTMLButtonElement>('button.ribbon-collapse.codicon.codicon-chevron-down', { type: 'button' }));
		button.classList.add(inPanel ? 'is-panel' : 'is-collapsed-proxy');
		button.title = isZhHansLocale ? '功能区显示方式' : localize('ribbon.displayMode', "Ribbon Display Options");
		button.setAttribute('aria-label', button.title);
		button.setAttribute('aria-haspopup', 'menu');
		button.setAttribute('aria-expanded', 'false');
		store.add(addDisposableListener(button, EventType.CLICK, () => this.showDisplayModeMenu(button)));
		store.add(addDisposableListener(button, EventType.KEY_DOWN, event => {
			if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
				event.preventDefault();
				this.showDisplayModeMenu(button, event.key === 'ArrowUp');
			}
		}));
		return button;
	}

	private showDisplayModeMenu(anchor: HTMLElement, last = false): void {
		if (!this.beginMenu(anchor)) {
			return;
		}
		let selected: HTMLElement | undefined;
		this.showRibbonMenu(anchor, container => {
			container.classList.add('ribbon-display-mode-menu');
			container.setAttribute('role', 'menu');
			container.setAttribute('aria-label', anchor.getAttribute('aria-label') ?? '');
			const store = new DisposableStore();
			for (const collapsed of [false, true]) {
				const button = append(container, $<HTMLButtonElement>('button.ribbon-display-mode-item', { type: 'button', role: 'menuitemradio', tabindex: '-1' }));
				button.setAttribute('aria-checked', String(this.collapsed === collapsed));
				append(button, $('span.codicon.codicon-check', { 'aria-hidden': 'true' }));
				append(button, $('span')).textContent = collapsed
					? (isZhHansLocale ? '仅显示选项卡' : localize('ribbon.tabsOnly', "Show Tabs Only"))
					: (isZhHansLocale ? '始终显示功能区' : localize('ribbon.fullRibbon', "Always Show Ribbon"));
				if (collapsed === this.collapsed) {
					selected = button;
				}
				store.add(addDisposableListener(button, EventType.CLICK, () => {
					this.closeOpenMenu();
					if (collapsed === this.collapsed && this.overlay) {
						this.closeOverlay(true);
					} else if (collapsed === this.collapsed) {
						anchor.focus();
					} else {
						this.setCollapsed(collapsed);
						const next = collapsed ? this.displayModeButton : this.content.querySelector<HTMLElement>('.ribbon-collapse');
						next?.focus();
					}
				}));
			}
			return store;
		}, container => (last ? this.menuButtons(container).at(-1) : selected)?.focus());
	}

	private renderTabContent(tab: RibbonTab, container: HTMLElement, closeAfterRun: boolean, store: DisposableStore = this.contentDisposables): void {
		clearNode(container);
		const tabButton = this.findTabButton(tab.id);
		if (tabButton) {
			container.setAttribute('aria-labelledby', tabButton.id);
		}
		container.tabIndex = 0;
		store.add(addDisposableListener(container, EventType.KEY_DOWN, event => {
			if (event.key === 'ArrowUp' && event.target === container) {
				event.preventDefault();
				this.focus();
			}
		}));
		const viewport = append(container, $('.ribbon-scroll-viewport'));
		const groups = append(viewport, $('.ribbon-groups'));
		const collapsibleGroups: HTMLElement[] = [];
		this.renderDisplayModeButton(container, store, true);

		if (isBuiltinTab(tab)) {
			const menu = store.add(this.menuService.createMenu(tab.menuId, this.contextKeyService, { emitEventsForSubmenuChanges: true }));
			store.add(menu.onDidChange(() => {
				if (closeAfterRun) {
					if (this.overlay && this.activeTabId === tab.id) {
						this.showOverlay(tab);
					}
				} else if (!this.collapsed && this.activeTabId === tab.id) {
					this.renderActiveContent(tab);
				}
			}));
			for (const [groupId, actions] of menu.getActions()) {
				this.renderActionGroup(groups, tab, groupId, actions, closeAfterRun, store, collapsibleGroups);
			}
			this.installResponsiveOverflow(container, viewport, groups, collapsibleGroups, store);
			return;
		}

		for (const group of tab.groups.filter(group => this.matches(group.when))) {
			this.renderContributionGroup(groups, tab, group, closeAfterRun, store, collapsibleGroups);
		}
		this.installResponsiveOverflow(container, viewport, groups, collapsibleGroups, store);
	}

	private renderActionGroup(parent: HTMLElement, tab: IBuiltinRibbonTab, groupId: string, actions: readonly IAction[], closeAfterRun: boolean, store: DisposableStore, collapsibleGroups: HTMLElement[]): void {
		const title = builtinGroupTitle(tab, groupId, actions);
		const group = append(parent, $('.ribbon-group'));
		group.setAttribute('role', 'group');
		group.setAttribute('aria-label', title);
		group.dataset.groupId = groupId;
		collapsibleGroups.push(group);
		const items = append(group, $('.ribbon-items.compact'));
		this.renderGroupDropdown(group, tab, title, actions, store);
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
			if (typeof action.checked === 'boolean') {
				button.setAttribute('aria-pressed', String(action.checked));
			}
			store.add(addDisposableListener(button, EventType.CLICK, () => {
				if (action instanceof SubmenuAction) {
					const anchor = this.openMenuElement?.contains(button) ? this.openMenuAnchor ?? button : button;
					this.closeOpenMenu();
					this.contextMenuService.showContextMenu({
						getAnchor: () => anchor,
						getActions: () => [...action.actions],
						onHide: didCancel => {
							if (!didCancel && closeAfterRun) {
								this.closeOverlay(true);
							}
						},
					});
					return;
				}
				void Promise.resolve(action.run()).catch(error => this.notificationService.error(error));
				if (closeAfterRun) {
					this.closeOverlay(true);
				} else if (this.openMenuElement?.contains(button)) {
					this.closeOpenMenu(true);
				}
			}));
		}
		append(group, $('div.ribbon-group-title')).textContent = title;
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
				container.style.setProperty('--ribbon-icon-url', asCSSUrl(iconUri));
				container.classList.add('ribbon-file-icon');
				return;
			}
		}

		container.classList.add(...ThemeIcon.asClassNameArray(builtinActionFallbackIcon(tab, action)));
	}

	private renderContributionGroup(parent: HTMLElement, tab: IRegisteredRibbonTab, contribution: IRibbonGroupContribution, closeAfterRun: boolean, store: DisposableStore, collapsibleGroups: HTMLElement[]): void {
		const group = append(parent, $('.ribbon-group'));
		group.setAttribute('role', 'group');
		group.setAttribute('aria-label', contribution.title);
		collapsibleGroups.push(group);
		const visibleItems = contribution.items.filter(item => this.matches(item.when));
		const gallery = contribution.layout === 'gallery';
		if (gallery) {
			group.classList.add('ribbon-group-gallery');
		}
		const launcher = contribution.dialogLauncher;
		const renderLauncher = (parent: HTMLElement, store: DisposableStore) => {
			if (!launcher) {
				return;
			}
			const title = launcher.title ?? localize('ribbon.dialogLauncher', "Open {0} dialog", contribution.title);
			const button = append(parent, $<HTMLButtonElement>('button.ribbon-group-dialog', { type: 'button', title, 'aria-label': title }));
			button.classList.toggle('is-rotated', !launcher.icon);
			this.renderContributionIcon(append(button, $('.ribbon-item-icon')), tab, launcher.icon ?? '$(link-external)');
			button.disabled = !this.isContributionCommandEnabled(launcher.command);
			store.add(addDisposableListener(button, EventType.CLICK, () => this.runContributionCommand(launcher, closeAfterRun || !!this.openMenuElement?.contains(button))));
		};
		this.renderContributionGroupDropdown(group, tab, contribution, visibleItems, renderLauncher, store);
		if (gallery) {
			this.renderGalleryStrip(group, tab, visibleItems, closeAfterRun, store);
			append(group, $('.ribbon-group-title')).textContent = contribution.title;
			renderLauncher(group, store);
			return;
		}
		const items = append(group, $('.ribbon-items'));
		const responsiveMenus = new Map<string, { definition: IRibbonResponsiveMenuContribution; items: IRibbonItemContribution[] }>();
		for (const item of visibleItems) {
			if (item.heading || item.separator) {
				continue;
			}
			this.renderContributionItem(items, tab, item, closeAfterRun, store);
			if (item.responsiveMenu) {
				(items.lastElementChild as HTMLElement).dataset.responsiveMenuSource = item.responsiveMenu.id;
				const menu = responsiveMenus.get(item.responsiveMenu.id) ?? { definition: item.responsiveMenu, items: [] };
				menu.items.push(item);
				responsiveMenus.set(item.responsiveMenu.id, menu);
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
		renderLauncher(group, store);
	}

	private renderContributionGroupDropdown(group: HTMLElement, tab: IRegisteredRibbonTab, contribution: IRibbonGroupContribution, visibleItems: readonly IRibbonItemContribution[], renderLauncher: (parent: HTMLElement, store: DisposableStore) => void, store: DisposableStore): void {
		const button = append(group, $<HTMLButtonElement>('button.ribbon-group-dropdown'));
		button.type = 'button';
		button.setAttribute('aria-label', localize('ribbon.openGroup', "Open {0} menu", contribution.title));
		button.dataset.menuId = `group:${contribution.id}`;
		const candidates = visibleItems.filter(item => !item.heading && !item.separator);
		const representativeItem = candidates.find(item => !item.disabled && !item.placeholder && (!item.command || this.isContributionCommandEnabled(item.command))) ?? candidates[0];
		this.renderContributionIcon(append(button, $('.ribbon-group-dropdown-icon')), tab, representativeItem?.icon);
		append(button, $('span.ribbon-group-dropdown-label')).textContent = contribution.title;
		append(button, $('.ribbon-group-dropdown-chevron.codicon.codicon-chevron-down'));
		this.bindMenuTrigger(button, contribution.title, store, last => {
			if (contribution.layout === 'gallery') {
				if (this.beginMenu(button)) {
					this.showRibbonMenu(button, container => {
						container.classList.add('ribbon-folded-dropdown');
						container.setAttribute('role', 'dialog');
						container.setAttribute('aria-label', contribution.title);
						const popupStore = new DisposableStore();
						this.renderPopupItems(container, tab, visibleItems, 'gallery', popupStore);
						renderLauncher(container, popupStore);
						return popupStore;
					}, container => this.focusMenu(container, last));
				}
			} else {
				this.showFoldedGroupDropdown(button, group, contribution.title, last, renderLauncher);
			}
		}, true);
	}

	private renderGroupDropdown(group: HTMLElement, tab: IBuiltinRibbonTab, title: string, actions: readonly IAction[], store: DisposableStore): void {
		const button = append(group, $<HTMLButtonElement>('button.ribbon-group-dropdown'));
		button.type = 'button';
		button.setAttribute('aria-label', localize('ribbon.openGroup', "Open {0} menu", title));
		this.renderBuiltinActionIcon(append(button, $('.ribbon-group-dropdown-icon')), tab, actions.find(action => action.enabled) ?? actions[0]);
		append(button, $('span.ribbon-group-dropdown-label')).textContent = title;
		append(button, $('.ribbon-group-dropdown-chevron.codicon.codicon-chevron-down'));
		this.bindMenuTrigger(button, title, store, last => this.showFoldedGroupDropdown(button, group, title, last), true);
	}

	private installResponsiveOverflow(container: HTMLElement, viewport: HTMLElement, groups: HTMLElement, collapsibleGroups: readonly HTMLElement[], store: DisposableStore): void {
		const left = append(container, $<HTMLButtonElement>('button.ribbon-scroll-button.left.codicon.codicon-chevron-left'));
		const right = append(container, $<HTMLButtonElement>('button.ribbon-scroll-button.right.codicon.codicon-chevron-right'));
		left.type = right.type = 'button';
		left.title = localize('ribbon.scrollLeft', "Scroll Ribbon left");
		left.setAttribute('aria-label', left.title);
		right.title = localize('ribbon.scrollRight', "Scroll Ribbon right");
		right.setAttribute('aria-label', right.title);
		left.hidden = right.hidden = true;

		const updateScrollButtons = () => {
			const maximum = Math.max(0, groups.scrollWidth - viewport.clientWidth);
			left.hidden = maximum === 0 || viewport.scrollLeft <= 1;
			right.hidden = maximum === 0 || viewport.scrollLeft >= maximum - 1;
		};
		const responsiveBatches: { buttons: HTMLElement[]; layouts: Required<IRibbonResponsiveLayoutContribution>[]; step: number }[] = [];
		const responsiveMenus = Array.from(groups.querySelectorAll<HTMLElement>('.ribbon-responsive-menu'));
		const responsiveMenuSources = Array.from(groups.querySelectorAll<HTMLElement>('[data-responsive-menu-source]'));
		for (const group of collapsibleGroups) {
			const batches = new Map<string, typeof responsiveBatches[number]>();
			for (const button of group.querySelectorAll<HTMLElement>('[data-responsive-layouts]')) {
				const steps = JSON.parse(button.dataset.responsiveLayouts!) as IRibbonResponsiveLayoutContribution[];
				const initial = { size: button.dataset.ribbonSize as RibbonItemSize, style: button.dataset.ribbonStyle as RibbonItemStyle };
				let previous = initial;
				const layouts = steps.map(layout => previous = {
					size: layout.size ?? previous.size,
					style: layout.style ?? previous.style,
				});
				const key = JSON.stringify([initial, ...layouts]);
				let batch = batches.get(key);
				if (!batch) {
					batch = { buttons: [], layouts, step: -1 };
					batches.set(key, batch);
				}
				batch.buttons.push(button);
			}
			responsiveBatches.push(...batches.values());
		}
		let previousWidth: number | undefined;
		const fit = () => {
			const width = viewport.clientWidth;
			if (previousWidth !== undefined && previousWidth !== width && this.openMenuAnchor && groups.contains(this.openMenuAnchor)) {
				this.closeOpenMenu();
			}
			previousWidth = width;
			for (const group of collapsibleGroups) {
				group.classList.remove('folded');
			}
			for (const batch of responsiveBatches) {
				batch.step = -1;
				for (const button of batch.buttons) {
					this.applyButtonLayout(button, button.dataset.ribbonSize as RibbonItemSize, button.dataset.ribbonStyle as RibbonItemStyle);
					button.dataset.responsiveIndex = '-1';
				}
			}
			for (const source of responsiveMenuSources) {
				source.hidden = false;
			}
			for (const menu of responsiveMenus) {
				menu.hidden = true;
			}
			viewport.scrollLeft = 0;

			let changed = true;
			while (groups.scrollWidth > width && changed) {
				changed = false;
				for (const batch of responsiveBatches) {
					const layout = batch.layouts[batch.step + 1];
					if (!layout) {
						continue;
					}
					batch.step++;
					for (const button of batch.buttons) {
						this.applyButtonLayout(button, layout.size, layout.style);
						button.dataset.responsiveIndex = String(batch.step);
					}
					changed = true;
					if (groups.scrollWidth <= width) {
						break;
					}
				}
			}

			for (const menu of responsiveMenus) {
				if (groups.scrollWidth <= width) {
					break;
				}
				for (const source of responsiveMenuSources) {
					if (source.parentElement === menu.parentElement && source.dataset.responsiveMenuSource === menu.dataset.responsiveMenuId) {
						source.hidden = true;
					}
				}
				menu.hidden = false;
			}

			for (let index = collapsibleGroups.length - 1; groups.scrollWidth > width && index >= 0; index--) {
				const group = collapsibleGroups[index];
				const items = Array.from(group.querySelectorAll<HTMLElement>(':scope > .ribbon-items > :not([hidden])'));
				if (items.length !== 1 || !items[0].matches('.ribbon-dropdown-item:not(.ribbon-responsive-menu), [aria-haspopup]:not(.ribbon-responsive-menu)')) {
					group.classList.add('folded');
				}
			}
			updateScrollButtons();
		};
		const scroll = (direction: -1 | 1) => {
			viewport.scrollLeft += direction * Math.max(120, Math.floor(viewport.clientWidth * 0.7));
			updateScrollButtons();
		};

		store.add(addDisposableListener(left, EventType.CLICK, () => scroll(-1)));
		store.add(addDisposableListener(right, EventType.CLICK, () => scroll(1)));
		store.add(addDisposableListener(viewport, EventType.SCROLL, updateScrollButtons));
		const refit = () => {
			if (previousWidth !== viewport.clientWidth) {
				fit();
			}
		};
		store.add(addDisposableListener(getWindow(container), EventType.RESIZE, fit));
		const ResizeObserverCtor = getWindow(container).ResizeObserver;
		if (ResizeObserverCtor) {
			const observer = new ResizeObserverCtor(refit);
			observer.observe(container);
			store.add({ dispose: () => observer.disconnect() });
		}
		fit();
	}

	private renderContributionItem(
		parent: HTMLElement,
		tab: IRegisteredRibbonTab,
		item: IRibbonItemContribution,
		closeAfterRun: boolean,
		store: DisposableStore,
		openNestedMenu?: OpenRibbonSubmenu,
		location: 'ribbon' | 'panel' | 'menu' = 'ribbon',
	): HTMLButtonElement {
		const type = item.type ?? 'button';
		const title = item.title ?? '';
		const available = !item.disabled && !item.placeholder;
		const enabled = available && this.isContributionCommandEnabled(item.command);
		const tooltip = item.tooltip ?? (item.placeholder ? localize('ribbon.placeholder', "Feature not implemented: {0}", title) : title);
		const size = location === 'ribbon' ? item.size ?? 'full' : 'full';
		const style = item.style ?? 'iconAndLabel';
		const openMenu = (anchor: HTMLButtonElement, last: boolean) => {
			if (item.menu) {
				if (openNestedMenu) {
					openNestedMenu(item.menu, anchor, last, item.submenuMode === 'flyout');
				} else {
					this.showContributionMenu(anchor, tab, item.menu, last);
				}
			}
		};
		const locationClass = location === 'panel' ? 'ribbon-panel-cell' : location === 'menu' ? 'ribbon-menu-item' : '';
		if (type === 'button') {
			const { button, icon } = this.createButton(parent, title, enabled, size, style, location === 'ribbon' ? item.responsive : undefined);
			if (locationClass) {
				button.classList.add(locationClass);
			}
			this.renderContributionIcon(icon, tab, item.icon);
			store.add(addDisposableListener(button, EventType.CLICK, () => this.runContributionCommand(item, closeAfterRun)));
			button.title = tooltip;
			button.classList.toggle('is-placeholder', !!item.placeholder);
			if (item.pressed !== undefined) {
				button.setAttribute('aria-pressed', String(item.pressed));
			}
			return button;
		}

		if (type === 'splitButton') {
			const split = append(parent, $('.ribbon-dropdown-item'));
			if (locationClass) {
				split.classList.add(locationClass);
			}
			this.setResponsiveLayout(split, size, style, location === 'ribbon' ? item.responsive : undefined);
			split.setAttribute('role', 'group');
			split.setAttribute('aria-label', title);
			const primary = append(split, $<HTMLButtonElement>('button.ribbon-dropdown-primary', { type: 'button' }));
			primary.disabled = !enabled;
			primary.title = tooltip;
			primary.setAttribute('aria-label', localize('ribbon.runCommand', "Run {0}", title));
			if (item.pressed !== undefined) {
				primary.setAttribute('aria-pressed', String(item.pressed));
			}
			this.renderContributionIcon(append(primary, $('.ribbon-item-icon')), tab, item.icon);
			append(primary, $('span.ribbon-item-label.ribbon-split-primary-label')).textContent = title;
			const trigger = append(split, $<HTMLButtonElement>('button.ribbon-dropdown-trigger', { type: 'button' }));
			this.renderDropdownLabel(trigger, title, location);
			this.bindMenuTrigger(trigger, title, store, last => openMenu(trigger, last), item.menu?.layout === 'panel' || item.menu?.layout === 'gallery', location === 'menu');
			trigger.dataset.menuId = 'item:' + title;
			trigger.disabled = !available;
			this.bindFlyoutHover(trigger, item, store, openNestedMenu);
			store.add(addDisposableListener(primary, EventType.CLICK, () => this.runContributionCommand(item, closeAfterRun)));
			return enabled ? primary : trigger;
		}

		const button = append(parent, $<HTMLButtonElement>('button.ribbon-item.ribbon-dropdown-item.ribbon-dropdown-single', { type: 'button' }));
		if (locationClass) {
			button.classList.add(locationClass);
		}
		this.setResponsiveLayout(button, size, style, location === 'ribbon' ? item.responsive : undefined);
		button.dataset.menuId = 'item:' + title;
		button.disabled = !available;
		this.renderContributionIcon(append(button, $('.ribbon-item-icon')), tab, item.icon);
		this.renderDropdownLabel(append(button, $('.ribbon-dropdown-footer')), title, location);
		this.bindMenuTrigger(button, title, store, last => openMenu(button, last), item.menu?.layout === 'panel' || item.menu?.layout === 'gallery', location === 'menu');
		button.title = tooltip;
		if (item.pressed !== undefined) {
			button.setAttribute('aria-pressed', String(item.pressed));
		}
		this.bindFlyoutHover(button, item, store, openNestedMenu);
		return button;
	}

	private renderDropdownLabel(parent: HTMLElement, title: string, location: 'ribbon' | 'panel' | 'menu'): void {
		append(parent, $('span.ribbon-item-label')).textContent = title;
		const chevron = location === 'menu' ? 'right' : 'down';
		append(parent, $('span.codicon.ribbon-chevron.codicon-chevron-' + chevron, { 'aria-hidden': 'true' }));
	}

	private bindMenuTrigger(button: HTMLButtonElement, title: string, store: DisposableStore, open: (last: boolean) => void, dialog: boolean, nested = false): void {
		button.title = title;
		button.setAttribute('aria-label', dialog ? localize('ribbon.openPanel', "Open {0} panel", title) : localize('ribbon.openItemMenu', "Open {0} menu", title));
		button.setAttribute('aria-haspopup', dialog ? 'dialog' : 'menu');
		button.setAttribute('aria-expanded', 'false');
		store.add(addDisposableListener(button, EventType.CLICK, () => open(false)));
		store.add(addDisposableListener(button, EventType.KEY_DOWN, event => {
			if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
				return;
			}
			if (nested ? event.key === 'ArrowRight' : event.key === 'ArrowDown' || event.key === 'ArrowUp') {
				event.preventDefault();
				event.stopPropagation();
				const last = event.key === 'ArrowUp';
				if (this.openMenuAnchor === button && this.openMenuElement) {
					this.focusMenu(this.openMenuElement, last);
				} else {
					open(last);
				}
			}
		}));
	}

	private isContributionCommandEnabled(commandId: string | undefined): boolean {
		if (!commandId) {
			return false;
		}
		const command = MenuRegistry.getCommand(commandId);
		return !command?.precondition || this.contextKeyService.contextMatchesRules(command.precondition);
	}

	private runContributionCommand(item: Pick<IRibbonItemContribution, 'command' | 'arguments'>, closeAfterRun: boolean): void {
		if (!item.command) {
			return;
		}
		void this.commandService.executeCommand(item.command, ...(item.arguments ?? [])).catch(error => this.notificationService.error(error));
		if (closeAfterRun) {
			if (this.overlay) {
				this.closeOverlay(true);
			} else {
				this.closeOpenMenu(true);
			}
		}
	}

	private renderContributionIcon(icon: HTMLElement, tab: IRegisteredRibbonTab, source: IRibbonItemContribution['icon']): void {
		const iconValue = (typeof source === 'string' ? source : isDark(this.themeService.getColorTheme().type) ? source?.dark : source?.light) ?? '$(symbol-misc)';
		const themeIcon = ThemeIcon.fromString(iconValue);
		if (themeIcon) {
			icon.classList.add(...ThemeIcon.asClassNameArray(themeIcon));
		} else {
			icon.style.setProperty('--ribbon-icon-url', asCSSUrl(resources.joinPath(tab.extensionLocation, iconValue)));
			icon.classList.add('ribbon-file-icon');
		}
	}

	private showContributionMenu(anchor: HTMLElement, tab: IRegisteredRibbonTab, menu: IRibbonMenuContribution, last: boolean): void {
		// Items in a folded group return to their hidden group when its popover closes.
		const groupTrigger = this.openMenuElement?.classList.contains('ribbon-folded-dropdown') && this.openMenuElement.contains(anchor)
			? this.openMenuAnchor
			: undefined;
		anchor = groupTrigger ?? anchor;
		if (!this.beginMenu(anchor, !!groupTrigger)) {
			return;
		}

		this.showRibbonMenu(anchor, container => {
			const store = new DisposableStore();
			const renderPage = (element: HTMLElement, initial: IRibbonMenuContribution, pageStore: DisposableStore) => {
				const contentStore = pageStore.add(new DisposableStore());
				const stack = [{ menu: initial, sourceIndex: 0 }];
				let flyout: { source: HTMLElement; element: HTMLElement; store: DisposableStore } | undefined;
				const closeFlyout = (restoreFocus: boolean) => {
					if (!flyout) {
						return;
					}
					const { source, store } = flyout;
					flyout = undefined;
					if (restoreFocus) {
						source.focus();
					}
					store.dispose();
				};
				const openNested: OpenRibbonSubmenu = (nestedMenu, source, last, asFlyout, hover) => {
					if (flyout?.source === source && asFlyout) {
						if (!hover) {
							this.focusMenu(flyout.element, last);
						}
						return;
					}
					closeFlyout(false);
					if (!asFlyout) {
						stack.push({ menu: nestedMenu, sourceIndex: this.menuButtons(element).indexOf(source) });
						renderCurrent();
						this.contextViewService.layout?.();
						this.focusMenu(element, last);
						return;
					}
					const popup = append(element, $('.ribbon-menu-flyout', { tabindex: '-1' }));
					const popupStore = contentStore.add(new DisposableStore());
					flyout = { source, element: popup, store: popupStore };
					source.setAttribute('aria-expanded', 'true');
					popupStore.add({ dispose: () => {
						popup.remove();
						source.setAttribute('aria-expanded', 'false');
					} });
					renderPage(popup, nestedMenu, popupStore);
					const position = () => {
						const rect = source.getBoundingClientRect();
						const window = getWindow(element);
						const left = rect.right + popup.offsetWidth <= window.innerWidth - 8
							? rect.right
							: Math.max(8, rect.left - popup.offsetWidth);
						popup.style.left = left + 'px';
						popup.style.top = Math.max(8, Math.min(rect.top, window.innerHeight - popup.offsetHeight - 8)) + 'px';
					};
					position();
					popupStore.add(addDisposableListener(getWindow(element), EventType.RESIZE, position));
					popupStore.add(addDisposableListener(element, EventType.SCROLL, position));
					if (!hover) {
						this.focusMenu(popup, last);
					}
				};
				const goBack = () => {
					if (stack.length === 1) {
						return false;
					}
					const { sourceIndex } = stack.pop()!;
					renderCurrent();
					this.contextViewService.layout?.();
					this.menuButtons(element)[sourceIndex]?.focus();
					return true;
				};
				const renderCurrent = () => {
					closeFlyout(false);
					contentStore.clear();
					clearNode(element);
					const { menu: current } = stack[stack.length - 1];
					const panel = current.layout === 'panel';
					const gallery = current.layout === 'gallery';
					element.classList.toggle('ribbon-panel-dropdown', panel);
					element.classList.toggle('ribbon-item-menu', !panel);
					element.classList.toggle('ribbon-item-gallery', gallery);
					element.setAttribute('role', panel || gallery ? 'dialog' : 'menu');
					element.setAttribute('aria-label', current.title ?? anchor.getAttribute('aria-label') ?? '');
					if (stack.length > 1) {
						const back = append(element, $('button.ribbon-menu-back', { type: 'button' }));
						append(back, $('.codicon.codicon-arrow-left', { 'aria-hidden': 'true' }));
						append(back, $('span')).textContent = localize('ribbon.menuBackLabel', "Back");
						contentStore.add(addDisposableListener(back, EventType.CLICK, goBack));
					}
					if (panel && current.title) {
						this.renderPanelHeader(element, current.title, contentStore);
					}
					const body = panel ? append(element, $('.ribbon-panel-body')) : element;
					if (current.items?.length) {
						this.renderPopupItems(body, tab, current.items, panel ? 'panel' : gallery ? 'gallery' : 'menu', contentStore, openNested, current.columns);
					}
					if (current.custom) {
						this.renderCustomMenuContent(body, current.custom);
					}
					if (panel && current.footer?.length) {
						const footer = append(element, $('.ribbon-panel-footer'));
						this.renderPopupItems(footer, tab, current.footer, 'menu', contentStore, openNested);
					}
				};
				renderCurrent();
				pageStore.add(addDisposableListener(element, EventType.KEY_DOWN, event => {
					if (event.key !== 'ArrowLeft' && event.key !== 'Escape') {
						return;
					}
					if (flyout) {
						closeFlyout(true);
					} else if (!goBack()) {
						return;
					}
					event.preventDefault();
					event.stopImmediatePropagation();
				}));
				pageStore.add(addDisposableListener(element, EventType.MOUSE_OVER, event => {
					if (flyout && !flyout.element.contains(event.target as Node)) {
						const button = (event.target as HTMLElement).closest('button');
						if (button && button !== flyout.source) {
							closeFlyout(false);
						}
					}
				}));
			};
			renderPage(container, menu, store);
			return store;
		}, container => this.focusMenu(container, last));
	}

	private renderPopupItems(
		parent: HTMLElement,
		tab: IRegisteredRibbonTab,
		items: readonly IRibbonItemContribution[],
		layout: 'panel' | 'gallery' | 'menu',
		store: DisposableStore,
		openNested?: OpenRibbonSubmenu,
		columns?: number,
	): void {
		const list = append(parent, $(layout === 'panel' ? '.ribbon-panel-grid' : layout === 'gallery' ? '.ribbon-gallery' : '.ribbon-menu-items'));
		if (layout !== 'menu') {
			list.style.setProperty('--ribbon-panel-columns', String(Math.round(Math.max(1, Math.min(8, columns ?? (layout === 'panel' ? 3 : 4))))));
		}
		for (const item of items.filter(item => this.matches(item.when))) {
			if (item.heading || item.separator) {
				const headingClass = layout === 'gallery' ? '.ribbon-gallery-heading' : '.ribbon-menu-heading';
				const element = append(list, $(item.heading ? headingClass : '.ribbon-menu-separator', { role: item.heading ? 'presentation' : 'separator' }));
				element.textContent = item.heading ? item.title ?? '' : '';
			} else if (layout === 'gallery') {
				this.renderGalleryItem(list, tab, item, false, true, store, openNested);
			} else {
				const button = this.renderContributionItem(list, tab, item, true, store, openNested, layout);
				if (layout === 'menu' && parent.getAttribute('role') === 'menu') {
					const split = button.closest('.ribbon-dropdown-item:not(.ribbon-dropdown-single)');
					if (split) {
						const primary = split.querySelector<HTMLButtonElement>('.ribbon-dropdown-primary');
						const trigger = split.querySelector<HTMLButtonElement>('.ribbon-dropdown-trigger');
						if (primary) {
							primary.setAttribute('role', item.pressed === undefined ? 'menuitem' : 'menuitemcheckbox');
							if (item.pressed !== undefined) {
								primary.removeAttribute('aria-pressed');
								primary.setAttribute('aria-checked', String(item.pressed));
							}
						}
						trigger?.setAttribute('role', 'menuitem');
					} else {
						button.setAttribute('role', item.pressed === undefined ? 'menuitem' : 'menuitemcheckbox');
						if (item.pressed !== undefined) {
							button.removeAttribute('aria-pressed');
							button.setAttribute('aria-checked', String(item.pressed));
						}
					}
				}
				if (item.description || (layout === 'menu' && item.keybinding)) {
					const label = button.querySelector('.ribbon-item-label');
					if (label) {
						const text = $('.ribbon-menu-text');
						label.replaceWith(text);
						text.appendChild(label);
						if (item.description) {
							append(text, $('span.ribbon-menu-description')).textContent = item.description;
						}
						if (layout === 'menu' && item.keybinding) {
							const keybinding = $('span.ribbon-menu-keybinding');
							keybinding.textContent = item.keybinding;
							text.after(keybinding);
						}
					}
				}
			}
		}
	}

	private renderGalleryStrip(parent: HTMLElement, tab: IRegisteredRibbonTab, items: readonly IRibbonItemContribution[], closeAfterRun: boolean, store: DisposableStore): void {
		const strip = append(parent, $('.ribbon-gallery-strip'));
		const viewport = append(strip, $('.ribbon-gallery-viewport'));
		const track = append(viewport, $('.ribbon-gallery-track'));
		for (const item of items) {
			if (!item.heading && !item.separator) {
				this.renderGalleryItem(track, tab, item, true, closeAfterRun, store);
			}
		}
		for (const direction of [-1, 1]) {
			const left = direction === -1;
			const title = left ? localize('ribbon.galleryLeft', "Scroll gallery left") : localize('ribbon.galleryRight', "Scroll gallery right");
			const button = append(strip, $('button.ribbon-gallery-scroll.codicon', { type: 'button', title, 'aria-label': title }));
			button.classList.add(left ? 'codicon-chevron-left' : 'codicon-chevron-right');
			if (left) {
				strip.prepend(button);
			}
			store.add(addDisposableListener(button, EventType.CLICK, () => {
				viewport.scrollLeft += direction * Math.max(120, viewport.clientWidth * 0.8);
			}));
		}
	}

	private renderGalleryItem(
		parent: HTMLElement,
		tab: IRegisteredRibbonTab,
		item: IRibbonItemContribution,
		tile: boolean,
		closeAfterRun: boolean,
		store: DisposableStore,
		openNested?: OpenRibbonSubmenu,
	): void {
		const title = item.title ?? '';
		const tooltip = item.tooltip ?? (item.placeholder ? localize('ribbon.placeholder', "Feature not implemented: {0}", title) : title);
		const button = append(parent, $<HTMLButtonElement>(tile ? 'button.ribbon-gallery-tile' : 'button.ribbon-gallery-item', { type: 'button' }));
		button.title = tooltip;
		button.disabled = !!(item.disabled || item.placeholder || (!item.menu && !this.isContributionCommandEnabled(item.command)));
		button.classList.toggle('is-placeholder', !!item.placeholder);
		button.setAttribute('aria-label', title);
		if (item.pressed !== undefined) {
			button.setAttribute('aria-pressed', String(item.pressed));
		}
		const preview = append(button, $('span.ribbon-gallery-preview'));
		if (item.preview) {
			const source = /^data:image\//i.test(item.preview) ? item.preview : FileAccess.uriToBrowserUri(resources.joinPath(tab.extensionLocation, item.preview)).toString(true);
			append(preview, $('img.ribbon-gallery-image', { src: source, alt: '', draggable: 'false' }));
		} else {
			this.renderContributionIcon(append(preview, $('.ribbon-item-icon')), tab, item.icon);
		}
		append(button, $('span.ribbon-gallery-label')).textContent = title;
		if (item.description) {
			append(button, $('span.ribbon-gallery-description')).textContent = item.description;
		}
		const menu = item.menu;
		if (menu) {
			append(button, $('span.codicon.ribbon-chevron.codicon-chevron-down', { 'aria-hidden': 'true' }));
			this.bindMenuTrigger(button, title, store, last => {
				if (openNested) {
					openNested(menu, button, last, item.submenuMode === 'flyout');
				} else {
					this.showContributionMenu(button, tab, menu, last);
				}
			}, menu.layout === 'panel' || menu.layout === 'gallery', !!openNested);
			button.title = tooltip;
			button.setAttribute('aria-label', title);
			this.bindFlyoutHover(button, item, store, openNested);
		} else {
			store.add(addDisposableListener(button, EventType.CLICK, () => this.runContributionCommand(item, closeAfterRun)));
		}
	}

	private bindFlyoutHover(button: HTMLButtonElement, item: IRibbonItemContribution, store: DisposableStore, openNested?: OpenRibbonSubmenu): void {
		const menu = item.menu;
		if (menu && openNested && item.submenuMode === 'flyout') {
			store.add(addDisposableListener(button, EventType.MOUSE_ENTER, () => {
				if (!button.disabled) {
					openNested(menu, button, false, true, true);
				}
			}));
		}
	}

	private beginMenu(anchor: HTMLElement, replace = false): boolean {
		const wasOpen = this.openMenuAnchor === anchor;
		this.closeOpenMenu(wasOpen && !replace);
		if (wasOpen && !replace) {
			return false;
		}
		this.openMenuAnchor = anchor;
		anchor.setAttribute('aria-expanded', 'true');
		return true;
	}

	private closeOpenMenu(restoreFocus = false): void {
		const anchor = this.openMenuAnchor;
		if (anchor) {
			this.openMenuAnchor = undefined;
			this.openMenuElement = undefined;
			anchor.setAttribute('aria-expanded', 'false');
			this.contextViewService.hideContextView();
			if (restoreFocus && anchor.isConnected) {
				anchor.focus();
			}
		}
	}

	private menuButtons(container: HTMLElement): HTMLButtonElement[] {
		const flyout = container.closest('.ribbon-menu-flyout');
		return Array.from(container.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')).filter(button =>
			!button.closest('[hidden]') && button.closest('.ribbon-menu-flyout') === flyout
		);
	}

	private focusMenu(container: HTMLElement, last: boolean): void {
		const buttons = this.menuButtons(container);
		((last ? buttons.at(-1) : buttons[0]) ?? container.querySelector('iframe') ?? container).focus();
	}

	private showRibbonMenu(anchor: HTMLElement, render: (container: HTMLElement) => DisposableStore, focus: (container: HTMLElement) => void): IRibbonPanelHandle {
		let container: HTMLElement;
		const view = this.contextViewService.showContextView({
			getAnchor: () => anchor,
			render: element => {
				container = element;
				this.openMenuElement = element;
				container.tabIndex = -1;
				const store = render(container);
				store.add(addDisposableListener(container.ownerDocument, EventType.MOUSE_DOWN, event => {
					const target = event.target as Node;
					if (!container.contains(target) && !anchor.contains(target)) {
						this.closeOpenMenu();
					}
				}, true));
				store.add(addDisposableListener(container, EventType.FOCUS_OUT, event => {
					const target = event.relatedTarget as Node | null;
					if (target && !container.contains(target) && !anchor.contains(target)) {
						this.closeOpenMenu();
					}
				}));
				store.add(addDisposableListener(container, EventType.KEY_DOWN, event => {
					if (event.key === 'Escape') {
						event.preventDefault();
						event.stopPropagation();
						this.closeOpenMenu(true);
						return;
					}
					const target = event.target as HTMLElement;
					const buttons = this.menuButtons(target.closest<HTMLElement>('.ribbon-menu-flyout') ?? container);
					if (buttons.length === 0) {
						return;
					}
					const index = buttons.indexOf(container.ownerDocument.activeElement as HTMLButtonElement);
					let next: number;
					switch (event.key) {
						case 'ArrowDown': next = (index + 1) % buttons.length; break;
						case 'ArrowUp': next = index > 0 ? index - 1 : buttons.length - 1; break;
						case 'Home': next = 0; break;
						case 'End': next = buttons.length - 1; break;
						default: return;
					}
					event.preventDefault();
					buttons[next].focus();
				}));
				return store;
			},
			focus: () => focus(container),
			onHide: () => {
				anchor.setAttribute('aria-expanded', 'false');
				this.openMenuAnchor = undefined;
				this.openMenuElement = undefined;
				container.removeAttribute('role');
				container.removeAttribute('aria-label');
				container.removeAttribute('tabindex');
			},
		});
		return { close: () => view.close() };
	}

	private showFoldedGroupDropdown(anchor: HTMLButtonElement, group: HTMLElement, title: string, last: boolean, renderLauncher?: (parent: HTMLElement, store: DisposableStore) => void): void {
		if (!this.beginMenu(anchor)) {
			return;
		}
		const items = group.querySelector<HTMLElement>(':scope > .ribbon-items')!;
		const originalLayouts = Array.from(items.children, element => {
			const button = element as HTMLElement;
			const className = button.className;
			const hidden = button.hidden;
			if (button.dataset.ribbonSize) {
				this.applyButtonLayout(button, button.dataset.ribbonSize as RibbonItemSize, button.dataset.ribbonStyle as RibbonItemStyle);
			}
			if (button.dataset.responsiveMenuSource) {
				button.hidden = false;
			}
			if (button.dataset.responsiveMenuId) {
				button.hidden = true;
			}
			return { button, className, hidden };
		});
		const placeholder = group.ownerDocument.createElement('template');
		placeholder.className = 'ribbon-items-placeholder';
		group.insertBefore(placeholder, items);
		this.showRibbonMenu(anchor, container => {
			container.classList.add('ribbon-folded-dropdown');
			container.setAttribute('role', 'dialog');
			container.setAttribute('aria-label', title);
			container.dataset.foldedGroup = title;
			container.appendChild(items);
			const store = new DisposableStore();
			renderLauncher?.(container, store);
			store.add({ dispose: () => {
				for (const { button, className, hidden } of originalLayouts) {
					button.className = className;
					button.hidden = hidden;
				}
				placeholder.replaceWith(items);
				delete container.dataset.foldedGroup;
			} });
			return store;
		}, container => this.focusMenu(container, last));
	}

	showPanelDropdown(anchor: HTMLElement, descriptor: IRibbonPanelDescriptor, externalStore?: DisposableStore): IRibbonPanelHandle {
		this.beginMenu(anchor, true);
		const panelStore = externalStore ?? new DisposableStore();
		const columns = Math.min(8, Math.max(1, descriptor.columns ?? 3));
		let firstFocusableElement: HTMLElement | undefined;
		return this.showRibbonMenu(anchor, container => {
			container.classList.add('ribbon-panel-dropdown');
			container.setAttribute('role', 'dialog');
			container.setAttribute('aria-label', descriptor.title ?? '');
			container.style.setProperty('--ribbon-panel-columns', String(columns));
			if (descriptor.title) {
				this.renderPanelHeader(container, descriptor.title, panelStore);
			}


			const body = append(container, $('.ribbon-panel-body'));
			for (const section of descriptor.sections ?? []) {
				const sectionEl = append(body, $('.ribbon-panel-section'));
				if (section.title) {
					append(sectionEl, $('.ribbon-panel-section-title')).textContent = section.title;
				}
				if (section.items.length > 0) {
					const grid = append(sectionEl, $('.ribbon-panel-grid'));
					for (const item of section.items) {
						const cell = descriptor.renderItem?.(grid, item) ?? this.renderDefaultPanelCell(grid, item, panelStore);
						cell.classList.add('ribbon-panel-cell');
						if (!cell.hasAttribute('tabindex') && cell.tabIndex < 0 && !cell.matches('button:disabled')) {
							cell.tabIndex = 0;
						}
						if (!cell.matches('button:disabled')) {
							firstFocusableElement ??= cell;
						}
					}
				}
			}
			if (descriptor.custom) {
				this.renderCustomMenuContent(body, descriptor.custom);
			}
			return panelStore;
		}, container => firstFocusableElement ? firstFocusableElement.focus() : this.focusMenu(container, false));
	}

	private renderPanelHeader(container: HTMLElement, title: string, store: DisposableStore): void {
		const header = append(container, $('.ribbon-panel-header'));
		append(header, $('span.ribbon-panel-title')).textContent = title;
		const close = append(header, $('button.ribbon-panel-close.codicon.codicon-close', { type: 'button' }));
		close.setAttribute('aria-label', localize('ribbon.panelClose', "Close Ribbon panel"));
		store.add(addDisposableListener(close, EventType.CLICK, () => this.closeOpenMenu(true)));
	}


	private renderDefaultPanelCell(parent: HTMLElement, item: IRibbonPanelItem, panelStore: DisposableStore): HTMLButtonElement {
		const button = append(parent, $<HTMLButtonElement>('button.ribbon-panel-cell-button'));
		button.type = 'button';
		button.setAttribute('aria-label', item.title);
		const icon = append(button, $('.ribbon-panel-cell-icon.ribbon-item-icon'));
		if (item.icon) {
			const value = typeof item.icon === 'string' ? item.icon : isDark(this.themeService.getColorTheme().type) ? item.icon.dark : item.icon.light;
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
		const button = append(parent, $<HTMLButtonElement>('button.ribbon-item', { type: 'button' }));
		button.disabled = !enabled;
		button.setAttribute('aria-label', label);
		button.title = label;
		this.setResponsiveLayout(button, size, style, responsive);
		const icon = append(button, $('.ribbon-item-icon'));
		append(button, $('span.ribbon-item-label')).textContent = label;
		return { button, icon };
	}

	private setResponsiveLayout(button: HTMLElement, size: RibbonItemSize, style: RibbonItemStyle, responsive: readonly IRibbonResponsiveLayoutContribution[] = []): void {
		button.dataset.ribbonSize = size;
		button.dataset.ribbonStyle = style;
		if (responsive.length > 0) {
			button.dataset.responsiveLayouts = JSON.stringify(responsive);
			button.dataset.responsiveIndex = '-1';
		}
		this.applyButtonLayout(button, size, style);
	}

	private applyButtonLayout(button: HTMLElement, size: RibbonItemSize, style: RibbonItemStyle = 'iconAndLabel'): void {
		const layout = size === 'full' ? 'vertical' : style === 'icon' ? 'icon-only' : 'horizontal';
		for (const candidate of ['full', 'half', 'third']) {
			button.classList.remove(`ribbon-item-${candidate}`);
		}
		for (const candidate of ['vertical', 'horizontal', 'icon-only']) {
			button.classList.remove(`ribbon-item-${candidate}`);
		}
		button.classList.add(`ribbon-item-${size}`, `ribbon-item-${layout}`);

	}

	private onTabKeyDown(event: KeyboardEvent): void {
		const tabs = this.tabButtons;
		const current = tabs.indexOf(getWindow(this.tabList).document.activeElement as HTMLButtonElement);
		if (current < 0) {
			return;
		}
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			if (this.collapsed) {
				const active = this.visibleTabs().find(tab => tab.id === this.activeTabId);
				if (active) {
					this.showOverlay(active, true);
				}
			} else {
				this.content.focus();
			}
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
		tabs[target].scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
