import { searchIssues } from '../../context/jira';
import { Source } from '../../llm/types';

export interface ProjectStatusResult {
    projectKey: string;
    totalIssues: number;
    byStatusCategory: { toDo: number; inProgress: number; done: number };
    overdueCount: number;
    unassignedCount: number;
    codeStatusMessage: string;
    sources: Source[];
}

const STATUS_CATEGORY_MAP: Record<string, keyof ProjectStatusResult['byStatusCategory']> = {
    new: 'toDo',
    indeterminate: 'inProgress',
    done: 'done',
};

// work.md Phase 3.2: answers "how's this project going?" from Jira data,
// always sourced with a fetch time. Deliberately Jira-only (Tier A, as-app) -
// a per-issue Teamwork Graph check (Tier B, as-user - src/context/graph.ts)
// is not attempted here: it would mean one Graph call per issue, and spikes
// S2/S11 already confirmed this site's GitHub connection makes that query
// fail for every issue, not just some (a real platform bug, not a gap in
// this code - see docs/spikes.md). Attempting it project-wide would only add
// latency with no chance of succeeding on this site. For one issue's code
// status specifically, use the work-sync action (Phase 3.1) instead.
export async function getProjectStatus(projectKey: string): Promise<ProjectStatusResult> {
    const fetchedAt = new Date().toISOString();
    const jql = `project = "${projectKey}" ORDER BY updated DESC`;
    const issues = await searchIssues(jql, ['status', 'assignee', 'duedate'], 100);

    const byStatusCategory = { toDo: 0, inProgress: 0, done: 0 };
    let overdueCount = 0;
    let unassignedCount = 0;
    const today = new Date();

    for (const issue of issues) {
        const categoryKey: string | undefined = issue.fields?.status?.statusCategory?.key;
        const bucket = categoryKey ? STATUS_CATEGORY_MAP[categoryKey] : undefined;
        if (bucket) {
            byStatusCategory[bucket] += 1;
        }

        if (!issue.fields?.assignee) {
            unassignedCount += 1;
        }

        const dueDate = issue.fields?.duedate;
        if (dueDate && bucket !== 'done' && new Date(dueDate) < today) {
            overdueCount += 1;
        }
    }

    return {
        projectKey,
        totalIssues: issues.length,
        byStatusCategory,
        overdueCount,
        unassignedCount,
        codeStatusMessage: "no code data connected: project-wide status is Jira data only - check a specific issue's code status with the work-sync action instead.",
        sources: [{ kind: 'issue', id: projectKey, fetchedAt }],
    };
}
