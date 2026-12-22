jest.mock('@forge/api', () => ({
    __esModule: true,
    default: { asApp: jest.fn() },
    route: (strings: TemplateStringsArray, ...values: unknown[]) =>
        strings.reduce((acc, s, i) => acc + s + (values[i] ?? ''), ''),
}));
jest.mock('../src/context/jira', () => ({
    getIssue: jest.fn(),
}));
jest.mock('../src/context/graph', () => ({
    getDevelopmentArtifacts: jest.fn(),
}));
jest.mock('../src/actions/executor', () => ({
    propose: jest.fn(),
}));

import api from '@forge/api';
import { getIssue } from '../src/context/jira';
import { getDevelopmentArtifacts } from '../src/context/graph';
import * as executor from '../src/actions/executor';
import { checkWorkSync } from '../src/skills/workSync/check';

const mockRequestJira = jest.fn();
const mockAsApp = api.asApp as jest.Mock;
const mockGetIssue = getIssue as jest.Mock;
const mockGetDevArtifacts = getDevelopmentArtifacts as jest.Mock;
const mockPropose = executor.propose as jest.Mock;

function jsonResponse(status: number, body: unknown) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
}

const openIssue = {
    id: '10099',
    key: 'MOBL-59',
    fields: { status: { name: 'In Progress' }, project: { key: 'MOBL' } },
};

beforeEach(() => {
    mockRequestJira.mockReset();
    mockAsApp.mockReset().mockReturnValue({ requestJira: mockRequestJira });
    mockGetIssue.mockReset();
    mockGetDevArtifacts.mockReset();
    mockPropose.mockReset();
});

describe('skills/workSync checkWorkSync', () => {
    it('reports no issue found when the issue does not exist', async () => {
        mockGetIssue.mockResolvedValue(null);
        const result = await checkWorkSync('MOBL-999', 'cloud-1', 'gina-agent');
        expect(result).toEqual({ issueKey: 'MOBL-999', message: 'No issue found for key MOBL-999.', proposed: false });
    });

    it('does nothing when the issue is already done', async () => {
        mockGetIssue.mockResolvedValue({ ...openIssue, fields: { ...openIssue.fields, status: { name: 'Done' } } });
        const result = await checkWorkSync('MOBL-59', 'cloud-1', 'gina-agent');
        expect(result.proposed).toBe(false);
        expect(result.message).toMatch(/already "Done"/);
        expect(mockGetDevArtifacts).not.toHaveBeenCalled();
    });

    it('reports "no code data connected" when the Graph query is unusable', async () => {
        mockGetIssue.mockResolvedValue(openIssue);
        mockGetDevArtifacts.mockResolvedValue({ artifacts: null });

        const result = await checkWorkSync('MOBL-59', 'cloud-1', 'gina-agent');

        expect(result.proposed).toBe(false);
        expect(result.message).toMatch(/no code data connected/i);
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('reports no merged PR found when none of the linked artifacts are a merged pull request', async () => {
        mockGetIssue.mockResolvedValue(openIssue);
        mockGetDevArtifacts.mockResolvedValue({ artifacts: [{ __typename: 'ExternalPullRequest', status: 'OPEN' }] });

        const result = await checkWorkSync('MOBL-59', 'cloud-1', 'gina-agent');

        expect(result.proposed).toBe(false);
        expect(result.message).toMatch(/No merged pull request found/);
    });

    it('reports no transition available when a merged PR exists but the workflow has no Done-like status', async () => {
        mockGetIssue.mockResolvedValue(openIssue);
        mockGetDevArtifacts.mockResolvedValue({ artifacts: [{ __typename: 'ExternalPullRequest', status: 'MERGED', title: 'Fix bug', url: 'https://github.com/x/y/pull/1' }] });
        mockRequestJira.mockResolvedValue(jsonResponse(200, { transitions: [{ id: '1', to: { name: 'Blocked' } }] }));

        const result = await checkWorkSync('MOBL-59', 'cloud-1', 'gina-agent');

        expect(result.proposed).toBe(false);
        expect(result.message).toMatch(/no "Done"-like transition is available/);
    });

    it('proposes a transition through the executor when a merged PR and a matching transition both exist', async () => {
        mockGetIssue.mockResolvedValue(openIssue);
        mockGetDevArtifacts.mockResolvedValue({ artifacts: [{ __typename: 'ExternalPullRequest', status: 'MERGED', title: 'Fix bug', url: 'https://github.com/x/y/pull/1' }] });
        mockRequestJira.mockResolvedValue(jsonResponse(200, { transitions: [{ id: '31', to: { name: 'Done' } }] }));
        mockPropose.mockResolvedValue({ actionId: 'act-1', decision: { outcome: 'propose', reason: 'no action level is configured for this type yet; defaulting to "propose"' }, executed: false });

        const result = await checkWorkSync('MOBL-59', 'cloud-1', 'gina-agent');

        expect(result.proposed).toBe(true);
        expect(result.message).toMatch(/Proposed moving it to "Done"/);
        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: { type: 'transitionIssue', input: { issueKey: 'MOBL-59', transitionId: '31', expectedCurrentStatusName: 'In Progress', targetStatusName: 'Done' } },
            projectKey: 'MOBL',
            target: { kind: 'issue', id: 'MOBL-59' },
            actor: 'gina-agent',
        }));
        const sources = mockPropose.mock.calls[0][0].sources;
        expect(sources).toEqual([
            { kind: 'issue', id: 'MOBL-59', fetchedAt: expect.any(String) },
            { kind: 'pull-request', id: 'https://github.com/x/y/pull/1', fetchedAt: expect.any(String), label: 'Fix bug' },
        ]);
    });
});
