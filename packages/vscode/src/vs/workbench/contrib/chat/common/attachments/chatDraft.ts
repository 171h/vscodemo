/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { parse } from '../../../../../base/common/marshalling.js';
import { IAgentsWindowDraft } from '../../../../../platform/window/common/window.js';
import { IChatRequestVariableEntry, isChatRequestVariableEntry } from './chatVariableEntries.js';

export interface IChatDraft {
	readonly inputText: string;
	readonly attachments: readonly IChatRequestVariableEntry[];
}

export function reviveChatDraft(draft: IAgentsWindowDraft): IChatDraft {
	const attachments: unknown = parse(draft.attachments);
	if (!Array.isArray(attachments) || !attachments.every(isChatRequestVariableEntry)) {
		throw new Error('Invalid chat draft attachments.');
	}
	return { inputText: draft.inputText, attachments: attachments.map(IChatRequestVariableEntry.fromExport) };
}
