jest.mock('../src/context/confluence', () => ({
    getPage: jest.fn(),
}));
jest.mock('../src/context/jira', () => ({
    searchIssues: jest.fn(),
    pickDefaultIssueTypeId: jest.fn(),
    getActiveSprintForTrackedBoard: jest.fn(),
}));
jest.mock('../src/actions/executor', () => ({
    propose: jest.fn(),
}));

import { getPage } from '../src/context/confluence';
import { searchIssues, pickDefaultIssueTypeId, getActiveSprintForTrackedBoard } from '../src/context/jira';
import * as executor from '../src/actions/executor';
import { proposeMeetingNotesTasks } from '../src/skills/meetingNotes/propose';

const mockGetPage = getPage as jest.Mock;
const mockSearchIssues = searchIssues as jest.Mock;
const mockPickDefaultIssueTypeId = pickDefaultIssueTypeId as jest.Mock;
const mockGetActiveSprintForTrackedBoard = getActiveSprintForTrackedBoard as jest.Mock;
const mockPropose = executor.propose as jest.Mock;

function pageWithTasks(taskXml: string) {
    return {
        _links: { webui: '/wiki/spaces/TEAM/pages/123' },
        body: { storage: { value: `<ac:task-list>${taskXml}</ac:task-list>` } },
    };
}

function taskXml({ status = 'incomplete', body }: { status?: string; body: string }) {
    return `<ac:task><ac:task-status>${status}</ac:task-status><ac:task-body>${body}</ac:task-body></ac:task>`;
}

beforeEach(() => {
    mockGetPage.mockReset();
    mockSearchIssues.mockReset();
    mockPickDefaultIssueTypeId.mockReset().mockResolvedValue('10001');
    mockGetActiveSprintForTrackedBoard.mockReset().mockResolvedValue(null);
    mockPropose.mockReset().mockResolvedValue({ actionId: 'act-1', decision: { outcome: 'propose', reason: 'default' }, executed: false });
});

describe('skills/meetingNotes proposeMeetingNotesTasks', () => {
    it('returns no output when the page does not exist', async () => {
        mockGetPage.mockResolvedValue(null);
        const result = await proposeMeetingNotesTasks('123', 'MOBL', 'meeting-notes-trigger');
        expect(result).toEqual({ pageId: '123', taskCount: 0, proposals: [] });
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('returns no output when there are no incomplete action items', async () => {
        mockGetPage.mockResolvedValue(pageWithTasks(taskXml({ status: 'complete', body: 'Already done' })));
        const result = await proposeMeetingNotesTasks('123', 'MOBL', 'meeting-notes-trigger');
        expect(result).toEqual({ pageId: '123', taskCount: 0, proposals: [] });
    });

    it('proposes a comment on a matching open issue instead of a duplicate task', async () => {
        mockGetPage.mockResolvedValue(pageWithTasks(taskXml({ body: 'Write the spike notes' })));
        mockSearchIssues.mockResolvedValue([{ key: 'MOBL-19' }]);

        const result = await proposeMeetingNotesTasks('123', 'MOBL', 'meeting-notes-trigger');

        expect(result.taskCount).toBe(1);
        expect(result.proposals).toEqual([{ taskText: 'Write the spike notes', kind: 'comment', actionId: 'act-1', outcome: 'propose' }]);
        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: { type: 'comment', input: { issueKey: 'MOBL-19', body: expect.stringContaining('Write the spike notes') } },
            target: { kind: 'issue', id: 'MOBL-19' },
        }));
    });

    it('proposes a new issue, asking who should take it, when the task has no mention', async () => {
        mockGetPage.mockResolvedValue(pageWithTasks(taskXml({ body: 'Follow up with design' })));
        mockSearchIssues.mockResolvedValue([]);

        const result = await proposeMeetingNotesTasks('123', 'MOBL', 'meeting-notes-trigger');

        expect(result.proposals).toEqual([{ taskText: 'Follow up with design', kind: 'createIssue', actionId: 'act-1', outcome: 'propose' }]);
        const [[call]] = mockPropose.mock.calls;
        expect(call.action.type).toBe('createIssue');
        expect(call.action.input.summary).toBe('Follow up with design');
        expect(call.action.input.description).toMatch(/Unassigned - who should take this\?/);
        expect(call.target).toEqual({ kind: 'project', id: 'MOBL' });
    });

    it('suggests the mentioned account as assignee when a task has an @ mention', async () => {
        mockGetPage.mockResolvedValue(pageWithTasks(taskXml({
            body: 'Review the PR <ac:link><ri:user ri:account-id="abc123"/></ac:link>',
        })));
        mockSearchIssues.mockResolvedValue([]);

        await proposeMeetingNotesTasks('123', 'MOBL', 'meeting-notes-trigger');

        const [[call]] = mockPropose.mock.calls;
        expect(call.action.input.description).toMatch(/Suggested assignee \(from the @ mention\): accountId abc123/);
        expect(call.action.input.mentionAccountId).toBe('abc123');
    });

    it('is silent when the project has no usable issue type', async () => {
        mockGetPage.mockResolvedValue(pageWithTasks(taskXml({ body: 'Do the thing' })));
        mockSearchIssues.mockResolvedValue([]);
        mockPickDefaultIssueTypeId.mockResolvedValue(null);

        const result = await proposeMeetingNotesTasks('123', 'MOBL', 'meeting-notes-trigger');

        expect(result.proposals).toEqual([]);
        expect(mockPropose).not.toHaveBeenCalled();
    });
});
