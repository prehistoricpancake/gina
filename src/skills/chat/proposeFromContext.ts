import { getIssue, getBoardsForProject, pickDefaultIssueTypeId, getActiveSprintForTrackedBoard } from '../../context/jira';
import * as executor from '../../actions/executor';
import { Source } from '../../llm/types';

export interface ProposeFromContextResult {
    ok: boolean;
    actionId?: string;
    outcome?: string;
    error?: string;
}

// A document the user uploaded or pasted into Ask Gina is real evidence,
// but only ever "weak" evidence on its own (work.md rule 6) - these always
// go through the same propose()/gate pipeline as every other write, so a
// human still approves before anything reaches Jira. Mirrors the Confluence
// meeting-notes skills' propose() calls, just with a 'document' source
// instead of a 'page' read, since the context came from the chat, not a
// Confluence page Gina fetched itself.
function documentSource(): Source {
    return { kind: 'document', id: 'chat-uploaded-document', fetchedAt: new Date().toISOString() };
}

export async function proposeCreateSprintFromChat(
    projectKey: string,
    name: string,
    goal: string | undefined,
    actor: string
): Promise<ProposeFromContextResult> {
    const boards = await getBoardsForProject(projectKey);
    if (boards.length === 0) {
        return { ok: false, error: `No Scrum board found for project "${projectKey}" - can't create a sprint there.` };
    }
    const result = await executor.propose({
        action: { type: 'createSprint', input: { name, originBoardId: boards[0].id, goal } },
        projectKey,
        target: { kind: 'project', id: projectKey },
        sources: [documentSource()],
        actor,
    });
    return { ok: true, actionId: result.actionId, outcome: result.decision.outcome };
}

export async function proposeCreateTaskFromChat(
    projectKey: string,
    summary: string,
    description: string | undefined,
    actor: string
): Promise<ProposeFromContextResult> {
    const issueTypeId = await pickDefaultIssueTypeId(projectKey);
    if (!issueTypeId) {
        return { ok: false, error: `No usable issue type found for project "${projectKey}".` };
    }
    const activeSprint = await getActiveSprintForTrackedBoard(projectKey).catch(() => null);
    const preview = activeSprint
        ? `Will be created in ${projectKey} and added to the active sprint "${activeSprint.name}"`
        : `Will be created in ${projectKey} - no active sprint, so it'll land in the backlog`;
    const result = await executor.propose({
        action: { type: 'createIssue', input: { projectKey, issueTypeId, summary, description: description ?? '' } },
        projectKey,
        target: { kind: 'project', id: projectKey },
        sources: [documentSource()],
        actor,
        preview,
    });
    return { ok: true, actionId: result.actionId, outcome: result.decision.outcome };
}

export async function proposeTaskUpdateFromChat(
    issueKey: string,
    body: string,
    actor: string
): Promise<ProposeFromContextResult> {
    const issue = await getIssue(issueKey);
    if (!issue) {
        return { ok: false, error: `Issue "${issueKey}" was not found.` };
    }
    const now = new Date().toISOString();
    const result = await executor.propose({
        action: { type: 'comment', input: { issueKey, body } },
        projectKey: issue.fields.project.key,
        target: { kind: 'issue', id: issueKey },
        sources: [documentSource(), { kind: 'issue', id: issueKey, fetchedAt: now }],
        actor,
    });
    return { ok: true, actionId: result.actionId, outcome: result.decision.outcome };
}
