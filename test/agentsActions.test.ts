jest.mock('../src/context/jira', () => ({
    getIssue: jest.fn(),
}));
jest.mock('../src/skills/workSync/check', () => ({
    checkWorkSync: jest.fn(),
}));
jest.mock('../src/skills/status/projectStatus', () => ({
    getProjectStatus: jest.fn(),
}));
jest.mock('../src/skills/deliveryRisk/check', () => ({
    getDeliveryRisks: jest.fn(),
}));

import { getIssue } from '../src/context/jira';
import { checkWorkSync } from '../src/skills/workSync/check';
import { getProjectStatus as computeProjectStatus } from '../src/skills/status/projectStatus';
import { getDeliveryRisks as computeDeliveryRisks } from '../src/skills/deliveryRisk/check';
import { getIssueStatus, runWorkSync, getProjectStatus, getDeliveryRisks, extractAccountId, extractCloudId } from '../src/agents/actions';

const mockGetIssue = getIssue as jest.Mock;
const mockCheckWorkSync = checkWorkSync as jest.Mock;
const mockComputeProjectStatus = computeProjectStatus as jest.Mock;
const mockComputeDeliveryRisks = computeDeliveryRisks as jest.Mock;

const realRovoAgentContext = {
    principal: { accountId: '712020:961fd1f2-2a00-4113-ab2a-f466d16aed95' },
    installContext: 'ari:cloud:jira::site/1d5a9be6-4fc0-45ed-abcc-db2f4bd7e4b2',
    installation: {
        ari: { installationId: '264118bb-beda-41b2-8c4e-89b3da7a5691' },
        contexts: [
            { cloudId: '1d5a9be6-4fc0-45ed-abcc-db2f4bd7e4b2', workspaceId: 'f3d21211', resourceOwner: 'jira' },
            { cloudId: '1d5a9be6-4fc0-45ed-abcc-db2f4bd7e4b2', workspaceId: 'e6c279bb', resourceOwner: 'confluence' },
        ],
    },
};

beforeEach(() => {
    mockGetIssue.mockReset();
    mockCheckWorkSync.mockReset();
    mockComputeProjectStatus.mockReset();
    mockComputeDeliveryRisks.mockReset();
});

describe('agents/actions context extraction', () => {
    it('extractAccountId reads the real rovo:agent action context shape confirmed by forge logs', () => {
        expect(extractAccountId(realRovoAgentContext)).toBe('712020:961fd1f2-2a00-4113-ab2a-f466d16aed95');
    });

    it('extractCloudId finds the jira installation context, not the confluence one', () => {
        expect(extractCloudId(realRovoAgentContext)).toBe('1d5a9be6-4fc0-45ed-abcc-db2f4bd7e4b2');
    });

    it('both default sensibly when context is missing', () => {
        expect(extractAccountId(undefined)).toBe('unknown');
        expect(extractCloudId(undefined)).toBeUndefined();
    });
});

describe('agents/actions getIssueStatus', () => {
    it('reports not found for a missing issue', async () => {
        mockGetIssue.mockResolvedValue(null);
        const result = await getIssueStatus({ issueKey: 'MOBL-999' }, realRovoAgentContext);
        expect(result).toEqual({ found: false, issueKey: 'MOBL-999', message: 'No issue found for key MOBL-999.' });
    });

    it('returns a sourced status for a found issue', async () => {
        mockGetIssue.mockResolvedValue({ key: 'MOBL-58', fields: { summary: 'Spike', status: { name: 'To Do' }, assignee: { displayName: 'Mitch Davis' } } });
        const result = await getIssueStatus({ issueKey: 'MOBL-58' }, realRovoAgentContext);
        expect(result.found).toBe(true);
        expect(result.status).toBe('To Do');
        expect(result.sources).toEqual([{ issueKey: 'MOBL-58', fetchedAt: expect.any(String) }]);
    });
});

describe('agents/actions runWorkSync', () => {
    it('refuses to run the check when cloudId cannot be determined', async () => {
        const result = await runWorkSync({ issueKey: 'MOBL-59' }, {});
        expect(result).toEqual({
            issueKey: 'MOBL-59',
            message: 'Could not determine the site (cloudId) for this request - no code-status check was run.',
            proposed: false,
        });
        expect(mockCheckWorkSync).not.toHaveBeenCalled();
    });

    it('delegates to checkWorkSync with the extracted cloudId and accountId', async () => {
        mockCheckWorkSync.mockResolvedValue({ issueKey: 'MOBL-59', message: 'ok', proposed: false });
        await runWorkSync({ issueKey: 'MOBL-59' }, realRovoAgentContext);
        expect(mockCheckWorkSync).toHaveBeenCalledWith('MOBL-59', '1d5a9be6-4fc0-45ed-abcc-db2f4bd7e4b2', '712020:961fd1f2-2a00-4113-ab2a-f466d16aed95');
    });
});

describe('agents/actions getProjectStatus', () => {
    it('delegates to the project status skill', async () => {
        mockComputeProjectStatus.mockResolvedValue({ projectKey: 'MOBL', totalIssues: 3 });
        const result = await getProjectStatus({ projectKey: 'MOBL' });
        expect(mockComputeProjectStatus).toHaveBeenCalledWith('MOBL');
        expect(result).toEqual({ projectKey: 'MOBL', totalIssues: 3 });
    });
});

describe('agents/actions getDeliveryRisks', () => {
    it('includes a "no risks" message when the skill finds nothing', async () => {
        mockComputeDeliveryRisks.mockResolvedValue([]);
        const result = await getDeliveryRisks({ projectKey: 'MOBL' });
        expect(result).toEqual({ projectKey: 'MOBL', findings: [], message: 'No delivery risks found for this project right now.' });
    });

    it('omits the message and returns findings when risks exist', async () => {
        const findings = [{ issueKey: 'MOBL-1', risk: 'overdue', reason: 'x', sources: [] }];
        mockComputeDeliveryRisks.mockResolvedValue(findings);
        const result = await getDeliveryRisks({ projectKey: 'MOBL' });
        expect(result).toEqual({ projectKey: 'MOBL', findings, message: undefined });
    });
});
