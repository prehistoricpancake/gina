jest.mock('@forge/kvs', () => ({
    kvs: {
        get: jest.fn(),
        set: jest.fn(),
    },
}));

import { kvs } from '@forge/kvs';
import { isDuplicate, markSeen } from '../src/store/dedup';

const mockGet = kvs.get as jest.Mock;
const mockSet = kvs.set as jest.Mock;

describe('store/dedup', () => {
    beforeEach(() => {
        mockGet.mockReset();
        mockSet.mockReset();
    });

    it('is not a duplicate when nothing has been seen yet', async () => {
        mockGet.mockResolvedValue(undefined);
        expect(await isDuplicate('jira-issue', '123', 5)).toBe(false);
    });

    it('is not a duplicate when the new numeric version is newer', async () => {
        mockGet.mockResolvedValue(3);
        expect(await isDuplicate('jira-issue', '123', 5)).toBe(false);
    });

    it('is a duplicate when the new numeric version is the same or older', async () => {
        mockGet.mockResolvedValue(5);
        expect(await isDuplicate('jira-issue', '123', 5)).toBe(true);
        expect(await isDuplicate('jira-issue', '123', 4)).toBe(true);
    });

    it('falls back to string comparison when either version is non-numeric', async () => {
        mockGet.mockResolvedValue('2026-12-20T10:00:00.000Z');
        expect(await isDuplicate('jira-issue', '123', '2026-12-20T09:00:00.000Z')).toBe(true);
        expect(await isDuplicate('jira-issue', '123', '2026-12-20T11:00:00.000Z')).toBe(false);
    });

    it('markSeen stores the version under a namespaced key', async () => {
        await markSeen('confluence-page', '456', 7);
        expect(mockSet).toHaveBeenCalledWith('dedup:confluence-page:456', 7);
    });
});
