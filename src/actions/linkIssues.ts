import api, { route } from '@forge/api';

export interface LinkIssuesInput {
    inwardIssueKey: string;
    outwardIssueKey: string;
    linkTypeName: string; // e.g. "Blocks", "Relates"
}

export interface LinkIssuesInverse {
    linkId: string;
}

interface JiraIssueLink {
    id: string;
    type: { name: string };
    outwardIssue?: { key: string };
}

export async function execute(input: LinkIssuesInput): Promise<{ inverse: LinkIssuesInverse }> {
    const res = await api.asApp().requestJira(route`/rest/api/3/issueLink`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            type: { name: input.linkTypeName },
            inwardIssue: { key: input.inwardIssueKey },
            outwardIssue: { key: input.outwardIssueKey },
        }),
    });
    if (!res.ok) {
        throw new Error(`linkIssues(${input.inwardIssueKey}->${input.outwardIssueKey}) failed: ${res.status}`);
    }

    // The create-link response body is empty by design (per the API's own
    // docs); find the new link's id by re-fetching one side's issuelinks.
    const linkRes = await api.asApp().requestJira(route`/rest/api/3/issue/${input.inwardIssueKey}?fields=issuelinks`);
    if (!linkRes.ok) {
        throw new Error(`linkIssues: could not re-fetch issuelinks for ${input.inwardIssueKey}: ${linkRes.status}`);
    }
    const issue = await linkRes.json();
    const links: JiraIssueLink[] = issue.fields?.issuelinks ?? [];
    const created = links.find((link) =>
        link.type?.name === input.linkTypeName && link.outwardIssue?.key === input.outwardIssueKey
    );
    if (!created) {
        throw new Error(`linkIssues: created link not found when re-fetching ${input.inwardIssueKey}`);
    }

    return { inverse: { linkId: created.id } };
}

// A link has no mutable body to drift, unlike a comment or a page version -
// its only state is "does it still exist", and the 404-tolerant delete
// below already treats "someone removed it already" as a no-op success.
// That is this action's full Phase 2.3 "nothing changed since the write"
// check; no extra read is needed first.
export async function invert(inverse: LinkIssuesInverse): Promise<void> {
    const res = await api.asApp().requestJira(route`/rest/api/3/issueLink/${inverse.linkId}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) {
        throw new Error(`linkIssues undo: delete link ${inverse.linkId} failed: ${res.status}`);
    }
}
