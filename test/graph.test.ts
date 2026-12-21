jest.mock('@forge/api', () => ({
    __esModule: true,
    default: { asUser: jest.fn() },
}));

import api from '@forge/api';
import { getDevelopmentArtifacts } from '../src/context/graph';

const mockRequestTeamworkGraph = jest.fn();
const mockAsUser = api.asUser as jest.Mock;

beforeEach(() => {
    mockRequestTeamworkGraph.mockReset();
    mockAsUser.mockReset().mockReturnValue({ requestTeamworkGraph: mockRequestTeamworkGraph });
});

describe('context/graph getDevelopmentArtifacts', () => {
    it('returns an empty, trustworthy list when there are genuinely no linked artifacts', async () => {
        mockRequestTeamworkGraph.mockResolvedValue({ json: async () => ({ data: { jiraWorkItemDevelopmentArtifacts: { edges: [] } } }) });
        const result = await getDevelopmentArtifacts('10099', 'cloud-1');
        expect(result).toEqual({ artifacts: [], errors: undefined });
    });

    it('returns the real artifacts when nodes resolve cleanly', async () => {
        mockRequestTeamworkGraph.mockResolvedValue({
            json: async () => ({
                data: {
                    jiraWorkItemDevelopmentArtifacts: {
                        edges: [{ node: { __typename: 'ExternalPullRequest', status: 'MERGED', title: 'Fix bug', url: 'https://github.com/x/y/pull/1' } }],
                    },
                },
            }),
        });
        const result = await getDevelopmentArtifacts('10099', 'cloud-1');
        expect(result.artifacts).toEqual([{ __typename: 'ExternalPullRequest', status: 'MERGED', title: 'Fix bug', url: 'https://github.com/x/y/pull/1' }]);
    });

    it('treats an all-null, non-empty edge list as unusable data (the spike S2 schema bug), not as "no PRs"', async () => {
        mockRequestTeamworkGraph.mockResolvedValue({
            json: async () => ({
                data: { jiraWorkItemDevelopmentArtifacts: { edges: [{ node: null }, { node: null }] } },
                errors: [{ message: 'NullValueInNonNullableField' }],
            }),
        });
        const result = await getDevelopmentArtifacts('10099', 'cloud-1');
        expect(result.artifacts).toBeNull();
        expect(result.errors).toEqual([{ message: 'NullValueInNonNullableField' }]);
    });

    it('builds the issue ARI from the cloud id and issue id', async () => {
        mockRequestTeamworkGraph.mockResolvedValue({ json: async () => ({ data: { jiraWorkItemDevelopmentArtifacts: { edges: [] } } }) });
        await getDevelopmentArtifacts('10099', 'cloud-1');
        const [, variables] = mockRequestTeamworkGraph.mock.calls[0];
        expect(variables).toEqual({ id: 'ari:cloud:jira:cloud-1:issue/10099' });
    });
});
