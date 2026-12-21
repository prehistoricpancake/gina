import api, { route } from '@forge/api';

// Plain, named statuses a "merged PR" should move an issue toward. No
// workflow is guaranteed to have one of these; findTransitionTo() looks for
// whichever is actually reachable from the issue's current status. Shared
// between the chat-triggered work-sync skill and the VCS webhook handler.
export const DONE_STATUS_NAMES = ['Done', 'Closed', 'Resolved'];

// What "work has started" should look like when a PR opens against an issue
// still sitting in a To Do-like status - same "whichever is actually
// reachable" matching as DONE_STATUS_NAMES.
export const IN_PROGRESS_STATUS_NAMES = ['In Progress', 'In Review'];

interface JiraTransition {
    id: string;
    to: { name: string };
}

export async function findTransitionTo(issueKey: string, targetNames: string[]): Promise<{ id: string; toName: string } | null> {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`);
    if (!res.ok) {
        return null;
    }
    const body = await res.json();
    const transitions: JiraTransition[] = body.transitions ?? [];
    const match = transitions.find((t) => targetNames.includes(t.to?.name));
    return match ? { id: match.id, toName: match.to.name } : null;
}
