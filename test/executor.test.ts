jest.mock('../src/store/settings', () => ({
    getSettings: jest.fn(),
}));
jest.mock('../src/store/actionLog', () => ({
    appendActionLogEntry: jest.fn(),
    getActionLog: jest.fn(),
    listPendingActions: jest.fn(),
}));
jest.mock('../src/actions/index', () => ({
    executeAction: jest.fn(),
    invertAction: jest.fn(),
}));

import { getSettings } from '../src/store/settings';
import { appendActionLogEntry, getActionLog, listPendingActions } from '../src/store/actionLog';
import { executeAction, invertAction } from '../src/actions/index';
import { propose, approve, reject, undo, listPending } from '../src/actions/executor';

const mockGetSettings = getSettings as jest.Mock;
const mockAppend = appendActionLogEntry as jest.Mock;
const mockGetLog = getActionLog as jest.Mock;
const mockListPendingActions = listPendingActions as jest.Mock;
const mockExecuteAction = executeAction as jest.Mock;
const mockInvertAction = invertAction as jest.Mock;

const twoSources = [
    { kind: 'issue' as const, id: 'MOBL-58', fetchedAt: '2026-12-20T09:00:00.000Z' },
    { kind: 'pull-request' as const, id: 'PR-1', fetchedAt: '2026-12-20T09:00:00.000Z' },
];

beforeEach(() => {
    mockGetSettings.mockReset().mockResolvedValue({ actionLevels: {}, protectedScope: [] });
    mockAppend.mockReset();
    mockGetLog.mockReset();
    mockExecuteAction.mockReset();
    mockInvertAction.mockReset();
    mockListPendingActions.mockReset();
});

describe('executor listPending', () => {
    it('groups pending actions by gate outcome', async () => {
        const proposeItem = { actionId: 'act-1', entry: { actionType: 'comment', status: 'proposed' as const, outcome: 'propose' as const, target: { kind: 'issue', id: 'MOBL-58' }, actor: 'work-sync', at: '2026-12-20T09:00:00.000Z' } };
        const escalateItem = { actionId: 'act-2', entry: { actionType: 'comment', status: 'proposed' as const, outcome: 'escalate' as const, target: { kind: 'issue', id: 'MOBL-19' }, actor: 'work-sync', at: '2026-12-20T09:00:00.000Z' } };
        mockListPendingActions.mockResolvedValue([proposeItem, escalateItem]);

        const queue = await listPending();

        expect(queue.propose).toEqual([proposeItem]);
        expect(queue.escalate).toEqual([escalateItem]);
    });
});

describe('executor propose', () => {
    it('logs rejected and never executes when the gate refuses', async () => {
        const result = await propose({
            action: { type: 'comment', input: { issueKey: 'MOBL-58', body: 'hi' } },
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-58' },
            sources: [],
            actor: 'work-sync',
        });

        expect(result.decision.outcome).toBe('refuse');
        expect(result.executed).toBe(false);
        expect(mockExecuteAction).not.toHaveBeenCalled();
        expect(mockAppend).toHaveBeenCalledWith(result.actionId, expect.objectContaining({ status: 'rejected' }));
    });

    it('logs proposed (not executed) with the default gate outcome', async () => {
        const action = { type: 'comment' as const, input: { issueKey: 'MOBL-58', body: 'hi' } };
        const result = await propose({
            action,
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-58' },
            sources: twoSources,
            actor: 'work-sync',
        });

        expect(result.decision.outcome).toBe('propose');
        expect(result.executed).toBe(false);
        expect(mockExecuteAction).not.toHaveBeenCalled();
        expect(mockAppend).toHaveBeenCalledWith(result.actionId, expect.objectContaining({ status: 'proposed', input: action.input }));
    });

    it('executes immediately and logs executed when the gate says auto', async () => {
        mockGetSettings.mockResolvedValue({ actionLevels: { comment: 'auto' }, protectedScope: [] });
        mockExecuteAction.mockResolvedValue({ result: { commentId: 'c1' }, inverse: { issueKey: 'MOBL-58', commentId: 'c1', postedBody: 'hi' } });

        const result = await propose({
            action: { type: 'comment', input: { issueKey: 'MOBL-58', body: 'hi' } },
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-58' },
            sources: twoSources,
            actor: 'work-sync',
        });

        expect(result.decision.outcome).toBe('auto');
        expect(result.executed).toBe(true);
        expect(result.result).toEqual({ commentId: 'c1' });
        expect(mockAppend).toHaveBeenCalledWith(result.actionId, expect.objectContaining({
            status: 'executed',
            input: { issueKey: 'MOBL-58', body: 'hi' },
            inverse: { issueKey: 'MOBL-58', commentId: 'c1', postedBody: 'hi' },
        }));
    });

    it('propagates a stale-state refusal from an auto-executed action without logging it as executed', async () => {
        mockGetSettings.mockResolvedValue({ actionLevels: { assign: 'auto' }, protectedScope: [] });
        mockExecuteAction.mockRejectedValue(new Error('assign(MOBL-58): current assignee has changed since the proposal was made - refusing to reassign stale state'));

        await expect(propose({
            action: { type: 'assign', input: { issueKey: 'MOBL-58', accountId: 'new-user', expectedPreviousAccountId: 'old-user' } },
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-58' },
            sources: twoSources,
            actor: 'work-sync',
        })).rejects.toThrow(/refusing to reassign stale state/);

        expect(mockAppend).not.toHaveBeenCalled();
    });

    it('escalates when the target matches the protected scope, even with auto configured', async () => {
        mockGetSettings.mockResolvedValue({ actionLevels: { comment: 'auto' }, protectedScope: ['billing'] });

        const result = await propose({
            action: { type: 'comment', input: { issueKey: 'MOBL-58', body: 'hi' } },
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-58' },
            sources: twoSources,
            actor: 'work-sync',
            matchedProtectedScope: 'billing',
        });

        expect(result.decision.outcome).toBe('escalate');
        expect(result.executed).toBe(false);
        expect(mockExecuteAction).not.toHaveBeenCalled();
    });

    it('auto-detects a protected-scope match from an exact target id, with no caller hint needed', async () => {
        mockGetSettings.mockResolvedValue({ actionLevels: { comment: 'auto' }, protectedScope: ['MOBL-58'] });

        const result = await propose({
            action: { type: 'comment', input: { issueKey: 'MOBL-58', body: 'hi' } },
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-58' },
            sources: twoSources,
            actor: 'work-sync',
        });

        expect(result.decision.outcome).toBe('escalate');
        expect(result.decision.reason).toContain('MOBL-58');
        expect(mockExecuteAction).not.toHaveBeenCalled();
    });

    it('does not match a different target id against the protected scope list', async () => {
        mockGetSettings.mockResolvedValue({ actionLevels: { comment: 'auto' }, protectedScope: ['MOBL-99'] });
        mockExecuteAction.mockResolvedValue({ result: {}, inverse: {} });

        const result = await propose({
            action: { type: 'comment', input: { issueKey: 'MOBL-58', body: 'hi' } },
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-58' },
            sources: twoSources,
            actor: 'work-sync',
        });

        expect(result.decision.outcome).toBe('auto');
        expect(result.executed).toBe(true);
    });

    it('shadow mode logs what an auto action would have done instead of executing it', async () => {
        mockGetSettings.mockResolvedValue({ actionLevels: { comment: 'auto' }, protectedScope: [], shadowMode: true });

        const result = await propose({
            action: { type: 'comment', input: { issueKey: 'MOBL-58', body: 'hi' } },
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-58' },
            sources: twoSources,
            actor: 'work-sync',
        });

        expect(result.decision.outcome).toBe('auto'); // the gate's own score is untouched - shadow mode only affects whether it runs
        expect(result.executed).toBe(false);
        expect(mockExecuteAction).not.toHaveBeenCalled();
        expect(mockAppend).toHaveBeenCalledWith(result.actionId, expect.objectContaining({
            status: 'proposed',
            reason: expect.stringContaining('shadow mode'),
        }));
    });

    it('shadow mode has no effect on an action that was already going to be proposed or escalated', async () => {
        mockGetSettings.mockResolvedValue({ actionLevels: {}, protectedScope: [], shadowMode: true });

        const result = await propose({
            action: { type: 'comment', input: { issueKey: 'MOBL-58', body: 'hi' } },
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-58' },
            sources: twoSources,
            actor: 'work-sync',
        });

        expect(result.decision.outcome).toBe('propose');
        expect(mockAppend).toHaveBeenCalledWith(result.actionId, expect.objectContaining({
            reason: expect.not.stringContaining('shadow mode'),
        }));
    });
});

describe('executor approve/reject', () => {
    const proposedEntry = {
        actionType: 'comment',
        status: 'proposed' as const,
        target: { kind: 'issue', id: 'MOBL-58' },
        input: { issueKey: 'MOBL-58', body: 'hi' },
        actor: 'work-sync',
        at: '2026-12-20T09:00:00.000Z',
    };

    it('approve replays the stored input and logs executed', async () => {
        mockGetLog.mockResolvedValue([proposedEntry]);
        mockExecuteAction.mockResolvedValue({ result: { commentId: 'c1' }, inverse: { issueKey: 'MOBL-58', commentId: 'c1', postedBody: 'hi' } });

        const { result } = await approve('act-1', 'jwambui');

        expect(mockExecuteAction).toHaveBeenCalledWith({ type: 'comment', input: proposedEntry.input });
        expect(result).toEqual({ commentId: 'c1' });
        expect(mockAppend).toHaveBeenCalledWith('act-1', expect.objectContaining({
            status: 'executed',
            actor: 'jwambui',
            input: { issueKey: 'MOBL-58', body: 'hi' },
        }));
    });

    it('approve throws when the latest entry is not proposed', async () => {
        mockGetLog.mockResolvedValue([{ ...proposedEntry, status: 'executed' }]);
        await expect(approve('act-1', 'jwambui')).rejects.toThrow(/expected "proposed"/);
        expect(mockExecuteAction).not.toHaveBeenCalled();
    });

    it('reject logs rejected without executing', async () => {
        mockGetLog.mockResolvedValue([proposedEntry]);
        await reject('act-1', 'jwambui');
        expect(mockExecuteAction).not.toHaveBeenCalled();
        expect(mockAppend).toHaveBeenCalledWith('act-1', expect.objectContaining({ status: 'rejected', actor: 'jwambui' }));
    });

    it('reject throws when the latest entry is not proposed', async () => {
        mockGetLog.mockResolvedValue([{ ...proposedEntry, status: 'rejected' }]);
        await expect(reject('act-1', 'jwambui')).rejects.toThrow(/expected "proposed"/);
    });

    it('approve logs the recreated issue key as the target when transitionIssue recreated its issue under a new key', async () => {
        const transitionEntry = {
            actionType: 'transitionIssue',
            status: 'proposed' as const,
            target: { kind: 'issue', id: 'MOBL-100' },
            input: { issueKey: 'MOBL-100', transitionId: '31', targetStatusName: 'Done' },
            actor: 'vcs-webhook-github',
            at: '2026-12-20T09:00:00.000Z',
        };
        mockGetLog.mockResolvedValue([transitionEntry]);
        mockExecuteAction.mockResolvedValue({
            result: undefined,
            inverse: { issueKey: 'MOBL-105', previousStatusName: 'To Do', newStatusName: 'Done' },
        });

        await approve('act-1', 'jwambui');

        expect(mockAppend).toHaveBeenCalledWith('act-1', expect.objectContaining({
            status: 'executed',
            target: { kind: 'issue', id: 'MOBL-105' },
        }));
    });
});

describe('executor undo', () => {
    const executedEntry = {
        actionType: 'comment',
        status: 'executed' as const,
        target: { kind: 'issue', id: 'MOBL-58' },
        inverse: { issueKey: 'MOBL-58', commentId: 'c1', postedBody: 'hi' },
        actor: 'work-sync',
        at: '2026-12-20T09:00:00.000Z',
    };

    it('undo dispatches invertAction with the stored inverse and logs undone', async () => {
        mockGetLog.mockResolvedValue([executedEntry]);
        await undo('act-1', 'jwambui');
        expect(mockInvertAction).toHaveBeenCalledWith({ type: 'comment', inverse: executedEntry.inverse });
        expect(mockAppend).toHaveBeenCalledWith('act-1', expect.objectContaining({ status: 'undone', actor: 'jwambui' }));
    });

    it('undo throws when the latest entry is not executed', async () => {
        mockGetLog.mockResolvedValue([{ ...executedEntry, status: 'undone' }]);
        await expect(undo('act-1', 'jwambui')).rejects.toThrow(/expected "executed"/);
        expect(mockInvertAction).not.toHaveBeenCalled();
    });

    it('propagates the underlying staleness refusal from invertAction without logging undone', async () => {
        mockGetLog.mockResolvedValue([executedEntry]);
        mockInvertAction.mockRejectedValue(new Error('comment undo: comment c1 on MOBL-58 has changed since it was posted - refusing to delete'));

        await expect(undo('act-1', 'jwambui')).rejects.toThrow(/has changed since it was posted/);
        expect(mockAppend).not.toHaveBeenCalled();
    });

    it('throws when there is no log entry for the actionId', async () => {
        mockGetLog.mockResolvedValue([]);
        await expect(undo('unknown-id', 'jwambui')).rejects.toThrow(/no action log entry found/);
    });
});
