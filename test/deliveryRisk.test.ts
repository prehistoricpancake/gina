jest.mock('../src/context/jira', () => ({
    searchIssues: jest.fn(),
}));

import { searchIssues } from '../src/context/jira';
import { getDeliveryRisks } from '../src/skills/deliveryRisk/check';

const mockSearchIssues = searchIssues as jest.Mock;

function issue(key: string, overrides: any = {}) {
    return {
        key,
        fields: {
            status: { statusCategory: { key: 'indeterminate' } },
            assignee: { accountId: 'u1' },
            duedate: null,
            updated: new Date().toISOString(),
            issuelinks: [],
            ...overrides,
        },
    };
}

beforeEach(() => {
    mockSearchIssues.mockReset();
});

describe('skills/deliveryRisk getDeliveryRisks', () => {
    it('is silent (no findings) when nothing is at risk', async () => {
        mockSearchIssues.mockResolvedValue([issue('MOBL-1')]);
        const findings = await getDeliveryRisks('MOBL');
        expect(findings).toEqual([]);
    });

    it('flags an overdue issue', async () => {
        const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
        mockSearchIssues.mockResolvedValue([issue('MOBL-1', { duedate: yesterday })]);
        const findings = await getDeliveryRisks('MOBL');
        expect(findings).toEqual([{
            issueKey: 'MOBL-1',
            risk: 'overdue',
            reason: expect.stringContaining(yesterday),
            sources: [{ kind: 'issue', id: 'MOBL-1', fetchedAt: expect.any(String) }],
        }]);
    });

    it('does not flag overdue when there is no due date', async () => {
        mockSearchIssues.mockResolvedValue([issue('MOBL-1', { duedate: null })]);
        const findings = await getDeliveryRisks('MOBL');
        expect(findings.find((f) => f.risk === 'overdue')).toBeUndefined();
    });

    it('flags an unassigned issue', async () => {
        mockSearchIssues.mockResolvedValue([issue('MOBL-1', { assignee: null })]);
        const findings = await getDeliveryRisks('MOBL');
        expect(findings).toEqual([expect.objectContaining({ issueKey: 'MOBL-1', risk: 'no-owner' })]);
    });

    it('flags a stalled issue: in progress, idle past the threshold, no linked work', async () => {
        const fifteenDaysAgo = new Date(Date.now() - 15 * 86_400_000).toISOString();
        mockSearchIssues.mockResolvedValue([issue('MOBL-1', { updated: fifteenDaysAgo, issuelinks: [] })]);
        const findings = await getDeliveryRisks('MOBL');
        expect(findings).toEqual([expect.objectContaining({ issueKey: 'MOBL-1', risk: 'stalled' })]);
    });

    it('does not flag stalled when the issue has linked work', async () => {
        const fifteenDaysAgo = new Date(Date.now() - 15 * 86_400_000).toISOString();
        mockSearchIssues.mockResolvedValue([issue('MOBL-1', {
            updated: fifteenDaysAgo,
            issuelinks: [{ type: { inward: 'relates to' }, inwardIssue: { key: 'MOBL-2' } }],
        })]);
        const findings = await getDeliveryRisks('MOBL');
        expect(findings.find((f) => f.risk === 'stalled')).toBeUndefined();
    });

    it('flags a blocked issue when the blocker is not done', async () => {
        mockSearchIssues.mockResolvedValue([issue('MOBL-1', {
            issuelinks: [{
                type: { inward: 'is blocked by' },
                inwardIssue: { key: 'MOBL-2', fields: { status: { statusCategory: { key: 'indeterminate' } } } },
            }],
        })]);
        const findings = await getDeliveryRisks('MOBL');
        expect(findings).toEqual([expect.objectContaining({ issueKey: 'MOBL-1', risk: 'blocked', reason: expect.stringContaining('MOBL-2') })]);
    });

    it('does not flag blocked when the blocker is already done', async () => {
        mockSearchIssues.mockResolvedValue([issue('MOBL-1', {
            issuelinks: [{
                type: { inward: 'is blocked by' },
                inwardIssue: { key: 'MOBL-2', fields: { status: { statusCategory: { key: 'done' } } } },
            }],
        })]);
        const findings = await getDeliveryRisks('MOBL');
        expect(findings.find((f) => f.risk === 'blocked')).toBeUndefined();
    });

    it('queries only open issues in the project, oldest-updated first', async () => {
        mockSearchIssues.mockResolvedValue([]);
        await getDeliveryRisks('MOBL');
        expect(mockSearchIssues).toHaveBeenCalledWith(
            'project = "MOBL" AND statusCategory != Done ORDER BY updated ASC',
            ['status', 'assignee', 'duedate', 'updated', 'issuelinks'],
            100
        );
    });
});
