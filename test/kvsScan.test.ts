jest.mock('@forge/kvs', () => ({
    kvs: { query: jest.fn() },
    WhereConditions: { beginsWith: jest.fn((prefix: string) => ({ beginsWith: prefix })) },
}));

import { kvs } from '@forge/kvs';
import { scanByPrefix } from '../src/store/kvsScan';

const mockQuery = kvs.query as jest.Mock;

function chainFor(getMany: jest.Mock) {
    const limited = { getMany, cursor: jest.fn().mockReturnValue({ getMany }) };
    return { where: jest.fn().mockReturnValue({ limit: jest.fn().mockReturnValue(limited) }) };
}

beforeEach(() => {
    mockQuery.mockReset();
});

describe('store/kvsScan scanByPrefix', () => {
    it('returns every result from a single page when there is no nextCursor', async () => {
        const getMany = jest.fn().mockResolvedValue({
            results: [{ key: 'a:1', value: 1 }, { key: 'a:2', value: 2 }],
        });
        mockQuery.mockReturnValue(chainFor(getMany));

        const results = await scanByPrefix('a:');

        expect(results).toEqual([{ key: 'a:1', value: 1 }, { key: 'a:2', value: 2 }]);
        expect(getMany).toHaveBeenCalledTimes(1);
    });

    it('follows nextCursor until it is absent, collecting results from every page', async () => {
        const getMany = jest.fn()
            .mockResolvedValueOnce({ results: [{ key: 'a:1', value: 1 }], nextCursor: 'c1' })
            .mockResolvedValueOnce({ results: [{ key: 'a:2', value: 2 }], nextCursor: 'c2' })
            .mockResolvedValueOnce({ results: [{ key: 'a:3', value: 3 }] });
        mockQuery.mockReturnValue(chainFor(getMany));

        const results = await scanByPrefix('a:');

        expect(results).toEqual([
            { key: 'a:1', value: 1 },
            { key: 'a:2', value: 2 },
            { key: 'a:3', value: 3 },
        ]);
        expect(getMany).toHaveBeenCalledTimes(3);
    });

    it('requests the maximum page size (100) on every call', async () => {
        const limit = jest.fn().mockReturnValue({ getMany: jest.fn().mockResolvedValue({ results: [] }), cursor: jest.fn() });
        const where = jest.fn().mockReturnValue({ limit });
        mockQuery.mockReturnValue({ where });

        await scanByPrefix('a:');

        expect(limit).toHaveBeenCalledWith(100);
    });

    it('returns an empty array when nothing matches the prefix', async () => {
        const getMany = jest.fn().mockResolvedValue({ results: [] });
        mockQuery.mockReturnValue(chainFor(getMany));

        expect(await scanByPrefix('nothing:')).toEqual([]);
    });
});
