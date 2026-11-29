/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Action, IAction } from '../../../../../base/common/actions.js';
import { Event } from '../../../../../base/common/event.js';
import { DisposableStore, IDisposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { mainWindow } from '../../../../../base/browser/window.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IMenuService } from '../../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { ContextKeyService } from '../../../../../platform/contextkey/browser/contextKeyService.js';
import { IContextMenuService, IContextViewDelegate, IContextViewService } from '../../../../../platform/contextview/browser/contextView.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { ColorScheme } from '../../../../../platform/theme/common/theme.js';
import { TestColorTheme, TestThemeService } from '../../../../../platform/theme/test/common/testThemeService.js';
import { TestStorageService } from '../../../common/workbenchTestServices.js';
import { TestLayoutService } from '../../workbenchTestServices.js';
import { IRegisteredRibbonTab, isReservedRibbonTabId, RibbonBuiltinTabId, ribbonRegistry } from '../../../../browser/parts/ribbon/ribbonExtensionPoint.js';
import { RibbonPart } from '../../../../browser/parts/ribbon/ribbonPart.js';

suite('RibbonPart', () => {
	const disposables = new DisposableStore();
	let fixture: HTMLElement;

	setup(() => {
		fixture = mainWindow.document.createElement('div');
		mainWindow.document.body.appendChild(fixture);
		ribbonRegistry.setTabs([]);
	});

	teardown(() => {
		disposables.clear();
		ribbonRegistry.setTabs([]);
		fixture.remove();
	});

	function contribution(overrides: Partial<IRegisteredRibbonTab> = {}): IRegisteredRibbonTab {
		return {
			id: 'test.ribbon.tab',
			title: 'Test',
			default: true,
			groups: [{
				id: 'test',
				title: 'Test',
				items: [{
					command: 'test.ribbon.command',
					title: 'Test command',
					icon: '$(add)',
				}],
			}],
			extensionId: 'test.ribbon',
			extensionLocation: URI.file('/test-extension'),
			...overrides,
		};
	}

	function createPart(themeService = new TestThemeService(), contextKeyService = disposables.add(new ContextKeyService(new TestConfigurationService())), menuActions: readonly IAction[] = [], contextViewService = {} as IContextViewService, menuGroups?: readonly (readonly [string, readonly IAction[]])[], commandService = {} as ICommandService): RibbonPart {
		const menuService = {
			createMenu: () => ({
				onDidChange: Event.None,
				getActions: () => menuGroups ?? (menuActions.length > 0 ? [['navigation', menuActions]] : []),
				dispose: () => { },
			}),
		} as unknown as IMenuService;
		const part = disposables.add(new RibbonPart(
			themeService,
			disposables.add(new TestStorageService()),
			new TestLayoutService(),
			contextKeyService,
			menuService,
			commandService,
			{} as IContextMenuService,
			contextViewService,
			{} as INotificationService,
		));
		part.create(fixture);
		return part;
	}

	function tab(id: string): HTMLButtonElement | undefined {
		return Array.from(fixture.getElementsByClassName('ribbon-tab')).find(element => (element as HTMLButtonElement).dataset.tabId === id) as HTMLButtonElement | undefined;
	}

	function fileIcon(): HTMLElement {
		return fixture.getElementsByClassName('ribbon-file-icon').item(0) as HTMLElement;
	}

	test('keeps keyboard focus while selecting tabs and supports double click collapse', () => {
		const part = createPart();
		const fileTab = tab(RibbonBuiltinTabId.File)!;
		const viewTab = tab(RibbonBuiltinTabId.View)!;
		fileTab.focus();

		fileTab.dispatchEvent(new mainWindow.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));

		assert.strictEqual(mainWindow.document.activeElement, viewTab);
		assert.strictEqual(viewTab.getAttribute('aria-selected'), 'true');
		assert.strictEqual(viewTab.isConnected, true);

		viewTab.dispatchEvent(new mainWindow.MouseEvent('dblclick', { bubbles: true }));
		assert.strictEqual(part.minimumHeight, 32);
	});

	test('renders fallback icons and removes menubar mnemonics from built-in actions', () => {
		createPart(undefined, undefined, [
			disposables.add(new Action('workbench.action.files.newUntitledFile', '&&New File...', 'unavailable-action-icon')),
			disposables.add(new Action('test.builtin.unmapped', 'Unmapped')),
			disposables.add(new Action('workbench.action.openSettings', 'Settings')),
		]);

		const [button, unmappedButton, settingsButton] = fixture.querySelectorAll<HTMLButtonElement>('.ribbon-item');
		assert.strictEqual(button.getAttribute('aria-label'), 'New File...');
		assert.strictEqual(button.querySelector('.ribbon-item-label')?.textContent, 'New File...');
		assert.strictEqual(button.querySelector('.ribbon-item-icon')?.classList.contains('codicon-new-file'), true);
		assert.strictEqual(button.querySelector('.ribbon-item-icon')?.classList.contains('unavailable-action-icon'), false);
		assert.strictEqual(unmappedButton.querySelector('.ribbon-item-icon')?.classList.contains('codicon-file'), true);
		assert.strictEqual(settingsButton.querySelector('.ribbon-item-icon')?.classList.contains('codicon-settings-gear'), true);
	});

	test('automatically lays out built-in buttons in one, two, or three rows', () => {
		const actions = [
			disposables.add(new Action('test.builtin.first', 'First')),
			disposables.add(new Action('test.builtin.second', 'Second')),
			disposables.add(new Action('test.builtin.third', 'Third')),
			disposables.add(new Action('test.builtin.fourth', 'Fourth')),
			disposables.add(new Action('test.builtin.fifth', 'Fifth')),
			disposables.add(new Action('test.builtin.sixth', 'Sixth')),
		];
		createPart(undefined, undefined, [], undefined, [
			['1_full', [actions[0]]],
			['2_half', [actions[1], actions[2]]],
			['3_third', [actions[3], actions[4], actions[5]]],
		]);

		const classes = (groupId: string) => Array.from(
			fixture.querySelectorAll<HTMLButtonElement>(`.ribbon-group[data-group-id="${groupId}"] .ribbon-item`),
			button => button.className,
		);
		assert.deepStrictEqual(classes('1_full'), ['ribbon-item ribbon-item-full ribbon-item-vertical']);
		assert.strictEqual(classes('2_half').every(value => value === 'ribbon-item ribbon-item-half ribbon-item-horizontal'), true);
		assert.strictEqual(classes('3_third').every(value => value === 'ribbon-item ribbon-item-third ribbon-item-horizontal'), true);
	});

	test('uses menubar separator groups and renders a localized title for each group', () => {
		const newAction = disposables.add(new Action('workbench.action.files.newUntitledFile', 'New File...'));
		const saveAction = disposables.add(new Action('workbench.action.files.save', 'Save'));
		createPart(undefined, undefined, [], undefined, [
			['1_new', [newAction]],
			['4_save', [saveAction]],
		]);

		const groups = fixture.querySelectorAll<HTMLElement>('.ribbon-group');
		assert.strictEqual(groups.length, 2);
		assert.strictEqual(groups[0].dataset.groupId, '1_new');
		assert.strictEqual(groups[0].querySelector('.ribbon-group-title')?.textContent, 'New');
		assert.strictEqual(groups[0].querySelector('.ribbon-item-label')?.textContent, 'New File...');
		assert.strictEqual(groups[1].dataset.groupId, '4_save');
		assert.strictEqual(groups[1].querySelector('.ribbon-group-title')?.textContent, 'Save');
		assert.strictEqual(groups[1].querySelector('.ribbon-item-label')?.textContent, 'Save');
	});

	test('renders every visible contributed group', () => {
		ribbonRegistry.setTabs([contribution({
			groups: [
				{
					id: 'first',
					title: 'First',
					items: [{ command: 'test.ribbon.first', title: 'First command', icon: '$(add)' }],
				},
				{
					id: 'second',
					title: 'Second',
					items: [{ command: 'test.ribbon.second', title: 'Second command', icon: '$(remove)' }],
				},
			],
		})]);
		createPart();

		assert.deepStrictEqual(
			Array.from(fixture.querySelectorAll('.ribbon-group-title'), element => element.textContent),
			['First', 'Second'],
		);
		const dropdown = fixture.querySelector<HTMLButtonElement>('.ribbon-group-dropdown')!;
		assert.strictEqual(dropdown.children[0].classList.contains('ribbon-group-dropdown-icon'), true);
		assert.strictEqual(dropdown.children[0].classList.contains('codicon-add'), true);
		assert.strictEqual(dropdown.children[1].classList.contains('ribbon-group-dropdown-label'), true);
		assert.strictEqual(dropdown.children[2].classList.contains('ribbon-group-dropdown-chevron'), true);
		assert.strictEqual(dropdown.children[2].classList.contains('codicon-chevron-down'), true);
	});

	test('renders full, half, and third-height contributed button layouts', () => {
		ribbonRegistry.setTabs([contribution({
			groups: [
				{
					id: 'sizes',
					title: 'Sizes',
					items: [
						{ command: 'test.ribbon.full', title: 'Full', icon: '$(add)', style: 'icon' },
						{ command: 'test.ribbon.halfIcon', title: 'Half icon', icon: '$(add)', size: 'half', style: 'icon' },
						{ command: 'test.ribbon.halfLabel', title: 'Half label', icon: '$(add)', size: 'half' },
						{ command: 'test.ribbon.thirdIcon', title: 'Third icon', icon: '$(add)', size: 'third', style: 'icon' },
						{ command: 'test.ribbon.thirdLabel', title: 'Third label', icon: '$(add)', size: 'third', style: 'iconAndLabel' },
					],
				},
			],
		})]);
		createPart();

		const buttons = new Map(Array.from(
			fixture.querySelectorAll<HTMLButtonElement>('.ribbon-item'),
			button => [button.getAttribute('aria-label'), button] as const,
		));

		assert.strictEqual(buttons.get('Full')?.className, 'ribbon-item ribbon-item-full ribbon-item-vertical');
		assert.strictEqual(buttons.get('Half icon')?.className, 'ribbon-item ribbon-item-half ribbon-item-icon-only');
		assert.strictEqual(buttons.get('Half icon')?.title, 'Half icon');
		assert.strictEqual(buttons.get('Half label')?.className, 'ribbon-item ribbon-item-half ribbon-item-horizontal');
		assert.strictEqual(buttons.get('Third icon')?.className, 'ribbon-item ribbon-item-third ribbon-item-icon-only');
		assert.strictEqual(buttons.get('Third label')?.className, 'ribbon-item ribbon-item-third ribbon-item-horizontal');
	});

	test('renders split and menu-only dropdowns and keeps their click targets separate', () => {
		const popup = mainWindow.document.createElement('div');
		fixture.append(popup);
		let renderDisposable: IDisposable | undefined;
		const contextViewService = {
			showContextView: (delegate: IContextViewDelegate) => {
				renderDisposable?.dispose();
				popup.replaceChildren();
				renderDisposable = delegate.render(popup);
				delegate.focus?.();
				return { close: () => renderDisposable?.dispose() };
			},
			hideContextView: () => renderDisposable?.dispose(),
		} as unknown as IContextViewService;
		const executed: string[] = [];
		const commandService = {
			executeCommand: async (command: string) => { executed.push(command); },
		} as unknown as ICommandService;
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'dropdowns',
				title: 'Dropdowns',
				items: [
					{
						type: 'splitButton',
						command: 'test.ribbon.run',
						title: 'Run',
						icon: '$(play)',
						menu: { items: [{ command: 'test.ribbon.option', title: 'Option', icon: '$(list-selection)' }] },
					},
					{
						type: 'dropdown',
						title: 'More',
						icon: '$(tools)',
						menu: { custom: { html: '<strong id="custom">Custom</strong>', css: '#custom { color: red }' } },
					},
				],
			}],
		})]);
		createPart(undefined, undefined, [], contextViewService, undefined, commandService);

		const split = fixture.querySelector<HTMLElement>('.ribbon-dropdown-item:not(.ribbon-dropdown-single)')!;
		const primary = split.querySelector<HTMLButtonElement>('.ribbon-dropdown-primary')!;
		const trigger = split.querySelector<HTMLButtonElement>('.ribbon-dropdown-trigger')!;
		primary.click();
		assert.deepStrictEqual(executed, ['test.ribbon.run']);
		assert.strictEqual(popup.childElementCount, 0);

		trigger.click();
		assert.strictEqual(popup.querySelector('.ribbon-item')?.getAttribute('aria-label'), 'Option');

		fixture.querySelector<HTMLButtonElement>('.ribbon-dropdown-single')!.click();
		const frame = popup.querySelector<HTMLIFrameElement>('.ribbon-custom-content')!;
		assert.strictEqual(frame.getAttribute('sandbox'), '');
		assert.match(frame.srcdoc, /script-src 'none'/);
		assert.doesNotMatch(frame.srcdoc, /<script/i);
		assert.match(frame.srcdoc, /id="custom"/);
	});

	test('reflects pressed state for buttons, split buttons, dropdowns and galleries', () => {
		const popup = mainWindow.document.createElement('div');
		fixture.append(popup);
		let renderDisposable: IDisposable | undefined;
		const contextViewService = {
			showContextView: (delegate: IContextViewDelegate) => {
				renderDisposable?.dispose();
				popup.replaceChildren();
				renderDisposable = delegate.render(popup);
				delegate.focus?.();
				return { close: () => renderDisposable?.dispose() };
			},
			hideContextView: () => renderDisposable?.dispose(),
		} as unknown as IContextViewService;
		ribbonRegistry.setTabs([contribution({
			groups: [
				{
					id: 'pressed',
					title: 'Pressed',
					items: [
						{ command: 'test.pressed.button', title: 'Pressed button', icon: '$(add)', pressed: true },
						{
							type: 'splitButton',
							command: 'test.pressed.split',
							title: 'Pressed split',
							icon: '$(play)',
							pressed: true,
							menu: { items: [{ command: 'test.pressed.splitChild', title: 'Split child', icon: '$(check)' }] },
						},
						{
							type: 'dropdown',
							title: 'Pressed dropdown',
							icon: '$(tools)',
							pressed: true,
							menu: {
								items: [
									{ command: 'test.pressed.toggle', title: 'Pressed toggle', icon: '$(check)', pressed: true },
									{
										type: 'splitButton',
										command: 'test.pressed.menuSplit',
										title: 'Menu split',
										icon: '$(play)',
										pressed: true,
										menu: { items: [{ command: 'test.pressed.menuSplitChild', title: 'Child', icon: '$(check)' }] },
									},
								],
							},
						},
					],
				},
				{
					id: 'gallery',
					title: 'Gallery',
					layout: 'gallery',
					items: [{ command: 'test.pressed.gallery', title: 'Pressed gallery', icon: '$(star)', pressed: true }],
				},
			],
		})]);
		createPart(undefined, undefined, [], contextViewService);

		assert.strictEqual(fixture.querySelector<HTMLElement>('.ribbon-item[aria-label="Pressed button"]')?.getAttribute('aria-pressed'), 'true');
		assert.strictEqual(fixture.querySelector<HTMLElement>('.ribbon-dropdown-primary')?.getAttribute('aria-pressed'), 'true');
		assert.strictEqual(fixture.querySelector<HTMLElement>('.ribbon-dropdown-single')?.getAttribute('aria-pressed'), 'true');
		assert.strictEqual(fixture.querySelector<HTMLElement>('.ribbon-gallery-tile')?.getAttribute('aria-pressed'), 'true');

		fixture.querySelector<HTMLButtonElement>('.ribbon-dropdown-single')!.click();
		const toggle = popup.querySelector<HTMLElement>('.ribbon-menu-item[aria-label="Pressed toggle"]')!;
		assert.strictEqual(toggle.getAttribute('role'), 'menuitemcheckbox');
		assert.strictEqual(toggle.getAttribute('aria-checked'), 'true');
		assert.strictEqual(toggle.getAttribute('aria-pressed'), null);
		const menuSplit = popup.querySelector<HTMLElement>('.ribbon-dropdown-item:not(.ribbon-dropdown-single)')!;
		const primary = menuSplit.querySelector<HTMLElement>('.ribbon-dropdown-primary')!;
		const trigger = menuSplit.querySelector<HTMLElement>('.ribbon-dropdown-trigger')!;
		assert.strictEqual(primary.getAttribute('role'), 'menuitemcheckbox');
		assert.strictEqual(primary.getAttribute('aria-checked'), 'true');
		assert.strictEqual(trigger.getAttribute('role'), 'menuitem');
		assert.strictEqual(trigger.getAttribute('aria-checked'), null);
	});

	test('renders gallery tooltips, descriptions and placeholders', () => {
		fixture.style.width = '800px';
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'gallery-fields',
				title: 'Gallery fields',
				layout: 'gallery',
				items: [
					{ command: 'test.gallery.preview', title: 'Preview', icon: '$(image)', description: 'Preview description', tooltip: 'Preview tooltip' },
					{
						type: 'dropdown',
						title: 'Menu',
						icon: '$(tools)',
						tooltip: 'Menu tooltip',
						menu: { items: [{ command: 'test.gallery.menu', title: 'Run', icon: '$(play)' }] },
					},
					{ title: 'Placeholder', icon: '$(beaker)', placeholder: true },
				],
			}],
		})]);
		createPart();

		const preview = fixture.querySelector<HTMLElement>('.ribbon-gallery-tile[aria-label="Preview"]')!;
		const menu = fixture.querySelector<HTMLElement>('.ribbon-gallery-tile[aria-label="Menu"]')!;
		const placeholder = fixture.querySelector<HTMLButtonElement>('.ribbon-gallery-tile[aria-label="Placeholder"]')!;
		assert.strictEqual(preview.title, 'Preview tooltip');
		assert.strictEqual(preview.querySelector('.ribbon-gallery-description')?.textContent, 'Preview description');
		assert.strictEqual(menu.title, 'Menu tooltip');
		assert.strictEqual(placeholder.title, 'Feature not implemented: Placeholder');
		assert.strictEqual(placeholder.disabled, true);
		assert.strictEqual(placeholder.classList.contains('is-placeholder'), true);
	});

	test('navigates nested dropdowns inside one context view and closes after running a command', () => {
		const popup = mainWindow.document.createElement('div');
		fixture.append(popup);
		let renderDisposable: IDisposable | undefined;
		let showCalls = 0;
		let hideCalls = 0;
		const contextViewService = {
			showContextView: (delegate: IContextViewDelegate) => {
				showCalls++;
				renderDisposable?.dispose();
				popup.replaceChildren();
				renderDisposable = delegate.render(popup);
				delegate.focus?.();
				return { close: () => renderDisposable?.dispose() };
			},
			hideContextView: () => {
				hideCalls++;
				renderDisposable?.dispose();
			},
		} as unknown as IContextViewService;
		const executed: string[] = [];
		const commandService = {
			executeCommand: async (command: string) => { executed.push(command); },
		} as unknown as ICommandService;
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'nested',
				title: 'Nested',
				items: [{
					type: 'dropdown',
					title: 'Outer',
					icon: '$(list-tree)',
					menu: {
						items: [{
							type: 'dropdown',
							title: 'More',
							icon: '$(chevron-right)',
							menu: {
								items: [{ command: 'test.ribbon.safe', title: 'Safe', icon: '$(shield)' }],
							},
						}],
					},
				}],
			}],
		})]);
		createPart(undefined, undefined, [], contextViewService, undefined, commandService);

		fixture.querySelector<HTMLButtonElement>('.ribbon-dropdown-single')!.click();
		assert.strictEqual(showCalls, 1);
		popup.querySelector<HTMLButtonElement>('.ribbon-dropdown-single')!.click();
		assert.strictEqual(showCalls, 1);
		assert.strictEqual(popup.querySelector('.ribbon-menu-back')?.textContent, 'Back');
		assert.strictEqual(popup.querySelector('.ribbon-item')?.getAttribute('aria-label'), 'Safe');

		popup.querySelector<HTMLButtonElement>('.ribbon-menu-back')!.click();
		assert.strictEqual(popup.querySelector('.ribbon-dropdown-single')?.getAttribute('aria-label'), 'Open More menu');
		assert.strictEqual(popup.querySelector('[aria-label="Safe"]'), null);

		popup.querySelector<HTMLButtonElement>('.ribbon-dropdown-single')!.click();
		popup.querySelector<HTMLButtonElement>('.ribbon-item')!.click();
		assert.deepStrictEqual(executed, ['test.ribbon.safe']);
		assert.strictEqual(hideCalls, 1);
	});

	test('merges related commands into a responsive menu before folding the group', () => {
		const responsiveMenu = { id: 'editing', title: 'Editing', icon: '$(edit)' };
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'responsive-menu',
				title: 'Responsive menu',
				items: [
					{ command: 'test.ribbon.cut', title: 'Cut', icon: '$(cut)', responsiveMenu },
					{ command: 'test.ribbon.copy', title: 'Copy', icon: '$(copy)', responsiveMenu },
				],
			}],
		})]);
		createPart();

		const viewport = fixture.querySelector<HTMLElement>('.ribbon-scroll-viewport')!;
		const groups = fixture.querySelector<HTMLElement>('.ribbon-groups')!;
		const menu = fixture.querySelector<HTMLElement>('.ribbon-responsive-menu')!;
		const sources = fixture.querySelectorAll<HTMLElement>('[data-responsive-menu-source]');
		Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 160 });
		Object.defineProperty(groups, 'scrollWidth', {
			configurable: true,
			get: () => menu.hidden ? 260 : 140,
		});
		mainWindow.dispatchEvent(new mainWindow.Event('resize'));

		assert.strictEqual(menu.hidden, false);
		assert.strictEqual(Array.from(sources).every(source => source.hidden), true);
		assert.strictEqual(groups.querySelectorAll('.ribbon-group.folded').length, 0);
	});

	test('applies declared responsive layouts before folding a group', () => {
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'responsive',
				title: 'Responsive',
				items: [{
					command: 'test.ribbon.save',
					title: 'Save',
					icon: '$(save)',
					responsive: [
						{ size: 'half' },
						{ size: 'third' },
						{ size: 'third', style: 'icon' },
					],
				}],
			}],
		})]);
		createPart();

		const viewport = fixture.querySelector<HTMLElement>('.ribbon-scroll-viewport')!;
		const groups = fixture.querySelector<HTMLElement>('.ribbon-groups')!;
		const button = fixture.querySelector<HTMLButtonElement>('.ribbon-item[aria-label="Save"]')!;
		Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 160 });
		Object.defineProperty(groups, 'scrollWidth', {
			configurable: true,
			get: () => button.classList.contains('ribbon-item-icon-only') ? 140 : 240,
		});
		mainWindow.dispatchEvent(new mainWindow.Event('resize'));

		assert.strictEqual(button.className, 'ribbon-item ribbon-item-third ribbon-item-icon-only');
		assert.strictEqual(groups.querySelectorAll('.ribbon-group.folded').length, 0);
	});

	test('folds all groups before showing boundary-aware scroll buttons', () => {
		const actions = [
			disposables.add(new Action('test.first', 'First')),
			disposables.add(new Action('test.second', 'Second')),
			disposables.add(new Action('test.third', 'Third')),
		];
		createPart(undefined, undefined, [], undefined, [
			['1_first', [actions[0]]],
			['2_second', [actions[1]]],
			['3_third', [actions[2]]],
		]);

		const viewport = fixture.querySelector<HTMLElement>('.ribbon-scroll-viewport')!;
		const groups = fixture.querySelector<HTMLElement>('.ribbon-groups')!;
		Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 160 });
		Object.defineProperty(groups, 'scrollWidth', { configurable: true, get: () => 300 - groups.querySelectorAll('.ribbon-group.folded').length * 50 });
		mainWindow.dispatchEvent(new mainWindow.Event('resize'));

		assert.strictEqual(groups.querySelectorAll('.ribbon-group.folded').length, 3);
		const foldedButtons = groups.querySelectorAll<HTMLButtonElement>('.ribbon-group-dropdown');
		assert.strictEqual(Array.from(foldedButtons).every(button => button.children[0].classList.contains('codicon-file')), true);
		assert.strictEqual(Array.from(foldedButtons).every(button => button.children[1].classList.contains('ribbon-group-dropdown-label')), true);
		assert.strictEqual(Array.from(foldedButtons).every(button => button.children[2].classList.contains('ribbon-group-dropdown-chevron')), true);
		const left = fixture.querySelector<HTMLButtonElement>('.ribbon-scroll-button.left')!;
		const right = fixture.querySelector<HTMLButtonElement>('.ribbon-scroll-button.right')!;
		assert.strictEqual(left.hidden, true);
		assert.strictEqual(right.hidden, true);

		Object.defineProperty(groups, 'scrollWidth', { configurable: true, get: () => 400 - groups.querySelectorAll('.ribbon-group.folded').length * 50 });
		let scrollOffset = 0;
		Object.defineProperty(viewport, 'scrollLeft', {
			configurable: true,
			get: () => scrollOffset,
			set: (value: number) => {
				scrollOffset = Math.max(0, Math.min(value, groups.scrollWidth - viewport.clientWidth));
			},
		});
		mainWindow.dispatchEvent(new mainWindow.Event('resize'));
		assert.strictEqual(groups.querySelectorAll('.ribbon-group.folded').length, 3);
		assert.strictEqual(left.hidden, true);
		assert.strictEqual(right.hidden, false);

		right.click();
		assert.strictEqual(left.hidden, false);
		assert.strictEqual(right.hidden, true);
	});

	test('folded group dropdown reuses the original ribbon-items DOM', () => {
		/*
		 * 折叠分组下拉应直接复用该分组在 ribbon 主区域里已经渲染好的
		 * .ribbon-items 节点（横向 6 行网格、full/half/third 三种尺寸），而不是
		 * 走竖排菜单或原生右键菜单。这里用一个能 capture delegate 的
		 * IContextViewService stub 模拟弹层容器（overlayElement），断言：
		 * 1) 点击折叠下拉后 .ribbon-items 被挪到弹层容器里；
		 * 2) 原分组位置留下 <template class="ribbon-items-placeholder"> 占位；
		 * 3) 关闭后 .ribbon-items 还回原分组、占位移除。
		 */
		const actions = [
			disposables.add(new Action('test.first', 'First')),
			disposables.add(new Action('test.second', 'Second')),
		];
		let delegate: IContextViewDelegate | undefined;
		let renderDisposable: IDisposable | undefined;
		const overlayElement = mainWindow.document.createElement('div');
		fixture.append(overlayElement);
		const contextViewService = {
			showContextView: (newDelegate: IContextViewDelegate) => {
				delegate = newDelegate;
				renderDisposable = newDelegate.render(overlayElement);
				newDelegate.focus?.();
				return { close: () => renderDisposable?.dispose() };
			},
			hideContextView: () => {
				renderDisposable?.dispose();
				delegate?.onHide?.();
				delegate = undefined;
			},
		} as unknown as IContextViewService;
		createPart(undefined, undefined, actions, contextViewService);

		const viewport = fixture.querySelector<HTMLElement>('.ribbon-scroll-viewport')!;
		const groups = fixture.querySelector<HTMLElement>('.ribbon-groups')!;
		Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 160 });
		Object.defineProperty(groups, 'scrollWidth', { configurable: true, get: () => 300 - groups.querySelectorAll('.ribbon-group.folded').length * 50 });
		mainWindow.dispatchEvent(new mainWindow.Event('resize'));
		assert.strictEqual(groups.querySelectorAll('.ribbon-group.folded').length, 1);

		const group = groups.querySelector<HTMLElement>('.ribbon-group.folded')!;
		const items = group.querySelector<HTMLElement>(':scope > .ribbon-items')!;
		const originalItemCount = items.querySelectorAll('.ribbon-item').length;
		const dropdownButton = group.querySelector<HTMLButtonElement>('.ribbon-group-dropdown')!;

		dropdownButton.click();
		assert.strictEqual(overlayElement.classList.contains('ribbon-folded-dropdown'), true, 'folded dropdown container should be rendered');
		assert.strictEqual(overlayElement.contains(items), true, '.ribbon-items should be borrowed into the dropdown container');
		assert.strictEqual(group.querySelector('template.ribbon-items-placeholder') instanceof mainWindow.HTMLTemplateElement, true, 'placeholder should remain in original group while dropdown is open');
		assert.strictEqual(overlayElement.querySelectorAll('.ribbon-item').length, originalItemCount, 'borrowed items should keep the same button count');

		(contextViewService as unknown as { hideContextView: () => void }).hideContextView();
		assert.strictEqual(group.contains(items), true, '.ribbon-items should be returned to the original group after close');
		assert.strictEqual(group.querySelector('template.ribbon-items-placeholder'), null, 'placeholder should be removed after close');
	});

	test('keeps dropdowns open inside a collapsed Ribbon overlay and restores focus on Escape', () => {
		const popup = mainWindow.document.createElement('div');
		const outside = mainWindow.document.createElement('div');
		fixture.append(popup, outside);
		let hide: (() => void) | undefined;
		const contextViewService = {
			showContextView: (delegate: IContextViewDelegate) => {
				const disposable = delegate.render(popup);
				delegate.focus?.();
				hide = () => {
					disposable.dispose();
					popup.replaceChildren();
					delegate.onHide?.();
					hide = undefined;
				};
				return { close: () => hide?.() };
			},
			hideContextView: () => hide?.(),
		} as unknown as IContextViewService;
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'menu',
				title: 'Menu',
				items: [{
					type: 'dropdown',
					title: 'More',
					icon: '$(tools)',
					menu: { items: [{ command: 'test.ribbon.command', title: 'Run', icon: '$(play)' }] },
				}],
			}],
		})]);
		createPart(undefined, undefined, [], contextViewService);
		tab('test.ribbon.tab')!.dispatchEvent(new mainWindow.MouseEvent('dblclick', { bubbles: true }));
		const activeTab = tab('test.ribbon.tab')!;
		activeTab.focus();
		const key = (target: Element, name: string) => target.dispatchEvent(new mainWindow.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
		key(activeTab, 'ArrowDown');

		const overlay = mainWindow.document.querySelector<HTMLElement>('.ribbon-overlay')!;
		const trigger = overlay.querySelector<HTMLButtonElement>('.ribbon-dropdown-single')!;
		assert.strictEqual(mainWindow.document.activeElement, overlay);
		key(trigger, 'ArrowDown');
		const command = popup.querySelector<HTMLButtonElement>('.ribbon-menu-item')!;
		assert.strictEqual(mainWindow.document.activeElement, command);
		assert.strictEqual(overlay.isConnected, true);
		key(command, 'Escape');
		assert.strictEqual(mainWindow.document.activeElement, trigger);
		assert.strictEqual(overlay.isConnected, true);
		outside.dispatchEvent(new mainWindow.MouseEvent('mousedown', { bubbles: true }));
		assert.strictEqual(overlay.isConnected, false);
	});

	test('opens a gallery flyout and runs a panel footer command with its arguments', () => {
		const popup = mainWindow.document.createElement('div');
		fixture.append(popup);
		let hide: (() => void) | undefined;
		let executed: unknown[] = [];
		const contextViewService = {
			showContextView: (delegate: IContextViewDelegate) => {
				const disposable = delegate.render(popup);
				delegate.focus?.();
				hide = () => {
					disposable.dispose();
					popup.replaceChildren();
					delegate.onHide?.();
					hide = undefined;
				};
				return { close: () => hide?.() };
			},
			hideContextView: () => hide?.(),
		} as unknown as IContextViewService;
		const commandService = {
			executeCommand: async (...args: unknown[]) => { executed = args; },
		} as unknown as ICommandService;
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'gallery',
				title: 'Gallery',
				layout: 'gallery',
				items: [{
					title: 'Preview',
					type: 'dropdown',
					icon: '$(tools)',
					menu: {
						items: [{
							title: 'Options',
							type: 'dropdown',
							icon: '$(settings)',
							submenuMode: 'flyout',
							menu: {
								layout: 'panel',
								title: 'Options',
								items: [{ heading: true, title: 'Actions' }, { title: 'Unavailable', placeholder: true }],
								footer: [{ title: 'Apply', command: 'test.ribbon.apply', icon: '$(check)', arguments: [42] }],
							},
						}],
					},
				}],
			}],
		})]);
		createPart(undefined, undefined, [], contextViewService, undefined, commandService);
		fixture.querySelector<HTMLButtonElement>('.ribbon-gallery-tile')!.click();
		const options = popup.querySelector<HTMLButtonElement>('.ribbon-dropdown-single')!;
		const key = (target: Element, name: string) => target.dispatchEvent(new mainWindow.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
		key(options, 'ArrowRight');
		let flyout = popup.querySelector<HTMLElement>('.ribbon-menu-flyout')!;
		assert.strictEqual(flyout.querySelector('.ribbon-menu-heading')?.textContent, 'Actions');
		assert.strictEqual(flyout.querySelector<HTMLButtonElement>('.is-placeholder')?.disabled, true);

		key(flyout.querySelector('.ribbon-panel-close')!, 'Escape');
		assert.strictEqual(popup.querySelector('.ribbon-menu-flyout'), null);
		assert.strictEqual(mainWindow.document.activeElement, options);

		options.click();
		flyout = popup.querySelector<HTMLElement>('.ribbon-menu-flyout')!;
		flyout.querySelector<HTMLButtonElement>('.ribbon-panel-footer button')!.click();
		assert.deepStrictEqual(executed, ['test.ribbon.apply', 42]);
		assert.strictEqual(popup.childElementCount, 0);
	});

	test('switches ribbon display mode from the panel menu and restores focus', () => {
		const popup = mainWindow.document.createElement('div');
		fixture.append(popup);
		let renderDisposable: IDisposable | undefined;
		const contextViewService = {
			showContextView: (delegate: IContextViewDelegate) => {
				renderDisposable?.dispose();
				popup.replaceChildren();
				renderDisposable = delegate.render(popup);
				delegate.focus?.();
				return { close: () => renderDisposable?.dispose() };
			},
			hideContextView: () => renderDisposable?.dispose(),
		} as unknown as IContextViewService;
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'display-mode',
				title: 'Display mode',
				items: [{ command: 'test.display.mode', title: 'Command', icon: '$(add)' }],
			}],
		})]);
		const part = createPart(undefined, undefined, [], contextViewService);

		fixture.querySelector<HTMLButtonElement>('.ribbon-collapse.is-panel')!.click();
		const items = popup.querySelectorAll<HTMLButtonElement>('.ribbon-display-mode-item');
		assert.strictEqual(items.length, 2);
		assert.strictEqual(items[0].getAttribute('aria-checked'), 'true');
		assert.strictEqual(items[1].getAttribute('aria-checked'), 'false');
		assert.strictEqual(popup.getAttribute('aria-label'), 'Ribbon Display Options');

		items[1].click();
		assert.strictEqual(part.minimumHeight, 32);
		const proxy = fixture.querySelector<HTMLButtonElement>('.ribbon-collapse.is-collapsed-proxy')!;
		assert.strictEqual(proxy.hidden, false);
		assert.strictEqual(mainWindow.document.activeElement, proxy);

		proxy.click();
		const collapsedItems = popup.querySelectorAll<HTMLButtonElement>('.ribbon-display-mode-item');
		assert.strictEqual(collapsedItems.length, 2);
		assert.strictEqual(collapsedItems[0].getAttribute('aria-checked'), 'false');
		assert.strictEqual(collapsedItems[1].getAttribute('aria-checked'), 'true');

		collapsedItems[0].click();
		assert.strictEqual(part.minimumHeight, 130);
		const expandedPanelButton = fixture.querySelector<HTMLButtonElement>('.ribbon-collapse.is-panel')!;
		assert.strictEqual(mainWindow.document.activeElement, expandedPanelButton);
	});

	test('opens a folded gallery group grid with its dialog launcher', () => {
		const popup = mainWindow.document.createElement('div');
		fixture.append(popup);
		let renderDisposable: IDisposable | undefined;
		const contextViewService = {
			showContextView: (delegate: IContextViewDelegate) => {
				renderDisposable?.dispose();
				popup.replaceChildren();
				renderDisposable = delegate.render(popup);
				delegate.focus?.();
				return { close: () => renderDisposable?.dispose() };
			},
			hideContextView: () => renderDisposable?.dispose(),
		} as unknown as IContextViewService;
		const executed: unknown[][] = [];
		const commandService = {
			executeCommand: async (...args: unknown[]) => { executed.push(args); },
		} as unknown as ICommandService;
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'gallery',
				title: 'Gallery',
				layout: 'gallery',
				dialogLauncher: { command: 'test.gallery.dialog', arguments: [7] },
				items: [
					{ command: 'test.gallery.one', title: 'One', icon: '$(add)' },
					{ command: 'test.gallery.two', title: 'Two', icon: '$(remove)' },
				],
			}],
		})]);
		createPart(undefined, undefined, [], contextViewService, undefined, commandService);

		const viewport = fixture.querySelector<HTMLElement>('.ribbon-scroll-viewport')!;
		const groups = fixture.querySelector<HTMLElement>('.ribbon-groups')!;
		Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 120 });
		Object.defineProperty(groups, 'scrollWidth', { configurable: true, get: () => 400 });
		mainWindow.dispatchEvent(new mainWindow.Event('resize'));

		const group = fixture.querySelector<HTMLElement>('.ribbon-group')!;
		assert.strictEqual(group.classList.contains('folded'), true);
		group.querySelector<HTMLButtonElement>('.ribbon-group-dropdown')!.click();
		assert.strictEqual(!!popup.querySelector('.ribbon-gallery'), true);
		const launcher = popup.querySelector<HTMLButtonElement>('.ribbon-group-dialog')!;
		assert.ok(launcher);
		launcher.click();
		assert.deepStrictEqual(executed, [['test.gallery.dialog', 7]]);
	});

	test('inherits omitted responsive size and style from the previous step', () => {
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'responsive-inherit',
				title: 'Responsive inherit',
				items: [{
					command: 'test.responsive.inherit',
					title: 'Inherit',
					icon: '$(add)',
					responsive: [{ size: 'half' }, { style: 'icon' }],
				}],
			}],
		})]);
		createPart();

		const viewport = fixture.querySelector<HTMLElement>('.ribbon-scroll-viewport')!;
		const groups = fixture.querySelector<HTMLElement>('.ribbon-groups')!;
		const button = fixture.querySelector<HTMLElement>('.ribbon-item[aria-label="Inherit"]')!;
		Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 160 });
		Object.defineProperty(groups, 'scrollWidth', {
			configurable: true,
			get: () => button.classList.contains('ribbon-item-icon-only') ? 140 : 260,
		});
		mainWindow.dispatchEvent(new mainWindow.Event('resize'));

		assert.strictEqual(button.className, 'ribbon-item ribbon-item-half ribbon-item-icon-only');
	});

	test('closes the collapsed overlay on Escape and restores tab focus', () => {
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'overlay',
				title: 'Overlay',
				items: [{ command: 'test.overlay.command', title: 'Command', icon: '$(add)' }],
			}],
		})]);
		createPart();

		const tab = fixture.querySelector<HTMLButtonElement>('.ribbon-tab[data-tab-id="test.ribbon.tab"]')!;
		tab.dispatchEvent(new mainWindow.MouseEvent('dblclick', { bubbles: true }));
		const collapsedTab = fixture.querySelector<HTMLButtonElement>('.ribbon-tab[data-tab-id="test.ribbon.tab"]')!;
		collapsedTab.focus();
		collapsedTab.dispatchEvent(new mainWindow.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));

		const proxy = fixture.querySelector<HTMLButtonElement>('.ribbon-collapse.is-collapsed-proxy')!;
		const overlay = mainWindow.document.querySelector<HTMLElement>('.ribbon-overlay')!;
		assert.ok(overlay);
		assert.strictEqual(proxy.hidden, true);
		overlay.dispatchEvent(new mainWindow.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
		assert.strictEqual(mainWindow.document.querySelector('.ribbon-overlay'), null);
		assert.strictEqual(proxy.hidden, false);
		assert.strictEqual(mainWindow.document.activeElement, collapsedTab);
	});

	test('shows reference icon dimensions for full, half and third buttons', () => {
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'sizes',
				title: 'Sizes',
				items: (['full', 'half', 'third'] as const).map(size => ({
					command: 'test.ribbon.' + size, title: size, size, icon: '$(add)',
				})),
			}],
		})]);
		createPart();
		for (const [size, pixels] of [['full', '37px'], ['half', '22px'], ['third', '18px']]) {
			const icon = fixture.querySelector('.ribbon-item-' + size + ' .ribbon-item-icon')!;
			const style = mainWindow.getComputedStyle(icon);
			assert.strictEqual(style.width, pixels);
			assert.strictEqual(style.height, pixels);
		}
	});

	test('keeps group dropdown icons the same size as full-height item icons', () => {
		ribbonRegistry.setTabs([contribution({
			groups: ['$(add)', './example.svg'].map((icon, index) => ({
				id: `size-${index}`,
				title: `Group ${index}`,
				items: [{ command: `test.ribbon.size.${index}`, title: 'Full', size: 'full', icon }],
			})),
		})]);
		fixture.style.width = '800px';
		createPart();

		const groups = fixture.querySelector<HTMLElement>('.ribbon-groups')!;
		const viewport = fixture.querySelector<HTMLElement>('.ribbon-scroll-viewport')!;
		const iconSize = (icon: Element) => {
			const { width, height, fontSize } = mainWindow.getComputedStyle(icon);
			return { width, height, fontSize };
		};
		const fullSizes = Array.from(groups.querySelectorAll('.ribbon-item-full .ribbon-item-icon'), iconSize);
		assert.strictEqual(fullSizes.length, 2);
		Object.defineProperty(viewport, 'clientWidth', { configurable: true, value: 160 });
		Object.defineProperty(groups, 'scrollWidth', { configurable: true, get: () => 300 - groups.querySelectorAll('.ribbon-group.folded').length * 70 });
		mainWindow.dispatchEvent(new mainWindow.Event('resize'));

		const foldedSizes = Array.from(groups.querySelectorAll('.ribbon-group.folded .ribbon-group-dropdown-icon'), iconSize);
		assert.deepStrictEqual(foldedSizes, fullSizes);
	});

	test('fits the full title of compact buttons and dropdowns', () => {
		fixture.style.width = '1400px';
		const titles = ['扣件式钢管作业脚手架', '悬挑式脚手架验算选项', 'Foundation calculation options'];
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'compact-titles',
				title: 'Compact titles',
				items: (['half', 'third'] as const).flatMap(size => (['button', 'dropdown', 'splitButton'] as const).map((type, index) => ({
					type,
					size,
					title: titles[index],
					command: `test.ribbon.${size}.${type}`,
					icon: '$(tools)',
					menu: type === 'button' ? undefined : { items: [{ command: 'test.ribbon.run', title: 'Run' }] },
				}))),
			}],
		})]);
		createPart();

		const labels = Array.from(fixture.querySelectorAll<HTMLElement>('.ribbon-item-horizontal .ribbon-item-label')).filter(label => label.offsetWidth > 0);
		assert.strictEqual(labels.length, 6);
		for (const label of labels) {
			const range = mainWindow.document.createRange();
			range.selectNodeContents(label);
			assert.strictEqual(range.getClientRects().length, 1, label.textContent);
			assert.ok(label.scrollWidth <= label.clientWidth, label.textContent);
		}
	});

	test('keeps a long single-dropdown title inside the ribbon row', () => {
		fixture.style.width = '800px';
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'long-dropdown',
				title: 'Long dropdown',
				items: [{
					type: 'dropdown',
					title: 'A very long dropdown title that would wrap to a second line',
					icon: '$(tools)',
					menu: { items: [{ command: 'test.ribbon.long', title: 'Run', icon: '$(play)' }] },
				}],
			}],
		})]);
		createPart();

		const items = fixture.querySelector<HTMLElement>('.ribbon-items')!;
		const dropdown = fixture.querySelector<HTMLElement>('.ribbon-dropdown-single')!;
		const footer = dropdown.querySelector<HTMLElement>('.ribbon-dropdown-footer')!;
		const label = footer.querySelector<HTMLElement>('.ribbon-item-label')!;
		assert.ok(footer.getBoundingClientRect().bottom <= items.getBoundingClientRect().bottom + 0.5, 'dropdown footer should stay inside the button row');
		assert.ok(label.getBoundingClientRect().height <= 16, 'dropdown label should stay on one line');
	});

	test('ignores unrelated context changes and refreshes affected contributions', () => {
		const contextKeyService = disposables.add(new ContextKeyService(new TestConfigurationService()));
		const visible = contextKeyService.createKey<boolean>('ribbon.testVisible', true);
		const unrelated = contextKeyService.createKey<boolean>('ribbon.unrelated', false);
		ribbonRegistry.setTabs([contribution({ when: 'ribbon.testVisible' })]);
		createPart(undefined, contextKeyService);

		const originalFileTab = tab(RibbonBuiltinTabId.File)!;
		unrelated.set(true);
		assert.strictEqual(tab(RibbonBuiltinTabId.File), originalFileTab);

		visible.set(false);
		assert.strictEqual(tab('test.ribbon.tab'), undefined);
	});

	test('updates light and dark icon paths when the color theme changes', () => {
		const themeService = new TestThemeService(new TestColorTheme({}, ColorScheme.DARK));
		ribbonRegistry.setTabs([contribution({
			groups: [{
				id: 'test',
				title: 'Test',
				items: [{
					command: 'test.ribbon.command',
					title: 'Test command',
					icon: { light: 'light.svg', dark: 'dark.svg' },
				}],
			}],
		})]);
		createPart(themeService);

		assert.match(fileIcon().style.getPropertyValue('--ribbon-icon-url').replaceAll('\\', ''), /dark\.svg/);
		themeService.setTheme(new TestColorTheme({}, ColorScheme.LIGHT));
		assert.match(fileIcon().style.getPropertyValue('--ribbon-icon-url').replaceAll('\\', ''), /light\.svg/);
	});

	test('reserves built-in tab identifiers', () => {
		assert.strictEqual(isReservedRibbonTabId(RibbonBuiltinTabId.File), true);
		assert.strictEqual(isReservedRibbonTabId(RibbonBuiltinTabId.View), true);
		assert.strictEqual(isReservedRibbonTabId(RibbonBuiltinTabId.Help), true);
		assert.strictEqual(isReservedRibbonTabId('test.ribbon.tab'), false);
	});

	ensureNoDisposablesAreLeakedInTestSuite();
});
