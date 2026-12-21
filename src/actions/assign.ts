import api, { route } from '@forge/api';

export interface AssignInput {
    issueKey: string;
    accountId: string | null; // null unassigns
    // The assignee the proposal assumed was current. When given and no
    // longer true, execute() refuses rather than silently reassigning away
    // from a change made in the meantime (Phase 2.3's stale-state check).
    expectedPreviousAccountId?: string | null;
}

export interface AssignInverse {
    issueKey: string;
    previousAccountId: string | null;
    // The value we actually set. Undo refuses if the assignee has changed
    // since (Phase 2.3's "undo only succeeds if nothing changed").
    newAccountId: string | null;
}

export async function execute(input: AssignInput): Promise<{ inverse: AssignInverse }> {
    const issueRes = await api.asApp().requestJira(route`/rest/api/3/issue/${input.issueKey}?fields=assignee`);
    if (!issueRes.ok) {
        throw new Error(`assign(${input.issueKey}) could not read current assignee: ${issueRes.status}`);
    }
    const issue = await issueRes.json();
    const previousAccountId: string | null = issue.fields?.assignee?.accountId ?? null;
    if (input.expectedPreviousAccountId !== undefined && previousAccountId !== input.expectedPreviousAccountId) {
        throw new Error(`assign(${input.issueKey}): current assignee has changed since the proposal was made - refusing to reassign stale state`);
    }

    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${input.issueKey}/assignee`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: input.accountId }),
    });
    if (!res.ok) {
        throw new Error(`assign(${input.issueKey}) failed: ${res.status}`);
    }

    return { inverse: { issueKey: input.issueKey, previousAccountId, newAccountId: input.accountId } };
}

export async function invert(inverse: AssignInverse): Promise<void> {
    const issueRes = await api.asApp().requestJira(route`/rest/api/3/issue/${inverse.issueKey}?fields=assignee`);
    if (!issueRes.ok) {
        throw new Error(`assign undo: could not re-check ${inverse.issueKey}: ${issueRes.status}`);
    }
    const issue = await issueRes.json();
    const currentAccountId: string | null = issue.fields?.assignee?.accountId ?? null;
    if (currentAccountId !== inverse.newAccountId) {
        throw new Error(`assign undo: ${inverse.issueKey}'s assignee has changed since the write - refusing to undo`);
    }

    await execute({ issueKey: inverse.issueKey, accountId: inverse.previousAccountId });
}
