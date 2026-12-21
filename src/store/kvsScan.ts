import { kvs, WhereConditions } from '@forge/kvs';

export interface ScanResult<T> {
    key: string;
    value: T;
}

// kvs.query().getMany() defaults to a 10-item page (up to 100 with
// .limit()) and returns a nextCursor whenever more results exist - a single
// getMany() call was silently missing everything past the first page, which
// is why the approval queue and activity feed stayed stuck at whatever the
// first page happened to hold. This is the one place that follows the
// cursor to the end; every key-prefix scan in store/ should go through it
// instead of calling kvs.query() directly.
export async function scanByPrefix<T>(prefix: string): Promise<ScanResult<T>[]> {
    const results: ScanResult<T>[] = [];
    let cursor: string | undefined;
    do {
        let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
        if (cursor) {
            query = query.cursor(cursor);
        }
        const page = await query.getMany();
        results.push(...(page.results as ScanResult<T>[]));
        cursor = page.nextCursor;
    } while (cursor);
    return results;
}
