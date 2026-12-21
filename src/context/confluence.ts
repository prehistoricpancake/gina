import api, { route } from '@forge/api';

export async function getPage(pageId: string): Promise<any> {
    const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
    if (res.status === 404) {
        return null;
    }
    if (!res.ok) {
        throw new Error(`getPage(${pageId}) failed: ${res.status}`);
    }
    return res.json();
}

// Phase 4.1: resolves a human-entered space key to its id (and confirms
// Gina can actually read it) before it's saved as a project's notes space.
export async function getSpaceByKey(spaceKey: string): Promise<any | null> {
    const res = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?keys=${spaceKey}`);
    if (!res.ok) {
        throw new Error(`getSpaceByKey(${spaceKey}) failed: ${res.status}`);
    }
    const body = await res.json();
    return body.results?.[0] ?? null;
}

export interface ConfluenceSpaceSummary { key: string; name: string; id: string }

// Phase 7's easier onboarding: a real dropdown of the user's own Confluence
// spaces for "choose your meeting notes space", instead of asking them to
// type a space key from memory. Personal spaces are excluded client-side -
// a meeting-notes space is almost always a team space, and listing every
// individual's personal space would just add noise to the picker.
export async function listConfluenceSpaces(): Promise<ConfluenceSpaceSummary[]> {
    const res = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?status=current&limit=100&sort=name`);
    if (!res.ok) {
        throw new Error(`listConfluenceSpaces failed: ${res.status}`);
    }
    const body = await res.json();
    return (body.results ?? [])
        .filter((s: any) => s.type !== 'personal')
        .map((s: any) => ({ key: s.key, name: s.name, id: s.id }));
}

function escapeCql(text: string): string {
    return text.replace(/"/g, '\\"');
}

export interface ConfluenceSearchResult { id: string; title: string; excerpt: string; url: string }

// The chat tab's own "search Confluence for context" tool - Gina previously
// could only read one specific page a trigger already knew about (meeting
// notes); this lets her go find a *relevant* page (a runbook, a decision,
// a requirements doc) for an open-ended question, the same way
// searchIssues lets her go find relevant Jira issues. Text-matches title
// and body via CQL, not a page id a caller already has to know.
export async function searchConfluencePages(queryText: string, limit = 5): Promise<ConfluenceSearchResult[]> {
    const cql = `type = page AND text ~ "${escapeCql(queryText)}" order by lastmodified desc`;
    const res = await api.asApp().requestConfluence(
        route`/wiki/rest/api/search?cql=${cql}&limit=${limit}&excerpt=highlight`
    );
    if (!res.ok) {
        throw new Error(`searchConfluencePages failed: ${res.status}`);
    }
    const body = await res.json();
    return (body.results ?? []).map((r: any) => ({
        id: r.content?.id ?? '',
        title: r.title,
        excerpt: r.excerpt,
        url: r.url,
    }));
}

// Phase 4.2's scheduled fallback: pages created in a space, newest first.
// Dedup against store/dedup.ts's same (kind, id, version) record the live
// page-event trigger uses, so neither path double-processes a page.
export async function listRecentPagesInSpace(spaceId: string, limit = 25): Promise<any[]> {
    const res = await api.asApp().requestConfluence(
        route`/wiki/api/v2/spaces/${spaceId}/pages?sort=-created-date&limit=${limit}&body-format=storage`
    );
    if (!res.ok) {
        throw new Error(`listRecentPagesInSpace(${spaceId}) failed: ${res.status}`);
    }
    const body = await res.json();
    return body.results ?? [];
}
