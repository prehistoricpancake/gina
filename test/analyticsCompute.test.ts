jest.mock('../src/context/jira', () => ({
    searchIssues: jest.fn(),
}));
jest.mock('../src/store/actionLog', () => ({
    listAllActivity: jest.fn(),
}));

import { searchIssues } from '../src/context/jira';
import { listAllActivity } from '../src/store/actionLog';
import { getProjectAnalytics } from '../src/skills/analytics/compute';

const mockSearchIssues = searchIssues as jest.Mock;
const mockListAllActivity = listAllActivity as jest.Mock;

const DAY_MS = 24 * 60 * 60 * 1000;
function daysAgo(n: number): string {
    return new Date(Date.now() - n * DAY_MS).toISOString();
}

function activityItem(overrides: Partial<{ actor: string; actionType: string; status: string; target: { kind: string; id: string }; at: string; inverse: unknown }>) {
    return {
        actionId: Math.random().toString(36).slice(2),
        entry: {
            actionType: 'createIssue',
            status: 'executed',
            target: { kind: 'project', id: 'MOBL' },
            actor: 'meeting-notes-trigger',
            at: daysAgo(1),
            ...overrides,
        },
    };
}

beforeEach(() => {
    mockSearchIssues.mockReset().mockResolvedValue([]);
    mockListAllActivity.mockReset().mockResolvedValue([]);
});

describe('skills/analytics getProjectAnalytics issue velocity', () => {
    it('counts resolved issues within 7 and 30 days, and averages days-to-resolve', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('statusCategory = Done')) {
                return Promise.resolve([
                    { fields: { created: daysAgo(10), resolutiondate: daysAgo(5) } }, // 5 days to resolve, within 7d window
                    { fields: { created: daysAgo(40), resolutiondate: daysAgo(20) } }, // 20 days to resolve, outside 7d window
                ]);
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');

        expect(result.issueVelocity.closedLast7Days).toBe(1);
        expect(result.issueVelocity.closedLast30Days).toBe(2);
        expect(result.issueVelocity.avgDaysToResolveLast30Days).toBeCloseTo(12.5, 0);
    });

    it('returns null average when nothing has resolved in the window', async () => {
        mockSearchIssues.mockResolvedValue([]);
        const result = await getProjectAnalytics('MOBL');
        expect(result.issueVelocity.avgDaysToResolveLast30Days).toBeNull();
        expect(result.issueVelocity.closedLast30Days).toBe(0);
    });
});

describe('skills/analytics getProjectAnalytics staleness', () => {
    it('computes the median days since update across open issues', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('statusCategory != Done')) {
                return Promise.resolve([
                    { fields: { updated: daysAgo(2) } },
                    { fields: { updated: daysAgo(4) } },
                    { fields: { updated: daysAgo(10) } },
                ]);
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');
        expect(result.staleness.openIssueCount).toBe(3);
        expect(result.staleness.medianDaysSinceUpdate).toBeCloseTo(4, 0);
    });

    it('returns null median when there are no open issues', async () => {
        mockSearchIssues.mockResolvedValue([]);
        const result = await getProjectAnalytics('MOBL');
        expect(result.staleness.medianDaysSinceUpdate).toBeNull();
        expect(result.staleness.openIssueCount).toBe(0);
    });
});

describe('skills/analytics getProjectAnalytics meeting-notes conversion', () => {
    it('counts only executed createIssue entries proposed by a meeting-notes actor for this project', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.startsWith('key in')) {
                return Promise.resolve([
                    { fields: { status: { statusCategory: { key: 'done' } } } },
                    { fields: { status: { statusCategory: { key: 'new' } } } },
                ]);
            }
            return Promise.resolve([]);
        });
        mockListAllActivity.mockResolvedValue([
            activityItem({ at: daysAgo(5), inverse: { issueKey: 'MOBL-70' } }),
            activityItem({ at: daysAgo(40), inverse: { issueKey: 'MOBL-71' } }), // outside 30-day window, still counted in total
            activityItem({ actor: 'meeting-notes-scheduled', at: daysAgo(1), inverse: { issueKey: 'MOBL-72' } }),
            // Not counted: comment (not createIssue), wrong project, not executed, or not a meeting-notes actor.
            activityItem({ actionType: 'comment', target: { kind: 'issue', id: 'MOBL-1' } }),
            activityItem({ target: { kind: 'project', id: 'PLAT' } }),
            activityItem({ status: 'proposed' }),
            activityItem({ actor: 'vcs-webhook-github', target: { kind: 'issue', id: 'MOBL-1' } }),
        ]);

        const result = await getProjectAnalytics('MOBL');

        expect(result.meetingNotes.tasksCreatedTotal).toBe(3);
        expect(result.meetingNotes.tasksCreatedLast30Days).toBe(2);
        expect(result.meetingNotes.tasksCompleted).toBe(1);
        expect(mockSearchIssues).toHaveBeenCalledWith('key in (MOBL-70,MOBL-71,MOBL-72)', ['status'], 3);
    });

    it('is silent (zero, no lookup) when nothing has been created from notes', async () => {
        mockListAllActivity.mockResolvedValue([]);
        const result = await getProjectAnalytics('MOBL');
        expect(result.meetingNotes).toEqual({ tasksCreatedLast30Days: 0, tasksCreatedTotal: 0, tasksCompleted: 0 });
        expect(mockSearchIssues).not.toHaveBeenCalledWith(expect.stringContaining('key in'), expect.anything(), expect.anything());
    });
});

describe('skills/analytics getProjectAnalytics VCS activity', () => {
    it('counts webhook-driven updates for this project\'s issues and finds the most recent one', async () => {
        const mostRecentAt = daysAgo(1);
        mockListAllActivity.mockResolvedValue([
            activityItem({ actor: 'vcs-webhook-github', target: { kind: 'issue', id: 'MOBL-58' }, at: daysAgo(3) }),
            activityItem({ actor: 'vcs-webhook-gitlab', target: { kind: 'issue', id: 'MOBL-59' }, at: mostRecentAt }),
            activityItem({ actor: 'vcs-webhook-github', target: { kind: 'issue', id: 'PLAT-1' }, at: daysAgo(1) }), // different project
        ]);

        const result = await getProjectAnalytics('MOBL');

        expect(result.vcsActivity.autonomousUpdatesLast30Days).toBe(2);
        expect(result.vcsActivity.lastAutonomousUpdateAt).toBe(mostRecentAt);
    });

    it('reports null lastAutonomousUpdateAt when there has never been one', async () => {
        mockListAllActivity.mockResolvedValue([]);
        const result = await getProjectAnalytics('MOBL');
        expect(result.vcsActivity).toEqual({ autonomousUpdatesLast30Days: 0, lastAutonomousUpdateAt: null });
    });
});

describe('skills/analytics getProjectAnalytics progress', () => {
    it('flags an accelerating trend when this 30-day period beats the one before it', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('resolutiondate < -30d')) {
                return Promise.resolve([{ fields: {} }]); // 1 closed in the previous period
            }
            if (jql.includes('statusCategory = Done')) {
                return Promise.resolve([{ fields: {} }, { fields: {} }, { fields: {} }]); // 3 closed this period
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');

        expect(result.progress.velocityTrend).toBe('accelerating');
        expect(result.progress.closedPrevious30Days).toBe(1);
    });

    it('flags a slowing trend when this period is well behind the one before it', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('resolutiondate < -30d')) {
                return Promise.resolve([{ fields: {} }, { fields: {} }, { fields: {} }]);
            }
            if (jql.includes('statusCategory = Done')) {
                return Promise.resolve([{ fields: {} }]);
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');
        expect(result.progress.velocityTrend).toBe('slowing');
    });

    it('reports unknown trend when nothing has resolved in either period', async () => {
        const result = await getProjectAnalytics('MOBL');
        expect(result.progress.velocityTrend).toBe('unknown');
        expect(result.progress.medianDaysToResolveLast30Days).toBeNull();
    });

    it('computes the median days-to-resolve, not skewed by a single outlier', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('resolutiondate < -30d')) {
                return Promise.resolve([]);
            }
            if (jql.includes('statusCategory = Done')) {
                return Promise.resolve([
                    { fields: { created: daysAgo(4), resolutiondate: daysAgo(1) } }, // 3 days
                    { fields: { created: daysAgo(5), resolutiondate: daysAgo(1) } }, // 4 days
                    { fields: { created: daysAgo(100), resolutiondate: daysAgo(1) } }, // 99 days - outlier
                ]);
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');
        expect(result.progress.medianDaysToResolveLast30Days).toBe(4);
    });

    it('breaks open-issue workload down by assignee, ranking the most overdue first', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('statusCategory != Done')) {
                return Promise.resolve([
                    { fields: { assignee: { displayName: 'Jamie' }, duedate: daysAgo(3) } }, // overdue
                    { fields: { assignee: { displayName: 'Jamie' }, duedate: daysAgo(-5) } }, // not yet due
                    { fields: { assignee: null, duedate: daysAgo(1) } }, // unassigned, overdue
                ]);
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');

        expect(result.progress.workloadByAssignee).toEqual([
            { assigneeName: 'Jamie', openCount: 2, overdueCount: 1 },
            { assigneeName: 'Unassigned', openCount: 1, overdueCount: 1 },
        ]);
    });
});

describe('skills/analytics getProjectAnalytics backlog trend', () => {
    it('reports created vs closed over the last 30 days and the net change between them', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('created >=')) {
                return Promise.resolve([{}, {}, {}, {}, {}]); // 5 created
            }
            if (jql.includes('statusCategory = Done') && !jql.includes('resolutiondate < -30d')) {
                return Promise.resolve([{}, {}]); // 2 closed this period
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');

        expect(result.backlog).toEqual({ createdLast30Days: 5, closedLast30Days: 2, netChange: 3, forecast: { clearing: false } });
    });

    it('forecasts a clearance date when the backlog is genuinely shrinking', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('created >=')) {
                return Promise.resolve([{}]); // 1 created
            }
            if (jql.includes('statusCategory = Done') && !jql.includes('resolutiondate < -30d')) {
                return Promise.resolve([{}, {}, {}, {}]); // 4 closed - net -3 over 30 days
            }
            if (jql.includes('statusCategory != Done') && !jql.includes('ORDER BY')) {
                return Promise.resolve([{ fields: {} }, { fields: {} }, { fields: {} }, { fields: {} }, { fields: {} }, { fields: {} }]); // 6 open
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');

        // shrinking by 3 issues / 30 days -> 0.1/day; 6 open / 0.1 = 60 days
        expect(result.backlog.forecast).toEqual({ clearing: true, daysToClear: 60 });
    });

    it('does not forecast a clearance date when the backlog is flat or growing', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('created >=')) {
                return Promise.resolve([{}, {}, {}]);
            }
            if (jql.includes('statusCategory = Done') && !jql.includes('resolutiondate < -30d')) {
                return Promise.resolve([{}, {}, {}]);
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');
        expect(result.backlog.forecast).toEqual({ clearing: false });
    });
});

describe('skills/analytics getProjectAnalytics contributionByAssignee', () => {
    it('counts closed issues per assignee over the last 30 days, most first', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('statusCategory = Done') && !jql.includes('resolutiondate < -30d')) {
                return Promise.resolve([
                    { fields: { assignee: { displayName: 'Jamie' } } },
                    { fields: { assignee: { displayName: 'Jamie' } } },
                    { fields: { assignee: { displayName: 'Ada' } } },
                    { fields: { assignee: null } },
                ]);
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');

        expect(result.progress.contributionByAssignee).toEqual([
            { assigneeName: 'Jamie', closedLast30Days: 2 },
            { assigneeName: 'Ada', closedLast30Days: 1 },
            { assigneeName: 'Unassigned', closedLast30Days: 1 },
        ]);
    });

    it('is an empty list, not a guess, when nothing has closed', async () => {
        const result = await getProjectAnalytics('MOBL');
        expect(result.progress.contributionByAssignee).toEqual([]);
    });
});

describe('skills/analytics getProjectAnalytics openIssuesByType', () => {
    it('groups open issues by issue type, most common first', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('statusCategory != Done') && !jql.includes('ORDER BY')) {
                return Promise.resolve([
                    { fields: { issuetype: { name: 'Bug' } } },
                    { fields: { issuetype: { name: 'Story' } } },
                    { fields: { issuetype: { name: 'Bug' } } },
                ]);
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');

        expect(result.openIssuesByType).toEqual([
            { issueType: 'Bug', count: 2 },
            { issueType: 'Story', count: 1 },
        ]);
    });

    it('falls back to "Unknown" when an issue has no issue type on it', async () => {
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('statusCategory != Done') && !jql.includes('ORDER BY')) {
                return Promise.resolve([{ fields: {} }]);
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');
        expect(result.openIssuesByType).toEqual([{ issueType: 'Unknown', count: 1 }]);
    });
});

describe('skills/analytics getProjectAnalytics riskBreakdown', () => {
    it('counts delivery-risk findings by kind, reusing the same rules the Overview tab uses', async () => {
        const now = new Date();
        const overdueDate = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
        mockSearchIssues.mockImplementation((jql: string) => {
            if (jql.includes('ORDER BY updated ASC')) {
                return Promise.resolve([
                    { key: 'MOBL-1', fields: { status: { statusCategory: { key: 'new' } }, duedate: overdueDate, assignee: { accountId: 'a' } } },
                    { key: 'MOBL-2', fields: { status: { statusCategory: { key: 'new' } }, assignee: null } },
                ]);
            }
            return Promise.resolve([]);
        });

        const result = await getProjectAnalytics('MOBL');

        expect(result.riskBreakdown).toEqual({ overdue: 1, 'no-owner': 1, stalled: 0, blocked: 0 });
    });

    it('reports all-zero risk counts when nothing is at risk', async () => {
        const result = await getProjectAnalytics('MOBL');
        expect(result.riskBreakdown).toEqual({ overdue: 0, 'no-owner': 0, stalled: 0, blocked: 0 });
    });
});

describe('skills/analytics getProjectAnalytics sourcing', () => {
    it('always includes a source with a fetch time', async () => {
        const result = await getProjectAnalytics('MOBL');
        expect(result.sources).toEqual([{ kind: 'issue', id: expect.stringContaining('MOBL'), fetchedAt: expect.any(String) }]);
    });
});
