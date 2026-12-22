import { getIssue } from '../../context/jira';
import { getDevelopmentArtifacts } from '../../context/graph';
import * as executor from '../../actions/executor';
import { Source } from '../../llm/types';
import { DONE_STATUS_NAMES, findTransitionTo } from './transitions';

export interface WorkSyncResult {
    issueKey: string;
    message: string;
    proposed: boolean;
    decision?: { outcome: string; reason: string };
}

// work.md Phase 3.1: on evidence of a merged pull request, propose the
// status change through the real pipeline (gate -> executor) rather than
// writing directly. This can only run from a live user invocation (a Rovo
// agent/mcp action click, or a Gina-home button) - the Teamwork Graph has no
// as-app access, so there is no way to check code status from an
// unattended scheduled trigger (see src/context/graph.ts and
// docs/spikes.md's requestTeamworkGraph note). That rules out "on a merge
// event" as true background automation; the practical equivalent here is
// "on request, from someone actually using Gina."
export async function checkWorkSync(issueKey: string, cloudId: string, actor: string): Promise<WorkSyncResult> {
    const issue = await getIssue(issueKey);
    if (!issue) {
        return { issueKey, message: `No issue found for key ${issueKey}.`, proposed: false };
    }

    const currentStatusName: string = issue.fields?.status?.name;
    if (DONE_STATUS_NAMES.includes(currentStatusName)) {
        return { issueKey, message: `${issueKey} is already "${currentStatusName}" - nothing to sync.`, proposed: false };
    }

    const graphResult = await getDevelopmentArtifacts(issue.id, cloudId);
    if (graphResult.artifacts === null) {
        return {
            issueKey,
            message: 'No code data connected: the Teamwork Graph could not return reliable development data for this issue.',
            proposed: false,
        };
    }

    const mergedPr = graphResult.artifacts.find((a) => a.__typename === 'ExternalPullRequest' && a.status === 'MERGED');
    if (!mergedPr) {
        return { issueKey, message: `No merged pull request found for ${issueKey} yet.`, proposed: false };
    }

    const transition = await findTransitionTo(issueKey, DONE_STATUS_NAMES);
    if (!transition) {
        return {
            issueKey,
            message: `Found a merged pull request for ${issueKey}, but no "Done"-like transition is available from "${currentStatusName}".`,
            proposed: false,
        };
    }

    const now = new Date().toISOString();
    const sources: Source[] = [
        { kind: 'issue', id: issueKey, fetchedAt: now },
        { kind: 'pull-request', id: mergedPr.url ?? mergedPr.title ?? 'unknown', fetchedAt: now, label: mergedPr.title },
    ];

    const proposeResult = await executor.propose({
        action: {
            type: 'transitionIssue',
            input: { issueKey, transitionId: transition.id, expectedCurrentStatusName: currentStatusName, targetStatusName: transition.toName },
        },
        projectKey: issue.fields.project.key,
        target: { kind: 'issue', id: issueKey },
        sources,
        actor,
    });

    return {
        issueKey,
        message: `Found a merged pull request ("${mergedPr.title ?? mergedPr.url}") for ${issueKey}. Proposed moving it to "${transition.toName}" - gate outcome: ${proposeResult.decision.outcome} (${proposeResult.decision.reason}).`,
        proposed: true,
        decision: proposeResult.decision,
    };
}
