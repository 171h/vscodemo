/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isCancellationError } from '../../../../../base/common/errors.js';
import { MarkdownString } from '../../../../../base/common/htmlContent.js';
import { Disposable, DisposableStore, IDisposable } from '../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../base/common/map.js';
import { isEqual } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize2 } from '../../../../../nls.js';
import { Categories } from '../../../../../platform/action/common/actionCommonCategories.js';
import { Action2 } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { logExperimentTrigger } from '../../../../../platform/telemetry/common/experimentTrigger.js';
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../../platform/workspace/common/workspace.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IWorkbenchAssignmentService } from '../../../../services/assignment/common/assignmentService.js';
import { CopilotHarnessIntroductionButtonVariant, copilotHarnessIntroductionButtonVariants, CopilotHarnessIntroductionCopyVariant, copilotHarnessIntroductionCopyVariants, copilotHarnessIntroductionFeedbackCommandId, copilotHarnessIntroductionLearnMoreCommandId, getCopilotHarnessIntroductionContent } from '../../browser/agentSessions/copilotHarnessIntroduction.js';
import { IChatWidget, IChatWidgetService, isIChatResourceViewContext } from '../../browser/chat.js';
import { isNewConversation } from '../../browser/widget/input/chatInputModelUtils.js';
import { ChatInputNotificationSeverity, IChatInputNotificationService } from '../../browser/widget/input/chatInputNotificationService.js';
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
import { getChatSessionTelemetryContext } from '../../common/chatService/chatServiceTelemetry.js';
import { ChatAgentLocation, ChatConfiguration, CHAT_IN_EDITOR_PRECONDITION, CopilotHarnessIntroductionMode, getCopilotHarnessIntroductionMode } from '../../common/constants.js';
import { IChatSessionsService, isAgentHostTarget, SessionType } from '../../common/chatSessionsService.js';
import { getChatSessionType } from '../../common/model/chatUri.js';
import { IAgentHostEditorActivityService } from './agentHostEditorActivity.js';

const COPILOT_HARNESS_INTRODUCTION_IGNORED_STORAGE_KEY = 'chat.agentsParallelWork.copilotHarnessIntroductionIgnored';

function isChatWidget(widget: IChatWidget | undefined): widget is IChatWidget {
	const viewModel = widget?.viewModel;
	return !!widget && !!viewModel
		&& widget.location === ChatAgentLocation.Chat
		&& !(isIChatResourceViewContext(widget.viewContext) && (widget.viewContext.isQuickChat || widget.viewContext.isInlineChat));
}

function isDraftWidget(widget: IChatWidget | undefined): widget is IChatWidget {
	const viewModel = widget?.viewModel;
	return isChatWidget(widget) && !!viewModel
		&& isNewConversation(viewModel.sessionResource, viewModel.model.hasRequests === false);
}

function isAgentHostChatWidget(widget: IChatWidget | undefined): widget is IChatWidget {
	const resource = widget?.viewModel?.sessionResource;
	return !!resource && isChatWidget(widget) && isAgentHostTarget(getChatSessionType(resource));
}

function isAgentHostDraftWidget(widget: IChatWidget | undefined): widget is IChatWidget {
	const resource = widget?.viewModel?.sessionResource;
	return !!resource && isDraftWidget(widget) && isAgentHostTarget(getChatSessionType(resource));
}

function isCopilotHarnessSessionType(chatSessionsService: IChatSessionsService, sessionType: string): boolean {
	return sessionType === SessionType.AgentHostCopilot
		|| chatSessionsService.getChatSessionContribution(sessionType)?.agentHostProviderId === SessionType.CopilotCLI;
}

export class ResetCopilotHarnessIntroductionAction extends Action2 {
	static readonly ID = 'workbench.action.chat.resetCopilotHarnessIntroduction';

	constructor() {
		super({
			id: ResetCopilotHarnessIntroductionAction.ID,
			title: localize2('chat.resetCopilotHarnessIntroduction', "Reset Copilot Harness Introduction"),
			category: Categories.Developer,
			f1: true,
			precondition: ChatContextKeys.enabled,
		});
	}

	override run(accessor: ServicesAccessor): void {
		accessor.get(IStorageService).remove(COPILOT_HARNESS_INTRODUCTION_IGNORED_STORAGE_KEY, StorageScope.APPLICATION);
	}
}

function registerChatTreatments<T extends string | number | boolean = string>(
	treatments: readonly string[],
	logPrefix: string,
	onChange: (values: readonly (T | undefined)[]) => void,
	assignmentService: IWorkbenchAssignmentService,
	logService: ILogService,
	isValid: (value: T, name: string) => boolean = value => typeof value === 'string' && value.trim().length > 0,
): IDisposable {
	const store = new DisposableStore();
	let treatmentRequest = 0;
	let hasResolved = false;
	const getTreatmentValue = (name: string, value: T | undefined): T | undefined => {
		if (value === undefined || isValid(value, name)) {
			return value;
		}
		logService.warn(`[${logPrefix}] Ignoring invalid ${name} treatment`);
		return undefined;
	};
	const update = async (): Promise<void> => {
		const request = ++treatmentRequest;
		let values: (T | undefined)[];
		try {
			values = await Promise.all(treatments.map(name => assignmentService.getTreatment<T>(name)));
		} catch (error) {
			if (store.isDisposed || request !== treatmentRequest) {
				return;
			}
			if (!isCancellationError(error)) {
				logService.warn(`[${logPrefix}] Failed to resolve treatments`, error);
			}
			if (hasResolved) {
				return;
			}
			values = treatments.map(() => undefined);
		}
		if (store.isDisposed || request !== treatmentRequest) {
			return;
		}
		hasResolved = true;
		onChange(values.map((value, index) => getTreatmentValue(treatments[index], value)));
	};
	store.add(assignmentService.onDidRefetchAssignments(() => void update()));
	void update();
	return store;
}

type CopilotHarnessIntroductionLifecycleEvent = {
	stage: 'opportunity' | 'shown' | 'materialized';
	mode: CopilotHarnessIntroductionMode;
	chatSessionId: string;
	sessionType: string;
	harness: string | undefined;
	committedChatSessionId?: string;
};

type CopilotHarnessIntroductionLifecycleClassification = {
	stage: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Whether an eligible Copilot harness introduction opportunity was observed or the introduction was actually shown.' };
	mode: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The effective Copilot harness introduction experiment mode.' };
	chatSessionId: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The random identifier of the eligible chat session.' };
	sessionType: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The telemetry-safe chat session type.' };
	harness: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The underlying Agent Host harness, when applicable.' };
	committedChatSessionId?: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The random identifier assigned when an untitled opportunity materializes, used to join later request telemetry.' };
	owner: 'justschen';
	comment: 'Tracks eligible opportunities and actual exposure for the Copilot harness introduction experiment.';
};

export class CopilotHarnessIntroductionContribution extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.copilotHarnessIntroduction';
	private static readonly NOTIFICATION_ID = 'chat.agentsParallelWork';
	private static readonly COPY_TREATMENT = 'chatCopilotHarnessIntroductionCopy';
	private static readonly BUTTONS_TREATMENT = 'chatCopilotHarnessIntroductionButtons';

	private readonly eligibleWidgets = new Set<IChatWidget>();
	private readonly recentWidgets = new Set<IChatWidget>();
	private readonly shownModes = new Map<IChatWidget, Set<CopilotHarnessIntroductionMode>>();
	private readonly opportunities = new ResourceMap<CopilotHarnessIntroductionMode>();
	private copy: CopilotHarnessIntroductionCopyVariant = 'current';
	private buttons: CopilotHarnessIntroductionButtonVariant = 'dismiss';
	private treatmentsReady = false;
	private updating = false;
	private posted: { widget: IChatWidget; resource: URI; inputUri: URI; mode: CopilotHarnessIntroductionMode; copy: CopilotHarnessIntroductionCopyVariant; buttons: CopilotHarnessIntroductionButtonVariant } | undefined;

	constructor(
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
		@IChatSessionsService private readonly chatSessionsService: IChatSessionsService,
		@IChatInputNotificationService private readonly notificationService: IChatInputNotificationService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IOpenerService openerService: IOpenerService,
		@IStorageService private readonly storageService: IStorageService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@ITelemetryService private readonly telemetryService: ITelemetryService,
		@IWorkbenchAssignmentService assignmentService: IWorkbenchAssignmentService,
		@ILogService private readonly logService: ILogService,
		@IAgentHostEditorActivityService private readonly editorActivity: IAgentHostEditorActivityService,
	) {
		super();
		this._register(CommandsRegistry.registerCommand(copilotHarnessIntroductionLearnMoreCommandId, (_accessor, inputUri: URI, resource: URI) => {
			if (this.isCurrent(inputUri, resource)) {
				return openerService.open('https://aka.ms/vscode-copilot-harness', { openExternal: true });
			}
			return undefined;
		}));
		this._register(CommandsRegistry.registerCommand(copilotHarnessIntroductionFeedbackCommandId, (_accessor, inputUri: URI, resource: URI, helpful: boolean) => {
			if (typeof helpful === 'boolean' && this.isCurrent(inputUri, resource)) {
				this.ignore();
			}
		}));
		this._register(chatWidgetService.onDidChangeFocusedSession(() => this.onSessionChanged()));
		this._register(chatWidgetService.onDidAddWidget(() => this.onSessionChanged()));
		this._register(chatWidgetService.onDidChangeWidgetVisibility(() => this.update()));
		this._register(chatWidgetService.onDidRemoveWidget(widget => {
			this.eligibleWidgets.delete(widget);
			this.recentWidgets.delete(widget);
			this.shownModes.delete(widget);
			this.update();
		}));
		this._register(chatSessionsService.onDidCommitSession(({ original, committed }) => {
			const mode = this.opportunities.get(original);
			if (mode !== undefined && !this._store.isDisposed) {
				this.telemetryService.publicLog2<CopilotHarnessIntroductionLifecycleEvent, CopilotHarnessIntroductionLifecycleClassification>('copilotHarnessIntroductionLifecycle', {
					stage: 'materialized', mode, ...getChatSessionTelemetryContext(original),
					committedChatSessionId: getChatSessionTelemetryContext(committed).chatSessionId,
				});
				this.opportunities.set(committed, mode);
			}
		}));
		this._register(contextKeyService.onDidChangeContext(() => this.update()));
		this._register(workspaceContextService.onDidChangeWorkbenchState(() => this.update()));
		this._register(storageService.onDidChangeValue(StorageScope.APPLICATION, COPILOT_HARNESS_INTRODUCTION_IGNORED_STORAGE_KEY, this._store)(() => {
			if (!this.ignored) {
				this.shownModes.clear();
			}
			this.update();
		}));
		this._register(configurationService.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration(ChatConfiguration.CopilotHarnessIntroductionMode)) {
				this.update();
			}
		}));
		this._register(registerChatTreatments(
			[CopilotHarnessIntroductionContribution.COPY_TREATMENT, CopilotHarnessIntroductionContribution.BUTTONS_TREATMENT],
			'CopilotHarnessIntroduction',
			([copy, buttons]) => {
				const copyVariant = copilotHarnessIntroductionCopyVariants.find(variant => variant === copy);
				const buttonVariant = copilotHarnessIntroductionButtonVariants.find(variant => variant === buttons);
				if (copy !== undefined && !copyVariant) {
					logService.warn(`[CopilotHarnessIntroduction] Ignoring invalid ${CopilotHarnessIntroductionContribution.COPY_TREATMENT} treatment`);
				}
				if (buttons !== undefined && !buttonVariant) {
					logService.warn(`[CopilotHarnessIntroduction] Ignoring invalid ${CopilotHarnessIntroductionContribution.BUTTONS_TREATMENT} treatment`);
				}
				this.copy = copyVariant ?? 'current';
				this.buttons = buttonVariant ?? 'dismiss';
				this.treatmentsReady = true;
				this.update();
			},
			assignmentService, logService,
		));
		this.onSessionChanged();
	}

	private get ignored(): boolean {
		return this.storageService.getBoolean(COPILOT_HARNESS_INTRODUCTION_IGNORED_STORAGE_KEY, StorageScope.APPLICATION, false);
	}

	private ignore(): void {
		this.storageService.store(COPILOT_HARNESS_INTRODUCTION_IGNORED_STORAGE_KEY, true, StorageScope.APPLICATION, StorageTarget.USER);
		this.update();
	}

	private onSessionChanged(): void {
		const widget = this.chatWidgetService.lastFocusedWidget;
		if (widget) {
			this.recentWidgets.delete(widget);
			this.recentWidgets.add(widget);
		}
		if (isAgentHostDraftWidget(widget)) {
			const resource = widget.viewModel!.sessionResource;
			if (isCopilotHarnessSessionType(this.chatSessionsService, getChatSessionType(resource)) && !this.eligibleWidgets.has(widget)) {
				this.eligibleWidgets.add(widget);
				if (!this.ignored) {
					const mode = getCopilotHarnessIntroductionMode(this.configurationService);
					this.opportunities.set(resource, mode);
					this.logLifecycle('opportunity', widget, resource, mode);
				}
			}
		}
		this.update();
	}

	private isEligible(widget: IChatWidget): boolean {
		const resource = isAgentHostChatWidget(widget) ? widget.viewModel?.sessionResource : undefined;
		return !!resource && widget.visible && this.treatmentsReady && !this.ignored && this.eligibleWidgets.has(widget)
			&& getCopilotHarnessIntroductionMode(this.configurationService) !== CopilotHarnessIntroductionMode.Off
			&& isCopilotHarnessSessionType(this.chatSessionsService, getChatSessionType(resource))
			&& !(getChatSessionType(resource) === SessionType.AgentHostCopilot && this.workspaceContextService.getWorkbenchState() === WorkbenchState.EMPTY)
			&& widget.scopedContextKeyService.contextMatchesRules(ContextKeyExpr.and(CHAT_IN_EDITOR_PRECONDITION, ChatContextKeys.enabled));
	}

	private isCurrent(inputUri: URI, resource: URI): boolean {
		const posted = this.posted;
		return !!posted && this.isEligible(posted.widget) && isEqual(posted.inputUri, inputUri)
			&& isEqual(posted.resource, resource) && isEqual(posted.widget.viewModel?.sessionResource, resource);
	}

	private update(): void {
		if (this.updating || this._store.isDisposed) {
			return;
		}
		this.updating = true;
		try {
			const widgets = this.chatWidgetService.getAllWidgets();
			const focused = this.chatWidgetService.lastFocusedWidget;
			const widget = focused && widgets.includes(focused) && focused.visible
				? this.isEligible(focused) ? focused : undefined
				: [...this.recentWidgets].reverse().find(widget => widgets.includes(widget) && this.isEligible(widget));
			const resource = widget?.viewModel?.sessionResource;
			const inputUri = widget?.inputPart.inputUri;
			if (!widget || !resource || !inputUri) {
				this.posted = undefined;
				this.notificationService.deleteNotification(CopilotHarnessIntroductionContribution.NOTIFICATION_ID);
				return;
			}
			const mode = getCopilotHarnessIntroductionMode(this.configurationService);
			if (this.posted?.widget === widget && isEqual(this.posted.resource, resource) && isEqual(this.posted.inputUri, inputUri)
				&& this.posted.mode === mode && this.posted.copy === this.copy && this.posted.buttons === this.buttons) {
				return;
			}
			const previous = this.posted;
			const posted = { widget, resource, inputUri, mode, copy: this.copy, buttons: this.buttons };
			this.posted = posted;
			if (previous && (previous.widget !== widget || !isEqual(previous.inputUri, inputUri))) {
				this.notificationService.refresh();
			}
			const content = getCopilotHarnessIntroductionContent(this.copy, this.buttons);
			let shown = false;
			this.notificationService.setNotification({
				id: CopilotHarnessIntroductionContribution.NOTIFICATION_ID,
				inputUri,
				telemetryId: `copilotHarnessIntroduction.${mode}`,
				severity: ChatInputNotificationSeverity.Info,
				message: content.title,
				description: new MarkdownString(content.description),
				sessionResources: [resource],
				when: context => this.posted === posted && !context.isTransientChat && (mode === CopilotHarnessIntroductionMode.NewSession || context.sessionStarted),
				dismissible: content.dismissible,
				onDismiss: content.dismissible ? () => this.ignore() : undefined,
				onDidShow: () => {
					if (shown || this._store.isDisposed) {
						return;
					}
					shown = true;
					this.logLifecycle('shown', widget, resource, mode);
					void this.editorActivity.recordCopilotHarnessIntroductionShown()
						.catch(error => this.logService.error('[CopilotHarnessIntroduction] Failed to record impression', error));
				},
				autoDismissOnMessage: false,
				actions: content.actions.map(action => ({ ...action, commandArgs: [inputUri, resource, ...(action.commandArgs ?? [])] })),
			});
		} finally {
			this.updating = false;
		}
	}

	private logLifecycle(stage: 'opportunity' | 'shown', widget: IChatWidget, resource: URI, mode: CopilotHarnessIntroductionMode): void {
		if (this._store.isDisposed) {
			return;
		}
		if (stage === 'shown') {
			logExperimentTrigger(this.telemetryService, CopilotHarnessIntroductionContribution.COPY_TREATMENT);
			logExperimentTrigger(this.telemetryService, CopilotHarnessIntroductionContribution.BUTTONS_TREATMENT);
			let shown = this.shownModes.get(widget);
			if (!shown) {
				shown = new Set();
				this.shownModes.set(widget, shown);
			}
			if (shown.has(mode)) {
				return;
			}
			shown.add(mode);
		}
		this.telemetryService.publicLog2<CopilotHarnessIntroductionLifecycleEvent, CopilotHarnessIntroductionLifecycleClassification>('copilotHarnessIntroductionLifecycle', {
			stage, mode, ...getChatSessionTelemetryContext(resource),
		});
	}

	override dispose(): void {
		super.dispose();
		this.posted = undefined;
		this.eligibleWidgets.clear();
		this.recentWidgets.clear();
		this.shownModes.clear();
		this.opportunities.clear();
		this.notificationService.deleteNotification(CopilotHarnessIntroductionContribution.NOTIFICATION_ID);
	}
}
