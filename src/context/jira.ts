import api, { route } from '@forge/api';
import { getSettings } from '../store/settings';

export interface JiraProjectSummary { key: string; name: string; id: string }

// Phase 7's easier onboarding: lets the first-run checklist offer a real
// dropdown of the user's own Jira projects instead of asking them to type a
// project key from memory. action=browse matches what "track this project"
// actually needs - a project the user can see issues in, not necessarily
// administer.
export async function listJiraProjects(): Promise<JiraProjectSummary[]> {
    const res = await api.asApp().requestJira(route`/rest/api/3/project/search?maxResults=100&action=browse&orderBy=name`);
    if (!res.ok) {
        throw new Error(`listJiraProjects failed: ${res.status}`);
    }
    const body = await res.json();
    return (body.values ?? []).map((p: any) => ({ key: p.key, name: p.name, id: p.id }));
}

export async function getIssue(issueIdOrKey: string): Promise<any> {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueIdOrKey}`);
    if (res.status === 404) {
        return null;
    }
    if (!res.ok) {
        throw new Error(`getIssue(${issueIdOrKey}) failed: ${res.status}`);
    }
    return res.json();
}

// Phase 4.4: picking a default issue type to create meeting-notes tasks
// under, without hardcoding an id that varies per project/site.
export async function getProjectIssueTypes(projectIdOrKey: string): Promise<Array<{ id: string; name: string; subtask: boolean }>> {
    const res = await api.asApp().requestJira(route`/rest/api/3/project/${projectIdOrKey}`);
    if (!res.ok) {
        throw new Error(`getProjectIssueTypes(${projectIdOrKey}) failed: ${res.status}`);
    }
    const body = await res.json();
    return body.issueTypes ?? [];
}

const DEFAULT_TASK_TYPE_NAMES = ['Task', 'Story'];

// Shared by anything that creates a plain task-like issue without a
// caller-supplied type (meeting-notes task proposals, the Phase 7.1 "Try
// Gina" sample issue): prefers a non-subtask "Task"/"Story" type, falling
// back to whatever non-subtask type the project actually has, rather than
// hardcoding an id that varies per project/site.
export async function pickDefaultIssueTypeId(projectKey: string): Promise<string | null> {
    const issueTypes = await getProjectIssueTypes(projectKey);
    const nonSubtask = issueTypes.filter((t) => !t.subtask);
    for (const name of DEFAULT_TASK_TYPE_NAMES) {
        const match = nonSubtask.find((t) => t.name.toLowerCase() === name.toLowerCase());
        if (match) {
            return match.id;
        }
    }
    return nonSubtask[0]?.id ?? null;
}

// Tier A as-app JQL search. Capped at maxResults (default 100, the same
// single-page limit as store/actionLog.ts's listPendingActions) - a project
// bigger than that undercounts rather than erroring; Phase 8.2's "too large,
// narrowing scope" batching still needs to be built for real pagination.
export async function searchIssues(jql: string, fields: string[], maxResults = 100): Promise<any[]> {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jql, fields, maxResults }),
    });
    if (!res.ok) {
        throw new Error(`searchIssues(${jql}) failed: ${res.status}`);
    }
    const body = await res.json();
    return body.issues ?? [];
}

// Sprint health's Tier A reads, via the Jira Software Agile REST API
// (confirmed routes/scopes against the current API spec, not guessed:
// read:board-scope:jira-software + read:project:jira for boards,
// read:sprint:jira-software for sprints, read:sprint:jira-software +
// read:issue-details:jira + read:jql:jira for sprint issues).
export interface JiraBoard { id: number; name: string; type: string }
export interface JiraSprint { id: number; name: string; goal?: string; startDate?: string; endDate?: string }

export async function getBoardsForProject(projectKey: string): Promise<JiraBoard[]> {
    const res = await api.asApp().requestJira(route`/rest/agile/1.0/board?projectKeyOrId=${projectKey}`);
    if (!res.ok) {
        throw new Error(`getBoardsForProject(${projectKey}) failed: ${res.status}`);
    }
    const body = await res.json();
    return body.values ?? [];
}

// Returns null when the board has no active sprint, or isn't a Scrum board
// at all (Jira returns 400 for the latter) - both are "no active sprint
// right now," not an error, same silence-by-default rule as deliveryRisk.
export async function getActiveSprint(boardId: number): Promise<JiraSprint | null> {
    const res = await api.asApp().requestJira(route`/rest/agile/1.0/board/${boardId}/sprint?state=active`);
    if (res.status === 400) {
        return null;
    }
    if (!res.ok) {
        throw new Error(`getActiveSprint(${boardId}) failed: ${res.status}`);
    }
    const body = await res.json();
    return body.values?.[0] ?? null;
}

export async function getSprintIssues(boardId: number, sprintId: number): Promise<any[]> {
    const res = await api.asApp().requestJira(
        route`/rest/software/1.0/board/${boardId}/sprint/${sprintId}/issue?fields=status`
    );
    if (!res.ok) {
        throw new Error(`getSprintIssues(${boardId}, ${sprintId}) failed: ${res.status}`);
    }
    const body = await res.json();
    return body.issues ?? [];
}

// A project's first board's active sprint, or null - the same "where would
// a newly created issue land" question createIssue.ts needs to actually
// place the issue, and meeting-notes/chat proposals need to describe it
// before a human approves anything. Silent (null), not an error, on a
// Kanban board (no sprints at all) or a Scrum board with nothing running -
// same rule getActiveSprint already follows.
export async function getActiveSprintForProject(projectKey: string): Promise<JiraSprint | null> {
    const boards = await getBoardsForProject(projectKey);
    if (boards.length === 0) {
        return null;
    }
    return getActiveSprint(boards[0].id);
}

// The specific board a project has settings.boardId tracking, if any -
// a project can have several boards, and guessing "the first one the API
// happens to list" can place a new issue on the wrong one. Falls back to
// getActiveSprintForProject's "first board" behaviour when no board has
// been explicitly tracked yet.
export async function getActiveSprintForTrackedBoard(projectKey: string): Promise<JiraSprint | null> {
    const settings = await getSettings(projectKey);
    if (!settings.boardId) {
        return getActiveSprintForProject(projectKey);
    }
    return getActiveSprint(settings.boardId);
}

export async function addIssueToSprint(sprintId: number, issueKey: string): Promise<void> {
    const res = await api.asApp().requestJira(route`/rest/agile/1.0/sprint/${sprintId}/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ issues: [issueKey] }),
    });
    if (!res.ok) {
        throw new Error(`addIssueToSprint(${sprintId}, ${issueKey}) failed: ${res.status}`);
    }
}
