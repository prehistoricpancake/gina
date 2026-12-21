// Parses Confluence storage-format page bodies for the meeting notes skill.
// Shapes confirmed empirically against a real page (see docs/spikes.md S4),
// not from the public docs, which don't show this structure.

export interface ParsedTask {
    id: string | null;
    uuid: string | null;
    status: string | null;
    text: string;
    mentionAccountIds: string[];
}

export interface ParsedDecision {
    state: string | null;
}

function stripTags(html: string): string {
    return html
        .replace(/<ac:link>[\s\S]*?<\/ac:link>/g, (link) => {
            const accountId = extractAccountIds(link)[0];
            return accountId ? `@mention(${accountId})` : '';
        })
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function extractAccountIds(xml: string): string[] {
    return [...xml.matchAll(/ri:account-id="([^"]+)"/g)].map((m) => m[1]);
}

function tagText(xml: string, tag: string): string | null {
    const match = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`));
    return match ? match[1] : null;
}

// A task with no <ac:link> inside its body is unassigned (work.md Phase 4.3:
// "plain names without a mention stay unassigned, who?").
export function parseTasks(storageBody: string): ParsedTask[] {
    const taskBlocks = [...storageBody.matchAll(/<ac:task>[\s\S]*?<\/ac:task>/g)].map((m) => m[0]);

    return taskBlocks.map((block) => {
        const body = tagText(block, 'ac:task-body') ?? '';
        return {
            id: tagText(block, 'ac:task-id'),
            uuid: tagText(block, 'ac:task-uuid'),
            status: tagText(block, 'ac:task-status'),
            text: stripTags(body),
            mentionAccountIds: extractAccountIds(body),
        };
    });
}

// Returns every @ mention account id anywhere on the page, not just in tasks
// (e.g. the Participants/Discussion topics sections of the meeting template).
export function parseMentions(storageBody: string): string[] {
    const links = storageBody.match(/<ac:link>[\s\S]*?<\/ac:link>/g) ?? [];
    return links.flatMap(extractAccountIds);
}

// Best-effort: this template's "Decisions" section is an ADF-extension macro
// (ac:adf-node type="decision-item"), not plain storage markup, and only
// carries a state attribute in what we've inspected so far - no decision text
// extraction yet. Revisit once a page with real decision content is seen.
export function parseDecisions(storageBody: string): ParsedDecision[] {
    const items = [...storageBody.matchAll(/<ac:adf-node type="decision-item"[\s\S]*?<\/ac:adf-node>/g)].map(
        (m) => m[0]
    );
    return items.map((item) => {
        const stateMatch = item.match(/<ac:adf-attribute key="state">([^<]*)<\/ac:adf-attribute>/);
        return { state: stateMatch ? stateMatch[1] : null };
    });
}
