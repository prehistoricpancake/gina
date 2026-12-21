jest.mock('../src/context/jira', () => ({
    getBoardsForProject: jest.fn(),
    getActiveSprint: jest.fn(),
    getSprintIssues: jest.fn(),
}));

import { getBoardsForProject, getActiveSprint, getSprintIssues } from '../src/context/jira';
import { getSprintHealth } from '../src/skills/analytics/sprint';

const mockGetBoards = getBoardsForProject as jest.Mock;
const mockGetActiveSprint = getActiveSprint as jest.Mock;
const mockGetSprintIssues = getSprintIssues as jest.Mock;

const DAY_MS = 24 * 60 * 60 * 1000;
function daysFromNow(n: number): string {
    return new Date(Date.now() + n * DAY_MS).toISOString();
}

beforeEach(() => {
    mockGetBoards.mockReset();
    mockGetActiveSprint.mockReset();
    mockGetSprintIssues.mockReset();
});

describe('skills/analytics/sprint getSprintHealth', () => {
    it('is silent (active: false) when the project has no board', async () => {
        mockGetBoards.mockResolvedValue([]);
        const result = await getSprintHealth('MOBL');
        expect(result).toEqual({ active: false, atRisk: false, sources: expect.any(Array) });
        expect(mockGetActiveSprint).not.toHaveBeenCalled();
    });

    it('is silent when the board has no active sprint', async () => {
        mockGetBoards.mockResolvedValue([{ id: 1, name: 'MOBL board', type: 'scrum' }]);
        mockGetActiveSprint.mockResolvedValue(null);
        const result = await getSprintHealth('MOBL');
        expect(result.active).toBe(false);
        expect(mockGetSprintIssues).not.toHaveBeenCalled();
    });

    it('computes completion percentage and does not flag risk on a healthy sprint', async () => {
        mockGetBoards.mockResolvedValue([{ id: 1, name: 'MOBL board', type: 'scrum' }]);
        mockGetActiveSprint.mockResolvedValue({
            id: 10, name: 'Sprint 5', goal: 'Ship analytics',
            startDate: daysFromNow(-1), endDate: daysFromNow(9),
        });
        mockGetSprintIssues.mockResolvedValue([
            { fields: { status: { statusCategory: { key: 'done' } } } },
            { fields: { status: { statusCategory: { key: 'indeterminate' } } } },
        ]);

        const result = await getSprintHealth('MOBL');

        expect(result.active).toBe(true);
        expect(result.sprintName).toBe('Sprint 5');
        expect(result.totalIssues).toBe(2);
        expect(result.doneIssues).toBe(1);
        expect(result.completionPercent).toBe(50);
        expect(result.atRisk).toBe(false); // only 10% elapsed, not >70%
    });

    it('flags atRisk when most of the sprint has elapsed and completion is still low', async () => {
        mockGetBoards.mockResolvedValue([{ id: 1, name: 'MOBL board', type: 'scrum' }]);
        mockGetActiveSprint.mockResolvedValue({
            id: 10, name: 'Sprint 5',
            startDate: daysFromNow(-9), endDate: daysFromNow(1), // 90% elapsed
        });
        mockGetSprintIssues.mockResolvedValue([
            { fields: { status: { statusCategory: { key: 'done' } } } },
            { fields: { status: { statusCategory: { key: 'new' } } } },
            { fields: { status: { statusCategory: { key: 'new' } } } },
        ]);

        const result = await getSprintHealth('MOBL');

        expect(result.completionPercent).toBe(33);
        expect(result.atRisk).toBe(true);
        expect(result.atRiskReason).toContain('33%');
        expect(result.projectedCompletionPercent).toBe(37); // 33 / 0.9 elapsed, rounded
    });

    it('leaves the forecast undefined before 15% of the sprint has elapsed - too little signal to extrapolate from', async () => {
        mockGetBoards.mockResolvedValue([{ id: 1, name: 'MOBL board', type: 'scrum' }]);
        mockGetActiveSprint.mockResolvedValue({
            id: 10, name: 'Sprint 5',
            startDate: daysFromNow(-1), endDate: daysFromNow(9), // 10% elapsed
        });
        mockGetSprintIssues.mockResolvedValue([
            { fields: { status: { statusCategory: { key: 'done' } } } },
        ]);

        const result = await getSprintHealth('MOBL');
        expect(result.projectedCompletionPercent).toBeUndefined();
    });

    it('projects comfortably ahead of pace when completion is already outrunning elapsed time', async () => {
        mockGetBoards.mockResolvedValue([{ id: 1, name: 'MOBL board', type: 'scrum' }]);
        mockGetActiveSprint.mockResolvedValue({
            id: 10, name: 'Sprint 5',
            startDate: daysFromNow(-4), endDate: daysFromNow(6), // 40% elapsed
        });
        mockGetSprintIssues.mockResolvedValue([
            { fields: { status: { statusCategory: { key: 'done' } } } },
            { fields: { status: { statusCategory: { key: 'done' } } } },
            { fields: { status: { statusCategory: { key: 'new' } } } },
        ]);

        const result = await getSprintHealth('MOBL');
        expect(result.completionPercent).toBe(67);
        expect(result.projectedCompletionPercent).toBe(168); // 67 / 0.4 elapsed, rounded - honestly ahead of pace
    });

    it('does not flag risk purely from low completion if the sprint just started', async () => {
        mockGetBoards.mockResolvedValue([{ id: 1, name: 'MOBL board', type: 'scrum' }]);
        mockGetActiveSprint.mockResolvedValue({
            id: 10, name: 'Sprint 5',
            startDate: daysFromNow(-1), endDate: daysFromNow(9),
        });
        mockGetSprintIssues.mockResolvedValue([
            { fields: { status: { statusCategory: { key: 'new' } } } },
        ]);

        const result = await getSprintHealth('MOBL');
        expect(result.completionPercent).toBe(0);
        expect(result.atRisk).toBe(false);
    });
});
