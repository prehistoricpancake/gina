jest.mock('@forge/kvs', () => ({
    kvs: {
        get: jest.fn(),
        set: jest.fn(),
        delete: jest.fn(),
    },
}));

import { kvs } from '@forge/kvs';
import {
    getTrackedProjects, addTrackedProject, removeTrackedProject,
    getTutorialSeen, setTutorialSeen,
    getSampleIssue, setSampleIssue,
} from '../src/store/onboarding';

const mockGet = kvs.get as jest.Mock;
const mockSet = kvs.set as jest.Mock;
const mockDelete = kvs.delete as jest.Mock;

beforeEach(() => {
    mockGet.mockReset();
    mockSet.mockReset();
    mockDelete.mockReset();
});

describe('store/onboarding tracked projects', () => {
    it('returns an empty list when none are tracked yet', async () => {
        mockGet.mockResolvedValue(undefined);
        expect(await getTrackedProjects()).toEqual([]);
    });

    it('adds a project without duplicating an already-tracked one', async () => {
        mockGet.mockResolvedValue(['MOBL']);
        const result = await addTrackedProject('MOBL');
        expect(result).toEqual(['MOBL']);
        expect(mockSet).not.toHaveBeenCalled();
    });

    it('appends a new project and persists the result', async () => {
        mockGet.mockResolvedValue(['MOBL']);
        const result = await addTrackedProject('PLAT');
        expect(result).toEqual(['MOBL', 'PLAT']);
        expect(mockSet).toHaveBeenCalledWith('onboarding:trackedProjects', ['MOBL', 'PLAT']);
    });

    it('removes a tracked project', async () => {
        mockGet.mockResolvedValue(['MOBL', 'PLAT']);
        const result = await removeTrackedProject('MOBL');
        expect(result).toEqual(['PLAT']);
        expect(mockSet).toHaveBeenCalledWith('onboarding:trackedProjects', ['PLAT']);
    });
});

describe('store/onboarding tutorial-seen flag', () => {
    it('defaults to false, keyed per account', async () => {
        mockGet.mockResolvedValue(undefined);
        expect(await getTutorialSeen('acc-1')).toBe(false);
        expect(mockGet).toHaveBeenCalledWith('onboarding:tutorialSeen:acc-1');
    });

    it('stores a true/false value per account', async () => {
        await setTutorialSeen('acc-1', true);
        expect(mockSet).toHaveBeenCalledWith('onboarding:tutorialSeen:acc-1', true);
    });
});

describe('store/onboarding sample issue state', () => {
    it('returns null when there is no live sample for this account', async () => {
        mockGet.mockResolvedValue(undefined);
        expect(await getSampleIssue('acc-1')).toBeNull();
    });

    it('stores the sample issue state keyed by account', async () => {
        const state = { issueKey: 'MOBL-99', inverse: { issueKey: 'MOBL-99', updatedTimestamp: '2026-01-01T00:00:00.000Z' } };
        await setSampleIssue('acc-1', state);
        expect(mockSet).toHaveBeenCalledWith('onboarding:sampleIssue:acc-1', state);
    });

    it('deletes the stored state when set to null (after cleanup)', async () => {
        await setSampleIssue('acc-1', null);
        expect(mockDelete).toHaveBeenCalledWith('onboarding:sampleIssue:acc-1');
        expect(mockSet).not.toHaveBeenCalled();
    });
});
