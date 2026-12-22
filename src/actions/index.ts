import * as transitionIssue from './transitionIssue';
import * as comment from './comment';
import * as createIssue from './createIssue';
import * as assign from './assign';
import * as setDueDate from './setDueDate';
import * as linkIssues from './linkIssues';
import * as editPageSection from './editPageSection';
import * as createSprint from './createSprint';
import * as updateIssueSummary from './updateIssueSummary';

export type { ActionType } from './types';

export type StoredAction =
    | { type: 'transitionIssue'; inverse: transitionIssue.TransitionIssueInverse }
    | { type: 'comment'; inverse: comment.CommentInverse }
    | { type: 'createIssue'; inverse: createIssue.CreateIssueInverse }
    | { type: 'assign'; inverse: assign.AssignInverse }
    | { type: 'setDueDate'; inverse: setDueDate.SetDueDateInverse }
    | { type: 'linkIssues'; inverse: linkIssues.LinkIssuesInverse }
    | { type: 'editPageSection'; inverse: editPageSection.EditPageSectionInverse }
    | { type: 'createSprint'; inverse: createSprint.CreateSprintInverse }
    | { type: 'updateIssueSummary'; inverse: updateIssueSummary.UpdateIssueSummaryInverse };

export type ProposedAction =
    | { type: 'transitionIssue'; input: transitionIssue.TransitionIssueInput }
    | { type: 'comment'; input: comment.CommentInput }
    | { type: 'createIssue'; input: createIssue.CreateIssueInput }
    | { type: 'assign'; input: assign.AssignInput }
    | { type: 'setDueDate'; input: setDueDate.SetDueDateInput }
    | { type: 'linkIssues'; input: linkIssues.LinkIssuesInput }
    | { type: 'editPageSection'; input: editPageSection.EditPageSectionInput }
    | { type: 'createSprint'; input: createSprint.CreateSprintInput }
    | { type: 'updateIssueSummary'; input: updateIssueSummary.UpdateIssueSummaryInput };

// Phase 2.3's executor looks up the right module's execute()/invert() by
// action type (as stored in store/actionLog.ts) instead of switching on it
// itself - this is the only place that knows the full action-type -> module
// mapping.
export async function executeAction(action: ProposedAction): Promise<{ result?: unknown; inverse: unknown }> {
    switch (action.type) {
        case 'transitionIssue':
            return transitionIssue.execute(action.input);
        case 'comment':
            return comment.execute(action.input);
        case 'createIssue':
            return createIssue.execute(action.input);
        case 'assign':
            return assign.execute(action.input);
        case 'setDueDate':
            return setDueDate.execute(action.input);
        case 'linkIssues':
            return linkIssues.execute(action.input);
        case 'editPageSection':
            return editPageSection.execute(action.input);
        case 'createSprint':
            return createSprint.execute(action.input);
        case 'updateIssueSummary':
            return updateIssueSummary.execute(action.input);
    }
}

export async function invertAction(action: StoredAction): Promise<void> {
    switch (action.type) {
        case 'transitionIssue':
            return transitionIssue.invert(action.inverse);
        case 'comment':
            return comment.invert(action.inverse);
        case 'createIssue':
            return createIssue.invert(action.inverse);
        case 'assign':
            return assign.invert(action.inverse);
        case 'setDueDate':
            return setDueDate.invert(action.inverse);
        case 'linkIssues':
            return linkIssues.invert(action.inverse);
        case 'editPageSection':
            return editPageSection.invert(action.inverse);
        case 'createSprint':
            return createSprint.invert(action.inverse);
        case 'updateIssueSummary':
            return updateIssueSummary.invert(action.inverse);
    }
}
