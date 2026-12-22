// Every finding a skill produces must point back to real data it came from
// (work.md Phase 1.4): an issue key, page id, pull request id or Graph object
// id, plus when that data was fetched. A finding with no source is dropped
// before it reaches a skill's output - it is treated as unsupported, not data.
export interface Source {
    // 'document' is a user-supplied reference document (e.g. an upload in
    // the Ask Gina chat) - real evidence the gate still counts, but always
    // only "weak" on its own (work.md rule 6: untrusted text alone is never
    // enough to act on), never a Jira/Confluence read Gina fetched itself.
    kind: 'issue' | 'page' | 'pull-request' | 'graph-object' | 'document';
    id: string;
    fetchedAt: string;
    // A human-readable description of this specific source, when the id
    // alone isn't one - an issue key or page id reads fine on its own, but a
    // pull request's id is a URL, which tells a reviewer nothing about which
    // PR actually backs the proposal until they click through. Optional so
    // every other Source kind (and any entry logged before this existed)
    // keeps working with no label at all.
    label?: string;
}

export interface Finding {
    sources: Source[];
    [key: string]: unknown;
}

export function dropUnsourced<T extends Finding>(findings: T[]): T[] {
    return findings.filter((finding) => Array.isArray(finding.sources) && finding.sources.length > 0);
}
