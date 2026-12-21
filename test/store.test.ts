jest.mock('@forge/kvs', () => ({
    kvs: {
        get: jest.fn(),
        set: jest.fn(),
        query: jest.fn(),
    },
    WhereConditions: {
        beginsWith: jest.fn((prefix: string) => ({ beginsWith: prefix })),
    },
}));

import { kvs } from '@forge/kvs';
import { getSettings, setSettings, findProjectByNotesSpaceId, listProjectsWithNotesSpace } from '../src/store/settings';
import { appendActionLogEntry, getActionLog, listPendingActions, listRecentActivity } from '../src/store/actionLog';
import { getSnapshot, setSnapshot } from '../src/store/snapshots';

const mockGet = kvs.get as jest.Mock;
const mockSet = kvs.set as jest.Mock;
const mockQuery = kvs.query as jest.Mock;

// scanByPrefix() calls kvs.query().where(...).limit(100), then - only once a
// cursor is known - .cursor(cursor), before .getMany() either way. These
// helpers build a mock chain matching that shape: a single page (no
// nextCursor) or several pages (each one's nextCursor leading to the next).
function mockSinglePageQuery(mockQuery: jest.Mock, results: Array<{ key: string; value: unknown }>) {
    mockMultiPageQuery(mockQuery, [results]);
}

function mockMultiPageQuery(mockQuery: jest.Mock, pages: Array<Array<{ key: string; value: unknown }>>) {
    let call = 0;
    const getMany = jest.fn().mockImplementation(() => {
        const results = pages[call] ?? [];
        call += 1;
        const nextCursor = call < pages.length ? `cursor-${call}` : undefined;
        return Promise.resolve({ results, nextCursor });
    });
    const limited = { getMany, cursor: jest.fn().mockReturnValue({ getMany }) };
    mockQuery.mockReturnValue({ where: jest.fn().mockReturnValue({ limit: jest.fn().mockReturnValue(limited) }) });
}

describe('store/settings', () => {
    beforeEach(() => {
        mockGet.mockReset();
        mockSet.mockReset();
    });

    it('returns default settings when none are stored', async () => {
        mockGet.mockResolvedValue(undefined);
        const settings = await getSettings('MOBL');
        expect(settings).toEqual({ actionLevels: {}, protectedScope: [], shadowMode: false });
    });

    it('merges stored settings over the defaults', async () => {
        mockGet.mockResolvedValue({ notesSpaceKey: 'TEAM', actionLevels: { comment: 'auto' }, protectedScope: ['billing'] });
        const settings = await getSettings('MOBL');
        expect(settings).toEqual({
            notesSpaceKey: 'TEAM',
            actionLevels: { comment: 'auto' },
            protectedScope: ['billing'],
            shadowMode: false,
        });
    });

    it('preserves a stored shadowMode value instead of defaulting it back to false', async () => {
        mockGet.mockResolvedValue({ actionLevels: {}, protectedScope: [], shadowMode: true });
        const settings = await getSettings('MOBL');
        expect(settings.shadowMode).toBe(true);
    });

    it('setSettings writes under a namespaced key', async () => {
        const settings = { actionLevels: {}, protectedScope: [] };
        await setSettings('MOBL', settings);
        expect(mockSet).toHaveBeenCalledWith('settings:MOBL', settings);
    });

    it('findProjectByNotesSpaceId finds the project whose notesSpaceId matches', async () => {
        mockSinglePageQuery(mockQuery, [
            { key: 'settings:MOBL', value: { notesSpaceId: '111', actionLevels: {}, protectedScope: [] } },
            { key: 'settings:PLAT', value: { notesSpaceId: '999', actionLevels: {}, protectedScope: [] } },
        ]);

        expect(await findProjectByNotesSpaceId('999')).toBe('PLAT');
        expect(await findProjectByNotesSpaceId('000')).toBeNull();
    });

    it('listProjectsWithNotesSpace returns only projects with a notes space configured', async () => {
        const withSpace = { notesSpaceId: '111', actionLevels: {}, protectedScope: [] };
        const withoutSpace = { actionLevels: {}, protectedScope: [] };
        mockSinglePageQuery(mockQuery, [
            { key: 'settings:MOBL', value: withSpace },
            { key: 'settings:PLAT', value: withoutSpace },
        ]);

        const entries = await listProjectsWithNotesSpace();
        expect(entries).toEqual([{ projectKey: 'MOBL', settings: withSpace }]);
    });

    it('listProjectsWithNotesSpace follows kvs past the first page of results', async () => {
        const page1 = { notesSpaceId: '111', actionLevels: {}, protectedScope: [] };
        const page2 = { notesSpaceId: '222', actionLevels: {}, protectedScope: [] };
        mockMultiPageQuery(mockQuery, [
            [{ key: 'settings:MOBL', value: page1 }],
            [{ key: 'settings:PLAT', value: page2 }],
        ]);

        const entries = await listProjectsWithNotesSpace();
        expect(entries.map((e) => e.projectKey).sort()).toEqual(['MOBL', 'PLAT']);
    });
});

describe('store/actionLog', () => {
    beforeEach(() => {
        mockGet.mockReset();
        mockSet.mockReset();
    });

    it('returns an empty log when nothing has been recorded', async () => {
        mockGet.mockResolvedValue(undefined);
        expect(await getActionLog('act-1')).toEqual([]);
    });

    it('appends entries rather than overwriting prior history', async () => {
        const firstEntry = { actionType: 'comment', status: 'proposed' as const, target: { kind: 'issue', id: 'MOBL-58' }, actor: 'gina', at: '2026-12-20T09:00:00.000Z' };
        const secondEntry = { actionType: 'comment', status: 'executed' as const, target: { kind: 'issue', id: 'MOBL-58' }, inverse: { deleteCommentId: 'c1' }, actor: 'gina', at: '2026-12-20T09:05:00.000Z' };

        mockGet.mockResolvedValueOnce(undefined);
        await appendActionLogEntry('act-1', firstEntry);
        expect(mockSet).toHaveBeenLastCalledWith('actionlog:act-1', [firstEntry]);

        mockGet.mockResolvedValueOnce([firstEntry]);
        await appendActionLogEntry('act-1', secondEntry);
        expect(mockSet).toHaveBeenLastCalledWith('actionlog:act-1', [firstEntry, secondEntry]);
    });

    it('listPendingActions returns only actions whose latest entry is still proposed', async () => {
        const pendingEntry = { actionType: 'comment', status: 'proposed' as const, outcome: 'propose' as const, target: { kind: 'issue', id: 'MOBL-58' }, actor: 'gina', at: '2026-12-20T09:00:00.000Z' };
        const executedEntry = { actionType: 'comment', status: 'executed' as const, target: { kind: 'issue', id: 'MOBL-19' }, actor: 'gina', at: '2026-12-20T09:00:00.000Z' };
        const decidedEntry = { actionType: 'assign', status: 'rejected' as const, target: { kind: 'issue', id: 'MOBL-20' }, actor: 'gina', at: '2026-12-20T09:00:00.000Z' };

        mockSinglePageQuery(mockQuery, [
            { key: 'actionlog:act-1', value: [pendingEntry] },
            { key: 'actionlog:act-2', value: [executedEntry] },
            { key: 'actionlog:act-3', value: [pendingEntry, decidedEntry] },
        ]);

        const pending = await listPendingActions();

        expect(pending).toEqual([{ actionId: 'act-1', entry: pendingEntry }]);
    });

    it('listPendingActions follows kvs past the first page, so a project with more pending actions than one page holds still shows all of them', async () => {
        const pendingEntry = { actionType: 'comment', status: 'proposed' as const, outcome: 'propose' as const, target: { kind: 'issue', id: 'MOBL-58' }, actor: 'gina', at: '2026-12-20T09:00:00.000Z' };

        mockMultiPageQuery(mockQuery, [
            [{ key: 'actionlog:act-1', value: [pendingEntry] }],
            [{ key: 'actionlog:act-2', value: [pendingEntry] }],
            [{ key: 'actionlog:act-3', value: [pendingEntry] }],
        ]);

        const pending = await listPendingActions();

        expect(pending.map((p) => p.actionId).sort()).toEqual(['act-1', 'act-2', 'act-3']);
    });

    it('listRecentActivity returns every action\'s latest entry, newest first, capped at the limit', async () => {
        const older = { actionType: 'comment', status: 'executed' as const, target: { kind: 'issue', id: 'MOBL-58' }, actor: 'gina', at: '2026-12-20T09:00:00.000Z' };
        const newer = { actionType: 'assign', status: 'undone' as const, target: { kind: 'issue', id: 'MOBL-19' }, actor: 'gina', at: '2026-12-20T10:00:00.000Z' };

        mockSinglePageQuery(mockQuery, [
            { key: 'actionlog:act-1', value: [older] },
            { key: 'actionlog:act-2', value: [newer] },
        ]);

        const activity = await listRecentActivity(1);

        expect(activity).toEqual([{ actionId: 'act-2', entry: newer }]);
    });

    it('listRecentActivity sorts correctly across multiple pages, not just within the first one', async () => {
        const oldest = { actionType: 'comment', status: 'executed' as const, target: { kind: 'issue', id: 'MOBL-1' }, actor: 'gina', at: '2026-12-20T08:00:00.000Z' };
        const newest = { actionType: 'comment', status: 'executed' as const, target: { kind: 'issue', id: 'MOBL-2' }, actor: 'gina', at: '2026-12-20T11:00:00.000Z' };

        mockMultiPageQuery(mockQuery, [
            [{ key: 'actionlog:act-old', value: [oldest] }],
            [{ key: 'actionlog:act-new', value: [newest] }],
        ]);

        const activity = await listRecentActivity(1);
        expect(activity).toEqual([{ actionId: 'act-new', entry: newest }]);
    });
});

describe('store/snapshots', () => {
    beforeEach(() => {
        mockGet.mockReset();
        mockSet.mockReset();
    });

    it('returns undefined when there is no cached snapshot', async () => {
        mockGet.mockResolvedValue(undefined);
        expect(await getSnapshot('graph-prs', 'MOBL-19')).toBeUndefined();
    });

    it('stores data with a fetchedAt timestamp under a namespaced key', async () => {
        await setSnapshot('graph-prs', 'MOBL-19', { count: 2 }, '2026-12-20T09:00:00.000Z');
        expect(mockSet).toHaveBeenCalledWith('snapshot:graph-prs:MOBL-19', {
            data: { count: 2 },
            fetchedAt: '2026-12-20T09:00:00.000Z',
        });
    });
});
