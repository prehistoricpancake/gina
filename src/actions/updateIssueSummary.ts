import api, { route } from '@forge/api';

export interface UpdateIssueSummaryInput {
    issueKey: string;
    summary: string;
    // The summary the proposal assumed was current. When given and no longer
    // true, execute() refuses rather than overwrite a title someone has
    // since changed by hand (Phase 2.3's stale-state check).
    expectedPreviousSummary?: string;
}

export interface UpdateIssueSummaryInverse {
    issueKey: string;
    previousSummary: string;
    // The value actually written. Undo refuses if the summary has changed
    // since (Phase 2.3's "undo only succeeds if nothing changed").
    newSummary: string;
}

async function getSummary(issueKey: string): Promise<string> {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary`);
    if (!res.ok) {
        throw new Error(`updateIssueSummary(${issueKey}) could not read current summary: ${res.status}`);
    }
    const issue = await res.json();
    return issue.fields?.summary ?? '';
}

export async function execute(input: UpdateIssueSummaryInput): Promise<{ inverse: UpdateIssueSummaryInverse }> {
    const previousSummary = await getSummary(input.issueKey);
    if (input.expectedPreviousSummary !== undefined && previousSummary !== input.expectedPreviousSummary) {
        throw new Error(`updateIssueSummary(${input.issueKey}): summary has changed since the proposal was made - refusing to write stale state`);
    }

    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${input.issueKey}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { summary: input.summary } }),
    });
    if (!res.ok) {
        throw new Error(`updateIssueSummary(${input.issueKey}) failed: ${res.status}`);
    }

    return { inverse: { issueKey: input.issueKey, previousSummary, newSummary: input.summary } };
}

export async function invert(inverse: UpdateIssueSummaryInverse): Promise<void> {
    const currentSummary = await getSummary(inverse.issueKey);
    if (currentSummary !== inverse.newSummary) {
        throw new Error(`updateIssueSummary undo: ${inverse.issueKey}'s summary has changed since the write - refusing to undo`);
    }

    await execute({ issueKey: inverse.issueKey, summary: inverse.previousSummary });
}
