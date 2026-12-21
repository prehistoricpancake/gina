import api, { route } from '@forge/api';

export interface SetDueDateInput {
    issueKey: string;
    dueDate: string | null; // YYYY-MM-DD, null clears it
    // The due date the proposal assumed was current. When given and no
    // longer true, execute() refuses (Phase 2.3's stale-state check).
    expectedPreviousDueDate?: string | null;
}

export interface SetDueDateInverse {
    issueKey: string;
    previousDueDate: string | null;
    // The value we actually set. Undo refuses if the due date has changed
    // since (Phase 2.3's "undo only succeeds if nothing changed").
    newDueDate: string | null;
}

export async function execute(input: SetDueDateInput): Promise<{ inverse: SetDueDateInverse }> {
    const issueRes = await api.asApp().requestJira(route`/rest/api/3/issue/${input.issueKey}?fields=duedate`);
    if (!issueRes.ok) {
        throw new Error(`setDueDate(${input.issueKey}) could not read current due date: ${issueRes.status}`);
    }
    const issue = await issueRes.json();
    const previousDueDate: string | null = issue.fields?.duedate ?? null;
    if (input.expectedPreviousDueDate !== undefined && previousDueDate !== input.expectedPreviousDueDate) {
        throw new Error(`setDueDate(${input.issueKey}): current due date has changed since the proposal was made - refusing to write stale state`);
    }

    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${input.issueKey}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { duedate: input.dueDate } }),
    });
    if (!res.ok) {
        throw new Error(`setDueDate(${input.issueKey}) failed: ${res.status}`);
    }

    return { inverse: { issueKey: input.issueKey, previousDueDate, newDueDate: input.dueDate } };
}

export async function invert(inverse: SetDueDateInverse): Promise<void> {
    const issueRes = await api.asApp().requestJira(route`/rest/api/3/issue/${inverse.issueKey}?fields=duedate`);
    if (!issueRes.ok) {
        throw new Error(`setDueDate undo: could not re-check ${inverse.issueKey}: ${issueRes.status}`);
    }
    const issue = await issueRes.json();
    const currentDueDate: string | null = issue.fields?.duedate ?? null;
    if (currentDueDate !== inverse.newDueDate) {
        throw new Error(`setDueDate undo: ${inverse.issueKey}'s due date has changed since the write - refusing to undo`);
    }

    await execute({ issueKey: inverse.issueKey, dueDate: inverse.previousDueDate });
}
