import { searchIssues } from '../../context/jira';
import { Finding, dropUnsourced } from '../../llm/types';

export type DeliveryRiskKind = 'overdue' | 'no-owner' | 'stalled' | 'blocked';

export interface DeliveryRiskFinding extends Finding {
    issueKey: string;
    risk: DeliveryRiskKind;
    reason: string;
}

const STALLED_AFTER_DAYS = 14;
// Jira's default link type pair ("Blocks" / inward "is blocked by"). A site
// can rename or add link types; this only recognises the common default,
// per work.md's "a few plain rules", not a general link-type mapper.
const BLOCKED_BY_INWARD_LABEL = 'is blocked by';

interface IssueLink {
    type?: { inward?: string };
    inwardIssue?: { key: string; fields?: { status?: { statusCategory?: { key?: string } } } };
}

function daysSince(dateString: string, now: Date): number {
    return (now.getTime() - new Date(dateString).getTime()) / 86_400_000;
}

// work.md Phase 3.3: a few plain rules, silent when the data needed for a
// rule is missing (no due date -> not checked for overdue; no issuelinks
// field -> not checked for blocked/stalled-with-no-linked-work), never a
// guess. Read-only: flags risks, proposes nothing - there is no "fix" action
// for most of these, only a human decision.
export async function getDeliveryRisks(projectKey: string): Promise<DeliveryRiskFinding[]> {
    const fetchedAt = new Date().toISOString();
    const now = new Date();
    const issues = await searchIssues(
        `project = "${projectKey}" AND statusCategory != Done ORDER BY updated ASC`,
        ['status', 'assignee', 'duedate', 'updated', 'issuelinks'],
        100
    );

    const findings: DeliveryRiskFinding[] = [];

    for (const issue of issues) {
        const issueKey: string = issue.key;
        const sources = [{ kind: 'issue' as const, id: issueKey, fetchedAt }];
        const categoryKey: string | undefined = issue.fields?.status?.statusCategory?.key;

        const dueDate = issue.fields?.duedate;
        if (dueDate && new Date(dueDate) < now) {
            findings.push({ issueKey, risk: 'overdue', reason: `Due ${dueDate} and not yet done.`, sources });
        }

        if (!issue.fields?.assignee) {
            findings.push({ issueKey, risk: 'no-owner', reason: 'No assignee.', sources });
        }

        const links: IssueLink[] = issue.fields?.issuelinks ?? [];

        if (categoryKey === 'indeterminate' && issue.fields?.updated) {
            const idleDays = Math.floor(daysSince(issue.fields.updated, now));
            if (idleDays > STALLED_AFTER_DAYS && links.length === 0) {
                findings.push({
                    issueKey,
                    risk: 'stalled',
                    reason: `In progress but not updated in ${idleDays} days, with no linked work.`,
                    sources,
                });
            }
        }

        const blocker = links.find(
            (link) =>
                link.type?.inward === BLOCKED_BY_INWARD_LABEL &&
                link.inwardIssue &&
                link.inwardIssue.fields?.status?.statusCategory?.key !== 'done'
        );
        if (blocker?.inwardIssue) {
            findings.push({
                issueKey,
                risk: 'blocked',
                reason: `Blocked by ${blocker.inwardIssue.key}, which isn't done yet.`,
                sources,
            });
        }
    }

    return dropUnsourced(findings);
}
