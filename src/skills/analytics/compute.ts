import { searchIssues } from '../../context/jira';
import { listAllActivity } from '../../store/actionLog';
import { getDeliveryRisks } from '../deliveryRisk/check';

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 30;
const MEETING_NOTES_ACTOR_PREFIX = 'meeting-notes';
const VCS_WEBHOOK_ACTOR_PREFIX = 'vcs-webhook-';

function daysBetween(earlier: string, later: string): number {
    return (new Date(later).getTime() - new Date(earlier).getTime()) / DAY_MS;
}

function average(nums: number[]): number | null {
    if (nums.length === 0) {
        return null;
    }
    return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10;
}

function median(nums: number[]): number | null {
    if (nums.length === 0) {
        return null;
    }
    const sorted = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const value = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
    return Math.round(value * 10) / 10;
}

export interface ProjectAnalytics {
    projectKey: string;
    issueVelocity: {
        closedLast7Days: number;
        closedLast30Days: number;
        avgDaysToResolveLast30Days: number | null;
    };
    staleness: {
        openIssueCount: number;
        medianDaysSinceUpdate: number | null;
    };
    meetingNotes: {
        tasksCreatedLast30Days: number;
        tasksCreatedTotal: number;
        tasksCompleted: number;
    };
    vcsActivity: {
        autonomousUpdatesLast30Days: number;
        lastAutonomousUpdateAt: string | null;
    };
    progress: {
        // A trend, not just a single-period count: compares the last 30 days'
        // closed-issue count against the 30 days before that, so "how soon do
        // things get shipped" has a direction, not just a snapshot.
        velocityTrend: 'accelerating' | 'slowing' | 'steady' | 'unknown';
        closedPrevious30Days: number;
        // A single average is easily skewed by one very old outlier issue;
        // the median says what resolving a *typical* issue actually looks like.
        medianDaysToResolveLast30Days: number | null;
        workloadByAssignee: Array<{ assigneeName: string; openCount: number; overdueCount: number }>;
        // The complement of workloadByAssignee: who's actually closing issues,
        // not just who's holding open ones - "different ways of seeing how
        // the team works" means both a capacity view and a throughput view,
        // not one standing in for the other. A plain count, not a ranked
        // score - deliberately not framed as a leaderboard.
        contributionByAssignee: Array<{ assigneeName: string; closedLast30Days: number }>;
    };
    backlog: {
        // Whether the project is getting ahead of its own new work or falling
        // behind it - a closed-issue count alone can't say that on its own,
        // since a quiet project closing 2 issues a month is "healthy" if it
        // also only creates 1, and in trouble if it creates 10.
        createdLast30Days: number;
        closedLast30Days: number;
        netChange: number;
        // A simple linear projection from the current 30-day net-shrink rate
        // ("if this pace holds") - not a model, and silent (clearing: false)
        // whenever the backlog isn't actually shrinking, rather than
        // guessing a date that would never come.
        forecast: { clearing: true; daysToClear: number } | { clearing: false };
    };
    openIssuesByType: Array<{ issueType: string; count: number }>;
    // A single issue can carry more than one risk kind at once (e.g. overdue
    // AND unassigned) - these counts are per finding, the same unit
    // deliveryRisk/check.ts already reports in the Overview tab, not per
    // distinct issue, so they won't necessarily sum to openIssueCount.
    riskBreakdown: Record<'overdue' | 'no-owner' | 'stalled' | 'blocked', number>;
    sources: Array<{ kind: string; id: string; fetchedAt: string }>;
}

// work.md's own evidence rule applies here too: every figure is computed
// from a real read (Jira JQL, or Gina's own action log), never estimated,
// and every answer says when it was fetched. "How soon do projects get
// updates" is answered from three angles at once, matching how the
// developer asked it: issue throughput (Jira), the meeting-notes-to-task
// pipeline (Phase 4.4), and autonomous VCS reactions (Phase 4.5/S12) -
// each is a different kind of "update" and conflating them into one number
// would hide which lever actually moves the needle for a given project.
export async function getProjectAnalytics(projectKey: string): Promise<ProjectAnalytics> {
    const fetchedAt = new Date().toISOString();

    const resolvedIssues = await searchIssues(
        `project = "${projectKey}" AND statusCategory = Done AND resolutiondate >= -${WINDOW_DAYS}d`,
        ['resolutiondate', 'created', 'assignee'],
        100,
    );
    let closedLast7Days = 0;
    const resolveDurations: number[] = [];
    for (const issue of resolvedIssues) {
        const resolved = issue.fields?.resolutiondate;
        const created = issue.fields?.created;
        if (!resolved) {
            continue;
        }
        if (daysBetween(resolved, fetchedAt) <= 7) {
            closedLast7Days += 1;
        }
        if (created) {
            resolveDurations.push(daysBetween(created, resolved));
        }
    }

    const openIssues = await searchIssues(
        `project = "${projectKey}" AND statusCategory != Done`,
        ['updated', 'assignee', 'duedate', 'issuetype'],
        100,
    );

    const createdIssuesLast30Days = await searchIssues(
        `project = "${projectKey}" AND created >= -${WINDOW_DAYS}d`,
        [],
        100,
    );

    const issueTypeMap = new Map<string, number>();
    for (const issue of openIssues) {
        const issueType: string = issue.fields?.issuetype?.name ?? 'Unknown';
        issueTypeMap.set(issueType, (issueTypeMap.get(issueType) ?? 0) + 1);
    }
    const openIssuesByType = [...issueTypeMap.entries()]
        .map(([issueType, count]) => ({ issueType, count }))
        .sort((a, b) => b.count - a.count);
    const daysSinceUpdate = openIssues
        .map((issue) => issue.fields?.updated)
        .filter((updated): updated is string => Boolean(updated))
        .map((updated) => daysBetween(updated, fetchedAt));

    const previousPeriodResolved = await searchIssues(
        `project = "${projectKey}" AND statusCategory = Done AND resolutiondate >= -${WINDOW_DAYS * 2}d AND resolutiondate < -${WINDOW_DAYS}d`,
        [],
        100,
    );

    const now = new Date(fetchedAt);
    const workloadMap = new Map<string, { openCount: number; overdueCount: number }>();
    for (const issue of openIssues) {
        const assigneeName: string = issue.fields?.assignee?.displayName ?? 'Unassigned';
        const entry = workloadMap.get(assigneeName) ?? { openCount: 0, overdueCount: 0 };
        entry.openCount += 1;
        const dueDate = issue.fields?.duedate;
        if (dueDate && new Date(dueDate) < now) {
            entry.overdueCount += 1;
        }
        workloadMap.set(assigneeName, entry);
    }
    const workloadByAssignee = [...workloadMap.entries()]
        .map(([assigneeName, counts]) => ({ assigneeName, ...counts }))
        .sort((a, b) => b.overdueCount - a.overdueCount || b.openCount - a.openCount);

    const contributionMap = new Map<string, number>();
    for (const issue of resolvedIssues) {
        const assigneeName: string = issue.fields?.assignee?.displayName ?? 'Unassigned';
        contributionMap.set(assigneeName, (contributionMap.get(assigneeName) ?? 0) + 1);
    }
    const contributionByAssignee = [...contributionMap.entries()]
        .map(([assigneeName, closedLast30Days]) => ({ assigneeName, closedLast30Days }))
        .sort((a, b) => b.closedLast30Days - a.closedLast30Days);

    const risks = await getDeliveryRisks(projectKey);
    const riskBreakdown: ProjectAnalytics['riskBreakdown'] = { overdue: 0, 'no-owner': 0, stalled: 0, blocked: 0 };
    for (const risk of risks) {
        riskBreakdown[risk.risk] += 1;
    }

    const activity = await listAllActivity();

    const notesCreateEntries = activity.filter((a) => (
        a.entry.actor.startsWith(MEETING_NOTES_ACTOR_PREFIX)
        && a.entry.actionType === 'createIssue'
        && a.entry.status === 'executed'
        && a.entry.target.kind === 'project'
        && a.entry.target.id === projectKey
    ));
    const notesCreatedLast30Days = notesCreateEntries.filter((a) => daysBetween(a.entry.at, fetchedAt) <= WINDOW_DAYS).length;
    const notesIssueKeys = notesCreateEntries
        .map((a) => (a.entry.inverse as { issueKey?: string } | undefined)?.issueKey)
        .filter((key): key is string => Boolean(key));
    let tasksCompleted = 0;
    if (notesIssueKeys.length > 0) {
        const createdIssues = await searchIssues(
            `key in (${notesIssueKeys.join(',')})`,
            ['status'],
            notesIssueKeys.length,
        );
        tasksCompleted = createdIssues.filter((issue) => issue.fields?.status?.statusCategory?.key === 'done').length;
    }

    const vcsEntries = activity.filter((a) => (
        a.entry.actor.startsWith(VCS_WEBHOOK_ACTOR_PREFIX)
        && a.entry.target.kind === 'issue'
        && a.entry.target.id.startsWith(`${projectKey}-`)
    ));
    const vcsLast30Days = vcsEntries.filter((a) => daysBetween(a.entry.at, fetchedAt) <= WINDOW_DAYS);
    const lastVcsAt = vcsEntries.reduce<string | null>((latest, a) => (
        !latest || a.entry.at > latest ? a.entry.at : latest
    ), null);

    const netChange = createdIssuesLast30Days.length - resolvedIssues.length;
    let backlogForecast: ProjectAnalytics['backlog']['forecast'] = { clearing: false };
    if (netChange < 0) {
        const shrinkPerDay = Math.abs(netChange) / WINDOW_DAYS;
        if (shrinkPerDay > 0 && openIssues.length > 0) {
            backlogForecast = { clearing: true, daysToClear: Math.ceil(openIssues.length / shrinkPerDay) };
        }
    }

    let velocityTrend: 'accelerating' | 'slowing' | 'steady' | 'unknown' = 'unknown';
    if (resolvedIssues.length > 0 || previousPeriodResolved.length > 0) {
        if (previousPeriodResolved.length === 0) {
            velocityTrend = resolvedIssues.length > 0 ? 'accelerating' : 'unknown';
        } else if (resolvedIssues.length > previousPeriodResolved.length * 1.1) {
            velocityTrend = 'accelerating';
        } else if (resolvedIssues.length < previousPeriodResolved.length * 0.9) {
            velocityTrend = 'slowing';
        } else {
            velocityTrend = 'steady';
        }
    }

    return {
        projectKey,
        issueVelocity: {
            closedLast7Days,
            closedLast30Days: resolvedIssues.length,
            avgDaysToResolveLast30Days: average(resolveDurations),
        },
        staleness: {
            openIssueCount: openIssues.length,
            medianDaysSinceUpdate: median(daysSinceUpdate),
        },
        meetingNotes: {
            tasksCreatedLast30Days: notesCreatedLast30Days,
            tasksCreatedTotal: notesCreateEntries.length,
            tasksCompleted,
        },
        vcsActivity: {
            autonomousUpdatesLast30Days: vcsLast30Days.length,
            lastAutonomousUpdateAt: lastVcsAt,
        },
        progress: {
            velocityTrend,
            closedPrevious30Days: previousPeriodResolved.length,
            medianDaysToResolveLast30Days: median(resolveDurations),
            workloadByAssignee,
            contributionByAssignee,
        },
        backlog: {
            createdLast30Days: createdIssuesLast30Days.length,
            closedLast30Days: resolvedIssues.length,
            netChange,
            forecast: backlogForecast,
        },
        openIssuesByType,
        riskBreakdown,
        sources: [{ kind: 'issue', id: `${projectKey} (JQL)`, fetchedAt }],
    };
}
