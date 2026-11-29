// 在工作台标题栏切换浅色、深色或系统主题，沿用宿主的主题设置。

import './media/titlebarThemeSwitcher.css';
import { DropdownMenuActionViewItem, IDropdownMenuActionViewItemOptions } from '../../../../base/browser/ui/dropdown/dropdownActionViewItem.js';
import { AnchorAlignment } from '../../../../base/browser/ui/contextview/contextview.js';
import { IAction, toAction } from '../../../../base/common/actions.js';
import { Event } from '../../../../base/common/event.js';
import { IDisposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { isDark } from '../../../../platform/theme/common/theme.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { ThemeSettingDefaults, ThemeSettings } from '../../../services/themes/common/workbenchThemeService.js';

export const TITLEBAR_THEME_SWITCHER = 'workbench.titlebar.themeSwitcher';

type ThemeMode = 'system' | 'light' | 'dark';

export class TitlebarThemeSwitcher extends DropdownMenuActionViewItem {
	constructor(
		action: IAction,
		options: IDropdownMenuActionViewItemOptions,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IThemeService private readonly themeService: IThemeService,
	) {
		super(action, { getActions: () => this.getThemeActions() }, contextMenuService, {
			...options,
			classNames: ['icon', 'codicon', 'titlebar-theme-icon', 'titlebar-theme-switcher'],
			anchorAlignmentProvider: () => AnchorAlignment.RIGHT,
			menuClassName: 'titlebar-theme-menu',
		});
	}

	protected override renderLabel(element: HTMLElement): IDisposable | null {
		const result = super.renderLabel(element);
		const updateMode = () => element.dataset.themeMode = this.mode;
		updateMode();
		this._register(Event.any(
			Event.filter(this.configurationService.onDidChangeConfiguration, event => event.affectsConfiguration(ThemeSettings.DETECT_COLOR_SCHEME)),
			this.themeService.onDidColorThemeChange,
		)(updateMode));
		return result;
	}

	private get mode(): ThemeMode {
		if (this.configurationService.getValue<boolean>(ThemeSettings.DETECT_COLOR_SCHEME)) {
			return 'system';
		}
		return isDark(this.themeService.getColorTheme().type) ? 'dark' : 'light';
	}

	private getThemeActions(): IAction[] {
		const currentMode = this.mode;
		const modes = [
			{ mode: 'system', label: localize('followSystem', "Follow System") },
			{ mode: 'light', label: localize('lightTheme', "Light") },
			{ mode: 'dark', label: localize('darkTheme', "Dark") },
		] as const;

		return modes.map(({ mode, label }) => toAction({
			id: `${TITLEBAR_THEME_SWITCHER}.${mode}`,
			label,
			checked: currentMode === mode,
			run: () => this.setMode(mode),
		}));
	}

	private async setMode(mode: ThemeMode): Promise<void> {
		if (mode !== 'system') {
			const theme = mode === 'dark' ? ThemeSettingDefaults.COLOR_THEME_DARK : ThemeSettingDefaults.COLOR_THEME_LIGHT;
			await this.configurationService.updateValue(ThemeSettings.COLOR_THEME, theme);
		}
		await this.configurationService.updateValue(ThemeSettings.DETECT_COLOR_SCHEME, mode === 'system');
	}
}
