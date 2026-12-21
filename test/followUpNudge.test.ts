jest.mock('../src/skills/deliveryRisk/check', () => ({
    getDeliveryRisks: jest.fn(),
}));
jest.mock('../src/context/jira', () => ({
    getIssue: jest.fn(),
}));
jest.mock('../src/actions/executor', () => ({
    propose: jest.fn(),
}));

import { getDeliveryRisks } from '../src/skills/deliveryRisk/check';
import { getIssue } from '../src/context/jira';
import * as executor from '../src/actions/executor';
import { proposeFollowUps } from '../src/skills/followUp/nudge';

const mockGetDeliveryRisks = getDeliveryRisks as jest.Mock;
const mockGetIssue = getIssue as jest.Mock;
const mockPropose = executor.propose as jest.Mock;

beforeEach(() => {
    mockGetDeliveryRisks.mockReset();
    mockGetIssue.mockReset();
    mockPropose.mockReset().mockResolvedValue({ actionId: 'act-1', decision: { outcome: 'propose', reason: 'default' } });
});

describe('skills/followUp proposeFollowUps', () => {
    it('proposes a mention comment for each overdue/stalled issue with an assignee', async () => {
        mockGetDeliveryRisks.mockResolvedValue([
            { issueKey: 'MOBL-1', risk: 'overdue', reason: 'Due 2024-01-01', sources: [{ kind: 'issue', id: 'MOBL-1', fetchedAt: 'now' }] },
            { issueKey: 'MOBL-2', risk: 'blocked', reason: 'Blocked by MOBL-9', sources: [] },
        ]);
        mockGetIssue.mockResolvedValue({ fields: { assignee: { accountId: 'acc-1', displayName: 'Jamie' } } });

        const result = await proposeFollowUps('MOBL', 'test-actor');

        expect(result.proposed).toEqual([{ issueKey: 'MOBL-1', assigneeAccountId: 'acc-1', actionId: 'act-1', outcome: 'propose' }]);
        expect(mockPropose).toHaveBeenCalledTimes(1); // blocked issue is excluded, not nudged
        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: {
                type: 'comment',
                input: {
                    issueKey: 'MOBL-1',
                    body: expect.stringContaining('overdue'),
                    mention: { accountId: 'acc-1', text: 'Jamie' },
                },
            },
            target: { kind: 'issue', id: 'MOBL-1' },
            actor: 'test-actor',
        }));
    });

    it('skips issues with no assignee rather than mentioning nobody', async () => {
        mockGetDeliveryRisks.mockResolvedValue([
            { issueKey: 'MOBL-1', risk: 'stalled', reason: 'no updates', sources: [] },
        ]);
        mockGetIssue.mockResolvedValue({ fields: { assignee: null } });

        const result = await proposeFollowUps('MOBL', 'test-actor');

        expect(result.proposed).toEqual([]);
        expect(result.skippedUnassigned).toEqual(['MOBL-1']);
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('nudges an issue only once even if it is both overdue and stalled', async () => {
        mockGetDeliveryRisks.mockResolvedValue([
            { issueKey: 'MOBL-1', risk: 'overdue', reason: 'r1', sources: [] },
            { issueKey: 'MOBL-1', risk: 'stalled', reason: 'r2', sources: [] },
        ]);
        mockGetIssue.mockResolvedValue({ fields: { assignee: { accountId: 'acc-1', displayName: 'Jamie' } } });

        const result = await proposeFollowUps('MOBL', 'test-actor');

        expect(result.proposed).toHaveLength(1);
        expect(mockPropose).toHaveBeenCalledTimes(1);
    });

    it('does nothing when there is nothing actionable', async () => {
        mockGetDeliveryRisks.mockResolvedValue([]);
        const result = await proposeFollowUps('MOBL', 'test-actor');
        expect(result).toEqual({ projectKey: 'MOBL', proposed: [], skippedUnassigned: [] });
        expect(mockPropose).not.toHaveBeenCalled();
    });
});
