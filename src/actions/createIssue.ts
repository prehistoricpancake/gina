import api, { route } from '@forge/api';
import { toAdfDoc } from './adf';
import * as comment from './comment';
import { getActiveSprintForTrackedBoard, addIssueToSprint } from '../context/jira';

export interface CreateIssueInput {
    projectKey: string;
    issueTypeId: string;
    summary: string;
    description?: string;
    // A brand-new issue has no watchers yet - nothing in Jira's own
    // notification scheme would tell anyone it exists. An @ mention comment
    // is the one guaranteed Jira-native notification (a real email, per
    // their own preferences) a newly created issue can carry, the same
    // mechanism followUp/nudge.ts already relies on for the same reason.
    mentionAccountId?: string;
}

export interface CreateIssueInverse {
    issueKey: string;
    // The issue's fields.updated right after creation. Undo refuses to
    // delete if this has moved since - someone touched the issue in the
    // meantime (Phase 2.3's "undo only succeeds if nothing changed").
    updatedTimestamp: string;
}

export async function execute(input: CreateIssueInput): Promise<{ result: { issueKey: string; sprintName: string | null }; inverse: CreateIssueInverse }> {
    const fields: Record<string, unknown> = {
        project: { key: input.projectKey },
        issuetype: { id: input.issueTypeId },
        summary: input.summary,
    };
    if (input.description) {
        fields.description = toAdfDoc(input.description);
    }

    const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
    });
    if (!res.ok) {
        throw new Error(`createIssue(${input.projectKey}) failed: ${res.status}`);
    }
    const created = await res.json();

    const issueRes = await api.asApp().requestJira(route`/rest/api/3/issue/${created.key}?fields=updated`);
    if (!issueRes.ok) {
        throw new Error(`createIssue(${created.key}) could not confirm creation: ${issueRes.status}`);
    }
    const issue = await issueRes.json();

    // Without this, a newly created issue sits in the backlog, invisible on
    // a Scrum board that only shows the active sprint - which looked like
    // "approved issues never make it to the board." Best-effort: the issue
    // itself is already real and created, so a failure here (a flaky call,
    // a board/sprint lookup error) falls back to the backlog rather than
    // failing the whole approval.
    let sprintName: string | null = null;
    try {
        const sprint = await getActiveSprintForTrackedBoard(input.projectKey);
        if (sprint) {
            await addIssueToSprint(sprint.id, created.key);
            sprintName = sprint.name;
        }
    } catch {
        sprintName = null;
    }

    // Best-effort, same reasoning as the sprint placement above: the issue
    // itself is already real, so a failed notification comment shouldn't
    // fail the whole creation - it would just mean no guaranteed Jira
    // notification went out for this one issue, same as before this existed.
    if (input.mentionAccountId) {
        try {
            await comment.execute({
                issueKey: created.key,
                body: 'you were suggested as the assignee for this - confirm or reassign as needed.',
                mention: { accountId: input.mentionAccountId, text: 'there' },
            });
        } catch {
            // no-op - see above
        }
    }

    return {
        result: { issueKey: created.key, sprintName },
        inverse: { issueKey: created.key, updatedTimestamp: issue.fields?.updated },
    };
}

// Undoing a create deletes the issue outright - safe only because nothing
// else has touched it since. Refuses once the issue's fields.updated has
// moved past what creation left it at, rather than silently clobbering
// whatever a human (or another skill) has since done to it.
export async function invert(inverse: CreateIssueInverse): Promise<void> {
    const issueRes = await api.asApp().requestJira(route`/rest/api/3/issue/${inverse.issueKey}?fields=updated`);
    if (issueRes.status === 404) {
        return; // already gone - nothing to undo
    }
    if (!issueRes.ok) {
        throw new Error(`createIssue undo: could not re-check ${inverse.issueKey}: ${issueRes.status}`);
    }
    const issue = await issueRes.json();
    if (issue.fields?.updated !== inverse.updatedTimestamp) {
        throw new Error(`createIssue undo: ${inverse.issueKey} has been modified since it was created - refusing to delete`);
    }

    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${inverse.issueKey}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) {
        throw new Error(`createIssue undo: delete ${inverse.issueKey} failed: ${res.status}`);
    }
}
