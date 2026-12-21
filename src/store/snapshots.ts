import { kvs } from '@forge/kvs';

const PREFIX = 'snapshot';

// Cached Graph (or any slow-to-fetch) query result, so skills don't hit the
// Graph on every read and can show the user how fresh the data is
// (work.md's status-skill requirement to say how old an answer is).
export interface Snapshot<T> {
    data: T;
    fetchedAt: string;
}

export async function getSnapshot<T>(kind: string, id: string): Promise<Snapshot<T> | undefined> {
    const key = `${PREFIX}:${kind}:${id}`;
    const stored = await kvs.get<Snapshot<T>>(key);
    return stored ?? undefined;
}

export async function setSnapshot<T>(kind: string, id: string, data: T, fetchedAt: string = new Date().toISOString()): Promise<void> {
    const key = `${PREFIX}:${kind}:${id}`;
    const snapshot: Snapshot<T> = { data, fetchedAt };
    await kvs.set(key, snapshot);
}
