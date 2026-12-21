import { getDeliveryRisks } from '../deliveryRisk/check';
import { getIssue } from '../../context/jira';
import * as executor from '../../actions/executor';

export interface NudgeProposal {
    issueKey: string;
    assigneeAccountId: string;
    actionId: string;
    outcome: string;
}

export interface NudgeResult {
    projectKey: string;
    proposed: NudgeProposal[];
    skippedUnassigned: string[];
}

// "Send follow-up emails" without an external email service or losing
// Runs-on-Atlassian eligibility: an @ mention in a Jira comment fires the
// mentioned person's own Jira email notification (confirmed via the current
// Forge events reference's avi:jira:mentioned:comment payload, not assumed) -
// a real email, sent by Jira itself, with zero egress from this app. Only
// nudges overdue/stalled issues (an assignee can actually act on those) -
// blocked issues are excluded, since the assignee isn't the one holding
// things up. Every nudge still goes through the real propose()/gate
// pipeline, same as every other write in this app.
export async function proposeFollowUps(projectKey: string, actor: string): Promise<NudgeResult> {
    const risks = await getDeliveryRisks(projectKey);
    const actionable = risks.filter((f) => f.risk === 'overdue' || f.risk === 'stalled');

    const seen = new Set<string>();
    const proposed: NudgeProposal[] = [];
    const skippedUnassigned: string[] = [];

    for (const finding of actionable) {
        if (seen.has(finding.issueKey)) {
            continue; // an issue can be both overdue and stalled - nudge once
        }
        seen.add(finding.issueKey);

        const issue = await getIssue(finding.issueKey);
        const assigneeAccountId = issue?.fields?.assignee?.accountId;
        if (!assigneeAccountId) {
            skippedUnassigned.push(finding.issueKey);
            continue;
        }
        const assigneeName = issue.fields.assignee.displayName ?? 'there';

        const result = await executor.propose({
            action: {
                type: 'comment',
                input: {
                    issueKey: finding.issueKey,
                    body: `this issue is ${finding.risk} (${finding.reason}) - could you add an update or flag a blocker?`,
                    mention: { accountId: assigneeAccountId, text: assigneeName },
                },
            },
            projectKey,
            target: { kind: 'issue', id: finding.issueKey },
            sources: finding.sources,
            actor,
        });
        proposed.push({ issueKey: finding.issueKey, assigneeAccountId, actionId: result.actionId, outcome: result.decision.outcome });
    }

    return { projectKey, proposed, skippedUnassigned };
}
