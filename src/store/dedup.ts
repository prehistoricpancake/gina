import { kvs } from '@forge/kvs';

const PREFIX = 'dedup';

// Returns true if this (kind, id) has already been processed at this version
// or a newer one. Jira issues use fields.updated (ISO string) as version;
// Confluence pages use version.number; Bitbucket PRs use updatedOn.
export async function isDuplicate(kind: string, id: string, version: string | number): Promise<boolean> {
    const key = `${PREFIX}:${kind}:${id}`;
    const seen = await kvs.get(key);
    if (seen === undefined || seen === null) {
        return false;
    }
    const seenNum = Number(seen);
    const versionNum = Number(version);
    if (!Number.isNaN(seenNum) && !Number.isNaN(versionNum)) {
        return seenNum >= versionNum;
    }
    return String(seen) >= String(version);
}

export async function markSeen(kind: string, id: string, version: string | number): Promise<void> {
    const key = `${PREFIX}:${kind}:${id}`;
    await kvs.set(key, version);
}
