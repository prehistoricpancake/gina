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

// A merged PR normally proposes DONE_STATUS_NAMES (see vcsWebhook.ts), but a
// title, description, or branch name that's explicitly marked work-in-
// progress or draft says the author doesn't consider the work finished,
// regardless of whether the branch happened to merge - honor that signal
// over the generic "merge means done" assumption rather than contradict the
// author's own words. Deliberately narrow (checked once, against a short,
// unambiguous word list) - this is a targeted override for one specific
// mismatch, not a general-purpose intent classifier reading free text.
const WIP_SIGNAL_PATTERN = /\b(wip|work[\s-]in[\s-]progress|draft|do[\s-]not[\s-]merge|dnm)\b/i;

export function isMarkedWorkInProgress(text: string): boolean {
    return WIP_SIGNAL_PATTERN.test(text);
}

// What a merged PR should actually propose, after checking for that
// override. Only meant to be called from the merged path (vcsWebhook.ts
// never calls this for an opened PR) - an opened PR already proposes
// IN_PROGRESS_STATUS_NAMES on its own, so there's nothing to downgrade.
export function targetStatusNamesFor(defaultNames: string[], textToScan: string): string[] {
    return isMarkedWorkInProgress(textToScan) ? IN_PROGRESS_STATUS_NAMES : defaultNames;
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
