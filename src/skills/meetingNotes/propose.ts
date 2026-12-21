import { getPage } from '../../context/confluence';
import { searchIssues, pickDefaultIssueTypeId, getActiveSprintForTrackedBoard } from '../../context/jira';
import { parseTasks } from './parse';
import * as executor from '../../actions/executor';
import { Source } from '../../llm/types';

export interface MeetingNotesProposal {
    taskText: string;
    kind: 'createIssue' | 'comment';
    actionId: string;
    outcome: string;
}

export interface MeetingNotesProposeResult {
    pageId: string;
    taskCount: number;
    proposals: MeetingNotesProposal[];
}

function escapeJql(text: string): string {
    return text.replace(/"/g, '\\"');
}

async function findMatchingOpenIssue(projectKey: string, taskText: string): Promise<{ key: string } | null> {
    if (!taskText.trim()) {
        return null;
    }
    const jql = `project = "${projectKey}" AND statusCategory != Done AND summary ~ "${escapeJql(taskText)}"`;
    const issues = await searchIssues(jql, ['summary'], 1);
    return issues[0] ? { key: issues[0].key } : null;
}

// work.md Phase 4.4: for every open (incomplete) action item on a meeting
// notes page, propose a new task or an update to a matching open issue -
// never writes directly, always through actions/executor.ts's propose().
// Every proposal keeps its source sentence and page link. A task with no
// @ mention is low-confidence about who owns it - the proposal asks that
// question in its own text rather than guessing an assignee. No action
// items on the page means no output, not an empty "nothing to do" result.
export async function proposeMeetingNotesTasks(pageId: string, projectKey: string, actor: string): Promise<MeetingNotesProposeResult> {
    const page = await getPage(pageId);
    if (!page) {
        return { pageId, taskCount: 0, proposals: [] };
    }

    const body = page.body?.storage?.value ?? '';
    const tasks = parseTasks(body).filter((t) => t.status !== 'complete');
    if (tasks.length === 0) {
        return { pageId, taskCount: 0, proposals: [] };
    }

    const pageLink: string = page._links?.webui ?? `Confluence page ${pageId}`;
    const fetchedAt = new Date().toISOString();
    const proposals: MeetingNotesProposal[] = [];

    for (const task of tasks) {
        const sources: Source[] = [{ kind: 'page', id: pageId, fetchedAt }];
        const existing = await findMatchingOpenIssue(projectKey, task.text);

        if (existing) {
            const result = await executor.propose({
                action: {
                    type: 'comment',
                    input: { issueKey: existing.key, body: `From meeting notes (${pageLink}): "${task.text}"` },
                },
                projectKey,
                target: { kind: 'issue', id: existing.key },
                sources,
                actor,
            });
            proposals.push({ taskText: task.text, kind: 'comment', actionId: result.actionId, outcome: result.decision.outcome });
            continue;
        }

        const issueTypeId = await pickDefaultIssueTypeId(projectKey);
        if (!issueTypeId) {
            continue; // no usable issue type found in this project - silent, not a guess
        }

        const whoQuestion = task.mentionAccountIds.length > 0
            ? `Suggested assignee (from the @ mention): accountId ${task.mentionAccountIds[0]}`
            : 'Unassigned - who should take this?';
        const description = `${task.text}\n\nFrom meeting notes: ${pageLink}\n\n${whoQuestion}`;

        const activeSprint = await getActiveSprintForTrackedBoard(projectKey).catch(() => null);
        const preview = activeSprint
            ? `Will be created in ${projectKey} and added to the active sprint "${activeSprint.name}"`
            : `Will be created in ${projectKey} - no active sprint, so it'll land in the backlog`;

        const mentionAccountId = task.mentionAccountIds[0];
        const result = await executor.propose({
            action: {
                type: 'createIssue',
                input: { projectKey, issueTypeId, summary: task.text.slice(0, 255), description, mentionAccountId },
            },
            projectKey,
            target: { kind: 'project', id: projectKey },
            sources,
            actor,
            preview,
        });
        proposals.push({ taskText: task.text, kind: 'createIssue', actionId: result.actionId, outcome: result.decision.outcome });
    }

    return { pageId, taskCount: tasks.length, proposals };
}
