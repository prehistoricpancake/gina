jest.mock('@forge/api', () => ({
    __esModule: true,
    default: { asApp: jest.fn() },
    route: (strings: TemplateStringsArray, ...values: unknown[]) =>
        strings.reduce((acc, s, i) => acc + s + (values[i] ?? ''), ''),
}));
jest.mock('../src/context/confluence', () => ({
    getPage: jest.fn(),
}));
jest.mock('@forge/kvs', () => ({
    kvs: { get: jest.fn() },
}));

import api from '@forge/api';
import { getPage } from '../src/context/confluence';
import * as transitionIssue from '../src/actions/transitionIssue';
import * as comment from '../src/actions/comment';
import * as createIssue from '../src/actions/createIssue';
import * as assign from '../src/actions/assign';
import * as setDueDate from '../src/actions/setDueDate';
import * as updateIssueSummary from '../src/actions/updateIssueSummary';
import * as linkIssues from '../src/actions/linkIssues';
import * as editPageSection from '../src/actions/editPageSection';
import * as createSprint from '../src/actions/createSprint';
import { invertAction, executeAction } from '../src/actions/index';

const mockRequestJira = jest.fn();
const mockRequestConfluence = jest.fn();
const mockAsApp = api.asApp as jest.Mock;
const mockGetPage = getPage as jest.Mock;

function jsonResponse(status: number, body: unknown) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
}

beforeEach(() => {
    mockRequestJira.mockReset();
    mockRequestConfluence.mockReset();
    mockAsApp.mockReset().mockReturnValue({ requestJira: mockRequestJira, requestConfluence: mockRequestConfluence });
    mockGetPage.mockReset();
});

describe('actions/transitionIssue', () => {
    it('reads the current status, transitions, re-reads the new status, and returns both as the inverse', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'In Progress' } } }))
            .mockResolvedValueOnce(jsonResponse(204, {}))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'Done' } } }));

        const { inverse } = await transitionIssue.execute({ issueKey: 'MOBL-58', transitionId: '31' });

        expect(inverse).toEqual({ issueKey: 'MOBL-58', previousStatusName: 'In Progress', newStatusName: 'Done' });
        expect(mockRequestJira).toHaveBeenNthCalledWith(2, expect.stringContaining('MOBL-58/transitions'), expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ transition: { id: '31' } }),
        }));
    });

    it('refuses to transition when the current status no longer matches what the proposal expected', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'Blocked' } } }));

        await expect(transitionIssue.execute({ issueKey: 'MOBL-58', transitionId: '31', expectedCurrentStatusName: 'In Progress' }))
            .rejects.toThrow(/expected "In Progress"/);
        expect(mockRequestJira).toHaveBeenCalledTimes(1);
    });

    it('invert finds the matching back-transition and applies it', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'Done' } } })) // staleness check
            .mockResolvedValueOnce(jsonResponse(200, { transitions: [{ id: '11', to: { name: 'To Do' } }, { id: '12', to: { name: 'Done' } }] }))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'Done' } } })) // inside execute()
            .mockResolvedValueOnce(jsonResponse(204, {}))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'To Do' } } }));

        await transitionIssue.invert({ issueKey: 'MOBL-58', previousStatusName: 'To Do', newStatusName: 'Done' });

        expect(mockRequestJira).toHaveBeenNthCalledWith(4, expect.stringContaining('MOBL-58/transitions'), expect.objectContaining({
            body: JSON.stringify({ transition: { id: '11' } }),
        }));
    });

    it('invert refuses when the issue has moved on since the write', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'Blocked' } } }));

        await expect(transitionIssue.invert({ issueKey: 'MOBL-58', previousStatusName: 'To Do', newStatusName: 'Done' }))
            .rejects.toThrow(/has changed since the write/);
        expect(mockRequestJira).toHaveBeenCalledTimes(1);
    });

    it('invert throws when no transition leads back to the previous status', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'Done' } } }))
            .mockResolvedValueOnce(jsonResponse(200, { transitions: [{ id: '12', to: { name: 'Done' } }] }));

        await expect(transitionIssue.invert({ issueKey: 'MOBL-58', previousStatusName: 'To Do', newStatusName: 'Done' }))
            .rejects.toThrow(/no transition from the current status back to "To Do"/);
    });

    it('recreates the issue under a new key when it was never created, and leaves it at its default status with no target given', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(404, {})) // initial status check: gone
            .mockResolvedValueOnce(jsonResponse(200, { issueTypes: [{ id: '10001', name: 'Task', subtask: false }] })) // pickDefaultIssueTypeId
            .mockResolvedValueOnce(jsonResponse(201, { key: 'MOBL-105' })) // create
            .mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'To Do' } } })) // getStatusName(new key) - previousStatusName
            .mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'To Do' } } })); // getStatusName(new key) - newStatusName

        const { inverse } = await transitionIssue.execute({ issueKey: 'MOBL-100', transitionId: '31' });

        expect(inverse).toEqual({ issueKey: 'MOBL-105', previousStatusName: 'To Do', newStatusName: 'To Do' });
        expect(mockRequestJira).toHaveBeenNthCalledWith(3, '/rest/api/3/issue', expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({
                fields: { project: { key: 'MOBL' }, issuetype: { id: '10001' }, summary: 'Recreated: MOBL-100 was referenced but never created' },
            }),
        }));
    });

    it('recreates the issue and moves it to the proposal\'s target status when one was given', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(404, {})) // initial status check: gone
            .mockResolvedValueOnce(jsonResponse(200, { issueTypes: [{ id: '10001', name: 'Task', subtask: false }] })) // pickDefaultIssueTypeId
            .mockResolvedValueOnce(jsonResponse(201, { key: 'MOBL-105' })) // create
            .mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'To Do' } } })) // getStatusName(new key) before moving
            .mockResolvedValueOnce(jsonResponse(200, { transitions: [{ id: '31', to: { name: 'Done' } }] })) // getTransitions(new key)
            .mockResolvedValueOnce(jsonResponse(204, {})) // the transition itself
            .mockResolvedValueOnce(jsonResponse(200, { fields: { status: { name: 'Done' } } })); // getStatusName(new key) after moving

        const { inverse } = await transitionIssue.execute({ issueKey: 'MOBL-100', transitionId: '31', targetStatusName: 'Done' });

        expect(inverse).toEqual({ issueKey: 'MOBL-105', previousStatusName: 'To Do', newStatusName: 'Done' });
        expect(mockRequestJira).toHaveBeenNthCalledWith(6, expect.stringContaining('MOBL-105/transitions'), expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ transition: { id: '31' } }),
        }));
    });

    it('throws rather than recreate when the project has no issue type to create with', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(404, {}))
            .mockResolvedValueOnce(jsonResponse(200, { issueTypes: [] }));

        await expect(transitionIssue.execute({ issueKey: 'MOBL-100', transitionId: '31' }))
            .rejects.toThrow(/no issue type could be found to recreate it/);
    });
});

describe('actions/comment', () => {
    it('adds a comment and returns its id and body as the inverse', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(201, { id: 'c1' }));

        const { result, inverse } = await comment.execute({ issueKey: 'MOBL-58', body: 'Looks done to me' });

        expect(result).toEqual({ commentId: 'c1' });
        expect(inverse).toEqual({ issueKey: 'MOBL-58', commentId: 'c1', postedBody: 'Looks done to me' });
    });

    it('prepends an @ mention node and still tracks the plain message text as postedBody', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(201, { id: 'c1' }));

        const { inverse } = await comment.execute({
            issueKey: 'MOBL-58',
            body: 'this is overdue - any update?',
            mention: { accountId: 'acc-1', text: 'Jamie' },
        });

        const sentBody = JSON.parse((mockRequestJira.mock.calls[0][1] as any).body).body;
        expect(sentBody.content[0].content[0]).toEqual({ type: 'mention', attrs: { id: 'acc-1', text: 'Jamie' } });
        expect(sentBody.content[0].content[1]).toEqual({ type: 'text', text: ' this is overdue - any update?' });
        expect(inverse.postedBody).toBe('this is overdue - any update?');
    });

    it('invert finds the plain text correctly on a mentioned comment too', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, {
                body: { content: [{ content: [{ type: 'mention', attrs: { id: 'acc-1', text: 'Jamie' } }, { type: 'text', text: ' this is overdue - any update?' }] }] },
            }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        await comment.invert({ issueKey: 'MOBL-58', commentId: 'c1', postedBody: 'this is overdue - any update?' });

        expect(mockRequestJira).toHaveBeenNthCalledWith(2, expect.stringContaining('comment/c1'), { method: 'DELETE' });
    });

    it('invert deletes the comment when its body is unchanged', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { body: { content: [{ content: [{ text: 'Looks done to me' }] }] } }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        await comment.invert({ issueKey: 'MOBL-58', commentId: 'c1', postedBody: 'Looks done to me' });

        expect(mockRequestJira).toHaveBeenNthCalledWith(2, expect.stringContaining('comment/c1'), { method: 'DELETE' });
    });

    it('invert tolerates an already-deleted comment', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(404, {}));
        await expect(comment.invert({ issueKey: 'MOBL-58', commentId: 'c1', postedBody: 'Looks done to me' })).resolves.toBeUndefined();
        expect(mockRequestJira).toHaveBeenCalledTimes(1);
    });

    it('invert refuses to delete a comment someone has since edited', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { body: { content: [{ content: [{ text: 'Edited by a human' }] }] } }));

        await expect(comment.invert({ issueKey: 'MOBL-58', commentId: 'c1', postedBody: 'Looks done to me' }))
            .rejects.toThrow(/has changed since it was posted/);
        expect(mockRequestJira).toHaveBeenCalledTimes(1);
    });
});

describe('actions/createIssue', () => {
    it('creates an issue, confirms it, and returns its updated timestamp as the inverse', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(201, { key: 'MOBL-99' }))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { updated: '2026-12-20T10:00:00.000+0000' } }))
            .mockResolvedValueOnce(jsonResponse(200, { values: [] })); // getBoardsForProject: no board

        const { result, inverse } = await createIssue.execute({
            projectKey: 'MOBL',
            issueTypeId: '10001',
            summary: 'Follow up on spike',
            description: 'Found during S2',
        });

        expect(result).toEqual({ issueKey: 'MOBL-99', sprintName: null });
        expect(inverse).toEqual({ issueKey: 'MOBL-99', updatedTimestamp: '2026-12-20T10:00:00.000+0000' });
        const [, options] = mockRequestJira.mock.calls[0];
        const sentBody = JSON.parse(options.body);
        expect(sentBody.fields.project).toEqual({ key: 'MOBL' });
        expect(sentBody.fields.description.content[0].content[0].text).toBe('Found during S2');
    });

    it('adds the new issue to the active sprint when the project has one, so it shows up on the board', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(201, { key: 'MOBL-100' }))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { updated: '2026-12-20T10:00:00.000+0000' } }))
            .mockResolvedValueOnce(jsonResponse(200, { values: [{ id: 7, name: 'MOBL board', type: 'scrum' }] }))
            .mockResolvedValueOnce(jsonResponse(200, { values: [{ id: 55, name: 'Sprint 5' }] }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        const { result } = await createIssue.execute({
            projectKey: 'MOBL', issueTypeId: '10001', summary: 'New task',
        });

        expect(result).toEqual({ issueKey: 'MOBL-100', sprintName: 'Sprint 5' });
        const [addUrl, addOptions] = mockRequestJira.mock.calls[4];
        expect(addUrl).toContain('/rest/agile/1.0/sprint/55/issue');
        expect(JSON.parse(addOptions.body)).toEqual({ issues: ['MOBL-100'] });
    });

    it('falls back to the backlog (sprintName: null) without failing the whole creation if the sprint lookup errors', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(201, { key: 'MOBL-101' }))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { updated: '2026-12-20T10:00:00.000+0000' } }))
            .mockResolvedValueOnce(jsonResponse(500, {}));

        const { result } = await createIssue.execute({
            projectKey: 'MOBL', issueTypeId: '10001', summary: 'New task',
        });

        expect(result).toEqual({ issueKey: 'MOBL-101', sprintName: null });
    });

    it('invert deletes the created issue when untouched since creation', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: { updated: '2026-12-20T10:00:00.000+0000' } }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        await createIssue.invert({ issueKey: 'MOBL-99', updatedTimestamp: '2026-12-20T10:00:00.000+0000' });

        expect(mockRequestJira).toHaveBeenNthCalledWith(2, expect.stringContaining('MOBL-99'), { method: 'DELETE' });
    });

    it('invert refuses to delete an issue that has been modified since creation', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { fields: { updated: '2026-12-20T11:00:00.000+0000' } }));

        await expect(createIssue.invert({ issueKey: 'MOBL-99', updatedTimestamp: '2026-12-20T10:00:00.000+0000' }))
            .rejects.toThrow(/has been modified since it was created/);
        expect(mockRequestJira).toHaveBeenCalledTimes(1);
    });

    it('invert tolerates an already-deleted issue', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(404, {}));
        await expect(createIssue.invert({ issueKey: 'MOBL-99', updatedTimestamp: '2026-12-20T10:00:00.000+0000' })).resolves.toBeUndefined();
    });

    it('posts a guaranteed @ mention notification when a suggested assignee is given - a brand-new issue has no watchers yet', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(201, { key: 'MOBL-100' }))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { updated: '2026-12-20T10:00:00.000+0000' } }))
            .mockResolvedValueOnce(jsonResponse(200, { values: [] })) // getBoardsForProject: no board
            .mockResolvedValueOnce(jsonResponse(201, { id: 'c1' })); // the mention comment

        await createIssue.execute({
            projectKey: 'MOBL', issueTypeId: '10001', summary: 'New task', mentionAccountId: 'acc-123',
        });

        const [commentUrl, commentOptions] = mockRequestJira.mock.calls[3];
        expect(commentUrl).toContain('/issue/MOBL-100/comment');
        const body = JSON.parse(commentOptions.body);
        expect(body.body.content[0].content[0]).toEqual({ type: 'mention', attrs: { id: 'acc-123', text: 'there' } });
    });

    it('does not post a notification comment when no assignee was suggested', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(201, { key: 'MOBL-101' }))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { updated: '2026-12-20T10:00:00.000+0000' } }))
            .mockResolvedValueOnce(jsonResponse(200, { values: [] }));

        await createIssue.execute({ projectKey: 'MOBL', issueTypeId: '10001', summary: 'New task' });

        expect(mockRequestJira).toHaveBeenCalledTimes(3);
    });

    it('does not fail the whole creation if the notification comment fails', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(201, { key: 'MOBL-102' }))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { updated: '2026-12-20T10:00:00.000+0000' } }))
            .mockResolvedValueOnce(jsonResponse(200, { values: [] }))
            .mockResolvedValueOnce(jsonResponse(500, {}));

        const { result } = await createIssue.execute({
            projectKey: 'MOBL', issueTypeId: '10001', summary: 'New task', mentionAccountId: 'acc-123',
        });

        expect(result.issueKey).toBe('MOBL-102');
    });
});

describe('actions/createSprint', () => {
    it('creates a future sprint on the given board and returns its id as the inverse', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(201, { id: 37, name: 'Checkout redesign', state: 'future' }));

        const { result, inverse } = await createSprint.execute({ name: 'Checkout redesign', originBoardId: 7, goal: 'From meeting notes' });

        expect(result).toEqual({ sprintId: 37, name: 'Checkout redesign' });
        expect(inverse).toEqual({ sprintId: 37 });
        const [, options] = mockRequestJira.mock.calls[0];
        const sentBody = JSON.parse(options.body);
        expect(sentBody).toEqual({ name: 'Checkout redesign', originBoardId: 7, goal: 'From meeting notes', startDate: undefined, endDate: undefined });
    });

    it('invert deletes the sprint while it is still future (not started)', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { state: 'future' }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        await createSprint.invert({ sprintId: 37 });

        expect(mockRequestJira).toHaveBeenNthCalledWith(2, expect.stringContaining('/sprint/37'), { method: 'DELETE' });
    });

    it('invert refuses to delete a sprint that has already started', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { state: 'active' }));

        await expect(createSprint.invert({ sprintId: 37 })).rejects.toThrow(/no longer "future"/);
        expect(mockRequestJira).toHaveBeenCalledTimes(1);
    });

    it('invert tolerates an already-deleted sprint', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(404, {}));
        await expect(createSprint.invert({ sprintId: 37 })).resolves.toBeUndefined();
    });
});

describe('actions/assign', () => {
    it('reads the previous assignee before reassigning', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: { assignee: { accountId: 'old-user' } } }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        const { inverse } = await assign.execute({ issueKey: 'MOBL-58', accountId: 'new-user' });

        expect(inverse).toEqual({ issueKey: 'MOBL-58', previousAccountId: 'old-user', newAccountId: 'new-user' });
        expect(mockRequestJira).toHaveBeenNthCalledWith(2, expect.stringContaining('assignee'), expect.objectContaining({
            body: JSON.stringify({ accountId: 'new-user' }),
        }));
    });

    it('treats an unassigned issue as a null previous assignee', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: {} }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        const { inverse } = await assign.execute({ issueKey: 'MOBL-58', accountId: 'new-user' });
        expect(inverse.previousAccountId).toBeNull();
    });

    it('refuses to reassign when the current assignee no longer matches what the proposal expected', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { fields: { assignee: { accountId: 'someone-else' } } }));

        await expect(assign.execute({ issueKey: 'MOBL-58', accountId: 'new-user', expectedPreviousAccountId: 'old-user' }))
            .rejects.toThrow(/refusing to reassign stale state/);
        expect(mockRequestJira).toHaveBeenCalledTimes(1);
    });

    it('invert reassigns back to the previous account when unchanged since the write', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: { assignee: { accountId: 'new-user' } } }))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { assignee: { accountId: 'new-user' } } }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        await assign.invert({ issueKey: 'MOBL-58', previousAccountId: 'old-user', newAccountId: 'new-user' });

        expect(mockRequestJira).toHaveBeenNthCalledWith(3, expect.stringContaining('assignee'), expect.objectContaining({
            body: JSON.stringify({ accountId: 'old-user' }),
        }));
    });

    it('invert refuses when the assignee has changed since the write', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { fields: { assignee: { accountId: 'someone-else' } } }));

        await expect(assign.invert({ issueKey: 'MOBL-58', previousAccountId: 'old-user', newAccountId: 'new-user' }))
            .rejects.toThrow(/has changed since the write/);
        expect(mockRequestJira).toHaveBeenCalledTimes(1);
    });
});

describe('actions/setDueDate', () => {
    it('reads the previous due date before setting a new one', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: { duedate: '2026-12-01' } }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        const { inverse } = await setDueDate.execute({ issueKey: 'MOBL-58', dueDate: '2026-12-25' });

        expect(inverse).toEqual({ issueKey: 'MOBL-58', previousDueDate: '2026-12-01', newDueDate: '2026-12-25' });
    });

    it('refuses to set a due date when the current one no longer matches what the proposal expected', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { fields: { duedate: '2026-12-10' } }));

        await expect(setDueDate.execute({ issueKey: 'MOBL-58', dueDate: '2026-12-25', expectedPreviousDueDate: '2026-12-01' }))
            .rejects.toThrow(/refusing to write stale state/);
    });

    it('invert restores the previous due date, including clearing it, when unchanged since the write', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: { duedate: '2026-12-25' } }))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { duedate: '2026-12-25' } }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        await setDueDate.invert({ issueKey: 'MOBL-58', previousDueDate: null, newDueDate: '2026-12-25' });

        expect(mockRequestJira).toHaveBeenNthCalledWith(3, expect.stringContaining('MOBL-58'), expect.objectContaining({
            body: JSON.stringify({ fields: { duedate: null } }),
        }));
    });

    it('invert refuses when the due date has changed since the write', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { fields: { duedate: '2026-12-31' } }));

        await expect(setDueDate.invert({ issueKey: 'MOBL-58', previousDueDate: null, newDueDate: '2026-12-25' }))
            .rejects.toThrow(/has changed since the write/);
    });
});

describe('actions/updateIssueSummary', () => {
    it('reads the previous summary before setting a new one', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: { summary: 'Vendor Dashboard' } }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        const { inverse } = await updateIssueSummary.execute({ issueKey: 'MOBL-3', summary: 'Extract password rules into a list' });

        expect(inverse).toEqual({ issueKey: 'MOBL-3', previousSummary: 'Vendor Dashboard', newSummary: 'Extract password rules into a list' });
    });

    it('refuses to write when the current summary no longer matches what the proposal expected', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { fields: { summary: 'Someone already renamed this' } }));

        await expect(updateIssueSummary.execute({ issueKey: 'MOBL-3', summary: 'New title', expectedPreviousSummary: 'Vendor Dashboard' }))
            .rejects.toThrow(/refusing to write stale state/);
    });

    it('invert restores the previous summary when unchanged since the write', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { fields: { summary: 'New title' } }))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { summary: 'Vendor Dashboard' } }))
            .mockResolvedValueOnce(jsonResponse(204, {}));

        await updateIssueSummary.invert({ issueKey: 'MOBL-3', previousSummary: 'Vendor Dashboard', newSummary: 'New title' });

        expect(mockRequestJira).toHaveBeenNthCalledWith(3, expect.stringContaining('MOBL-3'), expect.objectContaining({
            body: JSON.stringify({ fields: { summary: 'Vendor Dashboard' } }),
        }));
    });

    it('invert refuses when the summary has changed since the write', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(200, { fields: { summary: 'Someone changed this already' } }));

        await expect(updateIssueSummary.invert({ issueKey: 'MOBL-3', previousSummary: 'Vendor Dashboard', newSummary: 'New title' }))
            .rejects.toThrow(/has changed since the write/);
    });
});

describe('actions/linkIssues', () => {
    it('creates a link then re-fetches the inward issue to learn the new link id', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(201, {}))
            .mockResolvedValueOnce(jsonResponse(200, {
                fields: {
                    issuelinks: [{ id: 'link-1', type: { name: 'Blocks' }, outwardIssue: { key: 'MOBL-19' } }],
                },
            }));

        const { inverse } = await linkIssues.execute({ inwardIssueKey: 'MOBL-58', outwardIssueKey: 'MOBL-19', linkTypeName: 'Blocks' });

        expect(inverse).toEqual({ linkId: 'link-1' });
    });

    it('throws when the created link cannot be found on re-fetch', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(201, {}))
            .mockResolvedValueOnce(jsonResponse(200, { fields: { issuelinks: [] } }));

        await expect(linkIssues.execute({ inwardIssueKey: 'MOBL-58', outwardIssueKey: 'MOBL-19', linkTypeName: 'Blocks' }))
            .rejects.toThrow(/created link not found/);
    });

    it('invert deletes the link by id', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(204, {}));
        await linkIssues.invert({ linkId: 'link-1' });
        expect(mockRequestJira).toHaveBeenCalledWith(expect.stringContaining('issueLink/link-1'), { method: 'DELETE' });
    });
});

describe('actions/editPageSection', () => {
    it('publishes the new body at version + 1 and captures the previous body and new version as the inverse', async () => {
        mockGetPage.mockResolvedValueOnce({
            title: 'Meeting notes',
            version: { number: 3 },
            body: { storage: { value: '<p>old</p>' } },
        });
        mockRequestConfluence.mockResolvedValueOnce(jsonResponse(200, {}));

        const { inverse } = await editPageSection.execute({ pageId: '3309573', newBody: '<p>new</p>' });

        expect(inverse).toEqual({ pageId: '3309573', previousBody: '<p>old</p>', newVersionNumber: 4 });
        const [, options] = mockRequestConfluence.mock.calls[0];
        const sentBody = JSON.parse(options.body);
        expect(sentBody.version.number).toBe(4);
        expect(sentBody.body.value).toBe('<p>new</p>');
    });

    it('refuses to publish when the current version no longer matches what the proposal expected', async () => {
        mockGetPage.mockResolvedValueOnce({
            title: 'Meeting notes',
            version: { number: 5 },
            body: { storage: { value: '<p>someone else edited this</p>' } },
        });

        await expect(editPageSection.execute({ pageId: '3309573', newBody: '<p>new</p>', expectedVersionNumber: 3 }))
            .rejects.toThrow(/refusing to overwrite stale state/);
        expect(mockRequestConfluence).not.toHaveBeenCalled();
    });

    it('invert republishes the previous body as a new version when unchanged since the write', async () => {
        mockGetPage
            .mockResolvedValueOnce({ title: 'Meeting notes', version: { number: 4 }, body: { storage: { value: '<p>new</p>' } } })
            .mockResolvedValueOnce({ title: 'Meeting notes', version: { number: 4 }, body: { storage: { value: '<p>new</p>' } } });
        mockRequestConfluence.mockResolvedValueOnce(jsonResponse(200, {}));

        await editPageSection.invert({ pageId: '3309573', previousBody: '<p>old</p>', newVersionNumber: 4 });

        const [, options] = mockRequestConfluence.mock.calls[0];
        const sentBody = JSON.parse(options.body);
        expect(sentBody.version.number).toBe(5);
        expect(sentBody.body.value).toBe('<p>old</p>');
    });

    it('invert refuses when the page has moved on to a later version since the write', async () => {
        mockGetPage.mockResolvedValueOnce({ title: 'Meeting notes', version: { number: 6 }, body: { storage: { value: '<p>newer still</p>' } } });

        await expect(editPageSection.invert({ pageId: '3309573', previousBody: '<p>old</p>', newVersionNumber: 4 }))
            .rejects.toThrow(/has changed since the write/);
        expect(mockRequestConfluence).not.toHaveBeenCalled();
    });
});

describe('actions/index dispatch', () => {
    it('executeAction dispatches to the matching module by action type', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(201, { id: 'c1' }));
        const { result } = await executeAction({ type: 'comment', input: { issueKey: 'MOBL-58', body: 'hi' } });
        expect(result).toEqual({ commentId: 'c1' });
    });

    it('invertAction dispatches to the matching module by action type', async () => {
        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { body: { content: [{ content: [{ text: 'hi' }] }] } }))
            .mockResolvedValueOnce(jsonResponse(204, {}));
        await invertAction({ type: 'comment', inverse: { issueKey: 'MOBL-58', commentId: 'c1', postedBody: 'hi' } });
        expect(mockRequestJira).toHaveBeenNthCalledWith(2, expect.stringContaining('comment/c1'), { method: 'DELETE' });
    });

    it('executeAction and invertAction also dispatch createSprint', async () => {
        mockRequestJira.mockResolvedValueOnce(jsonResponse(201, { id: 42, name: 'Sprint X', state: 'future' }));
        const { result } = await executeAction({ type: 'createSprint', input: { name: 'Sprint X', originBoardId: 7 } });
        expect(result).toEqual({ sprintId: 42, name: 'Sprint X' });

        mockRequestJira
            .mockResolvedValueOnce(jsonResponse(200, { state: 'future' }))
            .mockResolvedValueOnce(jsonResponse(204, {}));
        await invertAction({ type: 'createSprint', inverse: { sprintId: 42 } });
        expect(mockRequestJira).toHaveBeenNthCalledWith(3, expect.stringContaining('/sprint/42'), { method: 'DELETE' });
    });
});
