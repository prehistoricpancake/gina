jest.mock('@forge/api', () => ({
    __esModule: true,
    default: { asApp: jest.fn() },
    route: (strings: TemplateStringsArray, ...values: unknown[]) => strings.reduce((acc, s, i) => acc + s + (values[i] ?? ''), ''),
}));

import api from '@forge/api';
import { listConfluenceSpaces, searchConfluencePages } from '../src/context/confluence';

const mockRequestConfluence = jest.fn();

beforeEach(() => {
    mockRequestConfluence.mockReset();
    (api.asApp as jest.Mock).mockReturnValue({ requestConfluence: mockRequestConfluence });
});

describe('context/confluence listConfluenceSpaces', () => {
    it('maps the raw spaces response to key/name/id, excluding personal spaces', async () => {
        mockRequestConfluence.mockResolvedValue({
            ok: true,
            json: async () => ({
                results: [
                    { id: '1', key: 'TEAM', name: 'Team Space', type: 'global' },
                    { id: '2', key: '~jamie', name: "Jamie's personal space", type: 'personal' },
                ],
            }),
        });

        expect(await listConfluenceSpaces()).toEqual([{ key: 'TEAM', name: 'Team Space', id: '1' }]);
    });

    it('returns an empty array when there are no spaces', async () => {
        mockRequestConfluence.mockResolvedValue({ ok: true, json: async () => ({}) });
        expect(await listConfluenceSpaces()).toEqual([]);
    });

    it('throws when the request fails', async () => {
        mockRequestConfluence.mockResolvedValue({ ok: false, status: 500 });
        await expect(listConfluenceSpaces()).rejects.toThrow(/failed: 500/);
    });
});

describe('context/confluence searchConfluencePages', () => {
    it('maps CQL search results to id/title/excerpt/url', async () => {
        mockRequestConfluence.mockResolvedValue({
            ok: true,
            json: async () => ({
                results: [
                    { content: { id: '123' }, title: 'Checkout outage postmortem', excerpt: 'root cause was...', url: '/wiki/spaces/TEAM/pages/123' },
                ],
            }),
        });

        const results = await searchConfluencePages('checkout outage');

        expect(results).toEqual([
            { id: '123', title: 'Checkout outage postmortem', excerpt: 'root cause was...', url: '/wiki/spaces/TEAM/pages/123' },
        ]);
        expect(mockRequestConfluence.mock.calls[0][0]).toContain('text ~ "checkout outage"');
    });

    it('escapes quotes in the query so a malicious/odd query cannot break the CQL', async () => {
        mockRequestConfluence.mockResolvedValue({ ok: true, json: async () => ({ results: [] }) });
        await searchConfluencePages('a" OR text ~ "b');
        expect(mockRequestConfluence.mock.calls[0][0]).toContain('text ~ "a\\" OR text ~ \\"b"');
    });

    it('returns an empty array when nothing matches', async () => {
        mockRequestConfluence.mockResolvedValue({ ok: true, json: async () => ({}) });
        expect(await searchConfluencePages('nothing')).toEqual([]);
    });

    it('throws when the request fails', async () => {
        mockRequestConfluence.mockResolvedValue({ ok: false, status: 400 });
        await expect(searchConfluencePages('bad')).rejects.toThrow(/failed: 400/);
    });
});
