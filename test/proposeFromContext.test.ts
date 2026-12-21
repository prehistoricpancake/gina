jest.mock('../src/context/jira', () => ({
    getIssue: jest.fn(),
    getBoardsForProject: jest.fn(),
    pickDefaultIssueTypeId: jest.fn(),
    getActiveSprintForTrackedBoard: jest.fn(),
}));
jest.mock('../src/actions/executor', () => ({
    propose: jest.fn(),
}));

import { getIssue, getBoardsForProject, pickDefaultIssueTypeId, getActiveSprintForTrackedBoard } from '../src/context/jira';
import * as executor from '../src/actions/executor';
import { proposeCreateSprintFromChat, proposeCreateTaskFromChat, proposeTaskUpdateFromChat } from '../src/skills/chat/proposeFromContext';

const mockGetIssue = getIssue as jest.Mock;
const mockGetBoards = getBoardsForProject as jest.Mock;
const mockPickDefaultIssueTypeId = pickDefaultIssueTypeId as jest.Mock;
const mockGetActiveSprintForTrackedBoard = getActiveSprintForTrackedBoard as jest.Mock;
const mockPropose = executor.propose as jest.Mock;

beforeEach(() => {
    mockGetIssue.mockReset();
    mockGetBoards.mockReset().mockResolvedValue([{ id: 7, name: 'MOBL board', type: 'scrum' }]);
    mockPickDefaultIssueTypeId.mockReset().mockResolvedValue('10001');
    mockGetActiveSprintForTrackedBoard.mockReset().mockResolvedValue(null);
    mockPropose.mockReset().mockResolvedValue({ actionId: 'act-1', decision: { outcome: 'propose', reason: 'default' }, executed: false });
});

describe('skills/chat proposeCreateSprintFromChat', () => {
    it('proposes a createSprint action sourced from the chat document, not a Jira/Confluence read', async () => {
        const result = await proposeCreateSprintFromChat('MOBL', 'Checkout redesign', 'Ship the new flow', 'chat:acc-1');

        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: { type: 'createSprint', input: { name: 'Checkout redesign', originBoardId: 7, goal: 'Ship the new flow' } },
            projectKey: 'MOBL',
            target: { kind: 'project', id: 'MOBL' },
            actor: 'chat:acc-1',
        }));
        const sources = mockPropose.mock.calls[0][0].sources;
        expect(sources).toEqual([{ kind: 'document', id: 'chat-uploaded-document', fetchedAt: expect.any(String) }]);
        expect(result).toEqual({ ok: true, actionId: 'act-1', outcome: 'propose' });
    });

    it('refuses silently (not a guess) when the project has no Scrum board', async () => {
        mockGetBoards.mockResolvedValue([]);
        const result = await proposeCreateSprintFromChat('MOBL', 'Checkout redesign', undefined, 'chat:acc-1');
        expect(result.ok).toBe(false);
        expect(mockPropose).not.toHaveBeenCalled();
    });
});

describe('skills/chat proposeCreateTaskFromChat', () => {
    it('proposes a createIssue action sourced from the chat document', async () => {
        const result = await proposeCreateTaskFromChat('MOBL', 'Fix login bug', 'Seen in the uploaded doc', 'chat:acc-1');

        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: { type: 'createIssue', input: { projectKey: 'MOBL', issueTypeId: '10001', summary: 'Fix login bug', description: 'Seen in the uploaded doc' } },
            target: { kind: 'project', id: 'MOBL' },
            actor: 'chat:acc-1',
        }));
        expect(result.ok).toBe(true);
    });

    it('fails when no usable issue type exists for the project', async () => {
        mockPickDefaultIssueTypeId.mockResolvedValue(null);
        const result = await proposeCreateTaskFromChat('MOBL', 'Fix login bug', undefined, 'chat:acc-1');
        expect(result.ok).toBe(false);
        expect(mockPropose).not.toHaveBeenCalled();
    });
});

describe('skills/chat proposeTaskUpdateFromChat', () => {
    it('proposes a comment action, sourced from both the chat document and a fresh issue read', async () => {
        mockGetIssue.mockResolvedValue({ key: 'MOBL-19', fields: { project: { key: 'MOBL' } } });

        const result = await proposeTaskUpdateFromChat('MOBL-19', 'Blocked on vendor API access.', 'chat:acc-1');

        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: { type: 'comment', input: { issueKey: 'MOBL-19', body: 'Blocked on vendor API access.' } },
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-19' },
            actor: 'chat:acc-1',
        }));
        const sources = mockPropose.mock.calls[0][0].sources;
        expect(sources).toEqual([
            { kind: 'document', id: 'chat-uploaded-document', fetchedAt: expect.any(String) },
            { kind: 'issue', id: 'MOBL-19', fetchedAt: expect.any(String) },
        ]);
        expect(result.ok).toBe(true);
    });

    it('fails when the issue does not exist', async () => {
        mockGetIssue.mockResolvedValue(null);
        const result = await proposeTaskUpdateFromChat('MOBL-999', 'Some update', 'chat:acc-1');
        expect(result.ok).toBe(false);
        expect(mockPropose).not.toHaveBeenCalled();
    });
});
