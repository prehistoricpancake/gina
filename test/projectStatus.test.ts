jest.mock('../src/context/jira', () => ({
    searchIssues: jest.fn(),
}));

import { searchIssues } from '../src/context/jira';
import { getProjectStatus } from '../src/skills/status/projectStatus';

const mockSearchIssues = searchIssues as jest.Mock;

function issue(overrides: any = {}) {
    return {
        fields: {
            status: { statusCategory: { key: 'new' } },
            assignee: { accountId: 'u1' },
            duedate: null,
            ...overrides,
        },
    };
}

beforeEach(() => {
    mockSearchIssues.mockReset();
});

describe('skills/status getProjectStatus', () => {
    it('counts issues by status category', async () => {
        mockSearchIssues.mockResolvedValue([
            issue({ status: { statusCategory: { key: 'new' } } }),
            issue({ status: { statusCategory: { key: 'indeterminate' } } }),
            issue({ status: { statusCategory: { key: 'indeterminate' } } }),
            issue({ status: { statusCategory: { key: 'done' } } }),
        ]);

        const result = await getProjectStatus('MOBL');

        expect(result.totalIssues).toBe(4);
        expect(result.byStatusCategory).toEqual({ toDo: 1, inProgress: 2, done: 1 });
    });

    it('counts unassigned issues', async () => {
        mockSearchIssues.mockResolvedValue([
            issue({ assignee: null }),
            issue({ assignee: { accountId: 'u1' } }),
        ]);

        const result = await getProjectStatus('MOBL');
        expect(result.unassignedCount).toBe(1);
    });

    it('counts overdue issues, excluding ones already done', async () => {
        const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        mockSearchIssues.mockResolvedValue([
            issue({ status: { statusCategory: { key: 'indeterminate' } }, duedate: yesterday }),
            issue({ status: { statusCategory: { key: 'done' } }, duedate: yesterday }),
            issue({ status: { statusCategory: { key: 'indeterminate' } }, duedate: null }),
        ]);

        const result = await getProjectStatus('MOBL');
        expect(result.overdueCount).toBe(1);
    });

    it('always reports no code data connected and includes a sourced fetch time', async () => {
        mockSearchIssues.mockResolvedValue([]);
        const result = await getProjectStatus('MOBL');
        expect(result.codeStatusMessage).toMatch(/no code data connected/);
        expect(result.sources).toEqual([{ kind: 'issue', id: 'MOBL', fetchedAt: expect.any(String) }]);
    });

    it('queries with a bounded JQL scoped to the project', async () => {
        mockSearchIssues.mockResolvedValue([]);
        await getProjectStatus('MOBL');
        expect(mockSearchIssues).toHaveBeenCalledWith('project = "MOBL" ORDER BY updated DESC', ['status', 'assignee', 'duedate'], 100);
    });
});
