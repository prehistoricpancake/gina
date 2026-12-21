jest.mock('../src/context/jira', () => ({
    pickDefaultIssueTypeId: jest.fn(),
}));
jest.mock('../src/actions/createIssue', () => ({
    execute: jest.fn(),
    invert: jest.fn(),
}));

import { pickDefaultIssueTypeId } from '../src/context/jira';
import * as createIssueAction from '../src/actions/createIssue';
import { createSampleIssue, cleanupSampleIssue } from '../src/skills/onboarding/tryGina';

const mockPickDefaultIssueTypeId = pickDefaultIssueTypeId as jest.Mock;
const mockExecute = createIssueAction.execute as jest.Mock;
const mockInvert = createIssueAction.invert as jest.Mock;

beforeEach(() => {
    mockPickDefaultIssueTypeId.mockReset();
    mockExecute.mockReset();
    mockInvert.mockReset();
});

describe('skills/onboarding/tryGina createSampleIssue', () => {
    it('creates a sample issue using the project\'s default issue type', async () => {
        mockPickDefaultIssueTypeId.mockResolvedValue('10001');
        mockExecute.mockResolvedValue({
            result: { issueKey: 'MOBL-99' },
            inverse: { issueKey: 'MOBL-99', updatedTimestamp: '2026-01-01T00:00:00.000Z' },
        });

        const state = await createSampleIssue('MOBL');

        expect(state).toEqual({ issueKey: 'MOBL-99', inverse: { issueKey: 'MOBL-99', updatedTimestamp: '2026-01-01T00:00:00.000Z' } });
        expect(mockExecute).toHaveBeenCalledWith(expect.objectContaining({
            projectKey: 'MOBL',
            issueTypeId: '10001',
            summary: expect.stringContaining('Gina sample issue'),
        }));
    });

    it('refuses when the project has no usable issue type', async () => {
        mockPickDefaultIssueTypeId.mockResolvedValue(null);
        await expect(createSampleIssue('MOBL')).rejects.toThrow('no usable issue type found in project MOBL');
        expect(mockExecute).not.toHaveBeenCalled();
    });
});

describe('skills/onboarding/tryGina cleanupSampleIssue', () => {
    it('inverts the stored create using the real createIssue invert()', async () => {
        const state = { issueKey: 'MOBL-99', inverse: { issueKey: 'MOBL-99', updatedTimestamp: '2026-01-01T00:00:00.000Z' } };
        await cleanupSampleIssue(state);
        expect(mockInvert).toHaveBeenCalledWith(state.inverse);
    });
});
