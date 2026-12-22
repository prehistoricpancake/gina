import api, { route } from '@forge/api';
import { pickDefaultIssueTypeId } from '../context/jira';

export interface TransitionIssueInput {
    issueKey: string;
    transitionId: string;
    // The status the proposal assumed the issue was in when the evidence was
    // gathered (Phase 2.3's "re-check state immediately before writing").
    // When given and no longer true, execute() refuses rather than let Jira's
    // own transition-legality check be the only guard.
    expectedCurrentStatusName?: string;
    // The human-readable status this transitionId actually leads to (Jira's
    // own transitions API already returns it as `to.name` - see
    // findTransitionTo()'s `toName`). Purely for display - the Approval
    // queue card has nothing else to show besides a numeric transitionId
    // without this, so every caller should pass it when it has one.
    targetStatusName?: string;
}

export interface TransitionIssueInverse {
    issueKey: string;
    previousStatusName: string;
    // The status the forward transition actually left the issue in. Undo
    // checks this against the current status first (Phase 2.3's "undo only
    // succeeds if nothing changed since the write") and refuses otherwise.
    newStatusName: string;
}

interface JiraTransition {
    id: string;
    to: { name: string };
}

async function getStatusName(issueKey: string): Promise<string> {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=status`);
    if (!res.ok) {
        throw new Error(`transitionIssue(${issueKey}) could not read status: ${res.status}`);
    }
    const issue = await res.json();
    return issue.fields?.status?.name;
}

async function getTransitions(issueKey: string): Promise<JiraTransition[]> {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/transitions`);
    if (!res.ok) {
        throw new Error(`getTransitions(${issueKey}) failed: ${res.status}`);
    }
    const body = await res.json();
    return body.transitions ?? [];
}

// A transitionIssue proposal can outlive the issue it names - by the time a
// human approves it, the issue it targeted may never have existed at all
// (e.g. a PR referenced a key that was never actually created) or may have
// been deleted since the proposal was queued. Rather than fail the approval
// outright, recreate it in the same project (Jira assigns it a new key -
// there's no way to force a specific one) and, if the proposal named a
// target status, move it straight there. The approval still does something
// useful instead of just erroring on a key that's gone.
async function recreateAndTransition(input: TransitionIssueInput): Promise<{ inverse: TransitionIssueInverse }> {
    const projectKey = input.issueKey.split('-')[0];
    const issueTypeId = await pickDefaultIssueTypeId(projectKey);
    if (!issueTypeId) {
        throw new Error(`transitionIssue(${input.issueKey}): issue does not exist and no issue type could be found to recreate it in project "${projectKey}"`);
    }

    const createRes = await api.asApp().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            fields: {
                project: { key: projectKey },
                issuetype: { id: issueTypeId },
                summary: `Recreated: ${input.issueKey} was referenced but never created`,
            },
        }),
    });
    if (!createRes.ok) {
        throw new Error(`transitionIssue(${input.issueKey}): issue did not exist and recreating it failed: ${createRes.status}`);
    }
    const created = await createRes.json();
    const newIssueKey: string = created.key;

    const previousStatusName = await getStatusName(newIssueKey);

    if (input.targetStatusName && input.targetStatusName !== previousStatusName) {
        const transitions = await getTransitions(newIssueKey);
        const match = transitions.find((t) => t.to?.name === input.targetStatusName);
        if (match) {
            const transRes = await api.asApp().requestJira(route`/rest/api/3/issue/${newIssueKey}/transitions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ transition: { id: match.id } }),
            });
            if (!transRes.ok) {
                throw new Error(`transitionIssue(${newIssueKey}): created the issue but could not move it to "${input.targetStatusName}": ${transRes.status}`);
            }
        }
    }

    const newStatusName = await getStatusName(newIssueKey);
    return { inverse: { issueKey: newIssueKey, previousStatusName, newStatusName } };
}

export async function execute(input: TransitionIssueInput): Promise<{ inverse: TransitionIssueInverse }> {
    const statusRes = await api.asApp().requestJira(route`/rest/api/3/issue/${input.issueKey}?fields=status`);
    if (statusRes.status === 404) {
        return recreateAndTransition(input);
    }
    if (!statusRes.ok) {
        throw new Error(`transitionIssue(${input.issueKey}) could not read status: ${statusRes.status}`);
    }
    const previousStatusName: string = (await statusRes.json()).fields?.status?.name;
    if (input.expectedCurrentStatusName && previousStatusName !== input.expectedCurrentStatusName) {
        throw new Error(`transitionIssue(${input.issueKey}): current status is "${previousStatusName}", expected "${input.expectedCurrentStatusName}" - refusing to transition stale state`);
    }

    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${input.issueKey}/transitions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transition: { id: input.transitionId } }),
    });
    if (!res.ok) {
        throw new Error(`transitionIssue(${input.issueKey}) failed: ${res.status}`);
    }

    const newStatusName = await getStatusName(input.issueKey);

    return { inverse: { issueKey: input.issueKey, previousStatusName, newStatusName } };
}

// Looks up a transition from the issue's current (post-move) state back to
// its previous status by name. Workflows aren't guaranteed to allow this - a
// one-way workflow has no such transition - and when none exists, undo must
// be refused rather than silently doing nothing.
export async function invert(inverse: TransitionIssueInverse): Promise<void> {
    const currentStatusName = await getStatusName(inverse.issueKey);
    if (currentStatusName !== inverse.newStatusName) {
        throw new Error(`transitionIssue undo: ${inverse.issueKey} is now "${currentStatusName}" (expected "${inverse.newStatusName}") - it has changed since the write, refusing to undo`);
    }

    const transitions = await getTransitions(inverse.issueKey);
    const back = transitions.find((t) => t.to?.name === inverse.previousStatusName);
    if (!back) {
        throw new Error(`transitionIssue undo: no transition from the current status back to "${inverse.previousStatusName}" for ${inverse.issueKey}`);
    }
    await execute({ issueKey: inverse.issueKey, transitionId: back.id });
}
