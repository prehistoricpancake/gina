import { getBoardsForProject, getActiveSprint, getSprintIssues } from '../../context/jira';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface SprintHealth {
    active: boolean;
    sprintName?: string;
    goal?: string;
    daysRemaining?: number;
    totalIssues?: number;
    doneIssues?: number;
    completionPercent?: number;
    // A simple linear projection (completionPercent / elapsedFraction), not a
    // model - "if the pace holds" is the whole claim. Left undefined before
    // 15% of the sprint has elapsed, since extrapolating from a near-empty
    // sample is noise, not a forecast.
    projectedCompletionPercent?: number;
    atRisk: boolean;
    atRiskReason?: string;
    sources: Array<{ kind: string; id: string; fetchedAt: string }>;
}

function daysBetween(earlier: string, later: string): number {
    return (new Date(later).getTime() - new Date(earlier).getTime()) / DAY_MS;
}

// "How to make sprints better" starts with knowing, honestly, whether the
// current one is on track - a plain rule, same spirit as deliveryRisk: only
// flags at-risk when both signals agree (most of the sprint's time has
// passed AND completion is still low), never from one weak signal alone,
// and stays silent (atRisk: false) on a healthy or non-existent sprint
// rather than guessing. Picks the project's first board - multi-board
// projects are rare and out of scope for this first pass.
export async function getSprintHealth(projectKey: string): Promise<SprintHealth> {
    const fetchedAt = new Date().toISOString();
    const boards = await getBoardsForProject(projectKey);
    if (boards.length === 0) {
        return { active: false, atRisk: false, sources: [{ kind: 'issue', id: `${projectKey} (no board)`, fetchedAt }] };
    }

    const board = boards[0];
    const sprint = await getActiveSprint(board.id);
    if (!sprint) {
        return { active: false, atRisk: false, sources: [{ kind: 'issue', id: `${projectKey} board ${board.id}`, fetchedAt }] };
    }

    const issues = await getSprintIssues(board.id, sprint.id);
    const totalIssues = issues.length;
    const doneIssues = issues.filter((i) => i.fields?.status?.statusCategory?.key === 'done').length;
    const completionPercent = totalIssues > 0 ? Math.round((doneIssues / totalIssues) * 100) : 0;

    let daysRemaining: number | undefined;
    let projectedCompletionPercent: number | undefined;
    let atRisk = false;
    let atRiskReason: string | undefined;
    if (sprint.endDate) {
        daysRemaining = Math.max(0, Math.round(daysBetween(fetchedAt, sprint.endDate)));
        if (sprint.startDate) {
            const totalSprintDays = daysBetween(sprint.startDate, sprint.endDate);
            const elapsedFraction = totalSprintDays > 0 ? 1 - (daysBetween(fetchedAt, sprint.endDate) / totalSprintDays) : 0;
            if (elapsedFraction >= 0.15 && totalIssues > 0) {
                projectedCompletionPercent = Math.round(completionPercent / elapsedFraction);
            }
            if (elapsedFraction > 0.7 && completionPercent < 50 && totalIssues > 0) {
                atRisk = true;
                atRiskReason = `${completionPercent}% done with ${daysRemaining} day(s) left in the sprint.`;
            }
        }
    }

    return {
        active: true,
        sprintName: sprint.name,
        goal: sprint.goal,
        daysRemaining,
        totalIssues,
        doneIssues,
        completionPercent,
        projectedCompletionPercent,
        atRisk,
        atRiskReason,
        sources: [{ kind: 'issue', id: `${projectKey} sprint "${sprint.name}"`, fetchedAt }],
    };
}
