jest.mock('../src/store/vcsWebhook', () => ({
    getOrCreateWebhookSecret: jest.fn(),
    recordWebhookReceived: jest.fn(),
}));
jest.mock('../src/context/jira', () => ({
    getIssue: jest.fn(),
    pickDefaultIssueTypeId: jest.fn(),
}));
jest.mock('../src/skills/workSync/transitions', () => ({
    DONE_STATUS_NAMES: ['Done', 'Closed', 'Resolved'],
    IN_PROGRESS_STATUS_NAMES: ['In Progress', 'In Review'],
    findTransitionTo: jest.fn(),
    targetStatusNamesFor: jest.requireActual('../src/skills/workSync/transitions').targetStatusNamesFor,
}));
jest.mock('../src/actions/executor', () => ({
    propose: jest.fn(),
}));
jest.mock('../src/store/onboarding', () => ({
    getTrackedProjects: jest.fn(),
}));

import { getOrCreateWebhookSecret } from '../src/store/vcsWebhook';
import { getIssue, pickDefaultIssueTypeId } from '../src/context/jira';
import { findTransitionTo } from '../src/skills/workSync/transitions';
import { getTrackedProjects } from '../src/store/onboarding';
import * as executor from '../src/actions/executor';
import { handle } from '../src/events/vcsWebhook';

const mockGetSecret = getOrCreateWebhookSecret as jest.Mock;
const mockGetIssue = getIssue as jest.Mock;
const mockPickDefaultIssueTypeId = pickDefaultIssueTypeId as jest.Mock;
const mockFindTransitionTo = findTransitionTo as jest.Mock;
const mockGetTrackedProjects = getTrackedProjects as jest.Mock;
const mockPropose = executor.propose as jest.Mock;

function headers(h: Record<string, string>) {
    return Object.fromEntries(Object.entries(h).map(([k, v]) => [k, [v]]));
}

const mergedGithubPrBody = JSON.stringify({
    action: 'closed',
    pull_request: { merged: true, title: 'MOBL-58: fix', body: '', html_url: 'https://github.com/x/y/pull/1', head: { ref: 'fix' } },
});

const openedGithubPrBody = JSON.stringify({
    action: 'opened',
    pull_request: { merged: false, title: 'MOBL-58: fix', body: '', html_url: 'https://github.com/x/y/pull/1', head: { ref: 'fix' } },
});

beforeEach(() => {
    mockGetSecret.mockReset().mockResolvedValue('the-secret');
    mockGetIssue.mockReset().mockResolvedValue({ key: 'MOBL-58', fields: { status: { name: 'In Progress' }, project: { key: 'MOBL' } } });
    mockPickDefaultIssueTypeId.mockReset().mockResolvedValue('10001');
    mockFindTransitionTo.mockReset().mockResolvedValue({ id: '31', toName: 'Done' });
    mockGetTrackedProjects.mockReset().mockResolvedValue(['MOBL']);
    mockPropose.mockReset().mockResolvedValue({ actionId: 'act-1', decision: { outcome: 'propose', reason: 'default' }, executed: false });
});

describe('events/vcsWebhook handle', () => {
    it('rejects a request whose path secret does not match', async () => {
        const result = await handle({ userPath: '/wrong-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body: mergedGithubPrBody });
        expect(result).toEqual({ outputKey: 'unauthorized' });
        expect(mockGetIssue).not.toHaveBeenCalled();
    });

    it('ignores a non-JSON body gracefully', async () => {
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body: 'not json' });
        expect(result).toEqual({ outputKey: 'error' });
    });

    it('ignores an event from an unrecognised provider', async () => {
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'Content-Type': 'application/json' }), body: '{}' });
        expect(result).toEqual({ outputKey: 'ignored' });
    });

    it('ignores a push event whose text has no Jira issue key', async () => {
        const body = JSON.stringify({ ref: 'refs/heads/main', commits: [{ message: 'no key here' }] });
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'push' }), body });
        expect(result).toEqual({ outputKey: 'ignored' });
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('auto-proposes a new task for a merged PR with no Jira issue key, when exactly one project is tracked', async () => {
        const body = JSON.stringify({ action: 'closed', pull_request: { merged: true, title: 'no key here', html_url: 'https://github.com/x/y/pull/9' } });
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body });

        expect(result).toEqual({ outputKey: 'ok' });
        expect(mockGetIssue).not.toHaveBeenCalled();
        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: { type: 'createIssue', input: { projectKey: 'MOBL', issueTypeId: '10001', summary: 'no key here', description: expect.stringContaining('https://github.com/x/y/pull/9') } },
            projectKey: 'MOBL',
            target: { kind: 'project', id: 'MOBL' },
            actor: 'vcs-webhook-github',
        }));
    });

    it('auto-proposes a new task for an opened PR that references an issue key with no real matching issue', async () => {
        mockGetIssue.mockResolvedValue(null);
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body: openedGithubPrBody });

        expect(result).toEqual({ outputKey: 'ok' });
        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: expect.objectContaining({ type: 'createIssue' }),
        }));
    });

    it('does not guess a project when none or several are tracked, even with no matching issue', async () => {
        mockGetTrackedProjects.mockResolvedValue([]);
        const body = JSON.stringify({ action: 'closed', pull_request: { merged: true, title: 'no key here' } });
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body });
        expect(result).toEqual({ outputKey: 'ok' });
        expect(mockPropose).not.toHaveBeenCalled();

        mockGetTrackedProjects.mockResolvedValue(['MOBL', 'PLAT']);
        const result2 = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body });
        expect(result2).toEqual({ outputKey: 'ok' });
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('proposes a transitionIssue for a merged PR referencing an issue key', async () => {
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body: mergedGithubPrBody });

        expect(result).toEqual({ outputKey: 'ok' });
        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: { type: 'transitionIssue', input: { issueKey: 'MOBL-58', transitionId: '31', expectedCurrentStatusName: 'In Progress', targetStatusName: 'Done' } },
            target: { kind: 'issue', id: 'MOBL-58' },
            actor: 'vcs-webhook-github',
        }));
        const sources = mockPropose.mock.calls[0][0].sources;
        expect(sources).toEqual([
            { kind: 'issue', id: 'MOBL-58', fetchedAt: expect.any(String) },
            { kind: 'pull-request', id: 'https://github.com/x/y/pull/1', fetchedAt: expect.any(String), label: 'MOBL-58: fix' },
        ]);
    });

    it('does nothing for an issue already in a done-like status', async () => {
        mockGetIssue.mockResolvedValue({ key: 'MOBL-58', fields: { status: { name: 'Done' }, summary: 'fix', project: { key: 'MOBL' } } });
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body: mergedGithubPrBody });
        expect(result).toEqual({ outputKey: 'ok' });
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('proposes a comment for a push event referencing an issue key', async () => {
        const body = JSON.stringify({ ref: 'refs/heads/main', commits: [{ message: 'MOBL-58: wip' }] });
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'push' }), body });

        expect(result).toEqual({ outputKey: 'ok' });
        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: { type: 'comment', input: { issueKey: 'MOBL-58', body: expect.stringContaining('github') } },
            actor: 'vcs-webhook-github',
        }));
    });

    it('does not let a downstream failure crash the handler or change the response', async () => {
        mockGetIssue.mockRejectedValue(new Error('boom'));
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body: mergedGithubPrBody });
        expect(result).toEqual({ outputKey: 'ok' });
    });

    it('proposes a transitionIssue to an in-progress status for an opened PR referencing a to-do issue', async () => {
        mockGetIssue.mockResolvedValue({ key: 'MOBL-58', fields: { status: { name: 'To Do' }, project: { key: 'MOBL' } } });
        mockFindTransitionTo.mockResolvedValue({ id: '21', toName: 'In Progress' });

        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body: openedGithubPrBody });

        expect(result).toEqual({ outputKey: 'ok' });
        expect(mockFindTransitionTo).toHaveBeenCalledWith('MOBL-58', ['In Progress', 'In Review']);
        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: { type: 'transitionIssue', input: { issueKey: 'MOBL-58', transitionId: '21', expectedCurrentStatusName: 'To Do', targetStatusName: 'In Progress' } },
            actor: 'vcs-webhook-github',
        }));
    });

    it('does not move an already-done issue backward just because a PR opened', async () => {
        mockGetIssue.mockResolvedValue({ key: 'MOBL-58', fields: { status: { name: 'Done' }, project: { key: 'MOBL' } } });
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body: openedGithubPrBody });
        expect(result).toEqual({ outputKey: 'ok' });
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('does nothing for an opened PR on an issue already in progress', async () => {
        const result = await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body: openedGithubPrBody });
        expect(result).toEqual({ outputKey: 'ok' });
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('proposes syncing the issue summary to the merged PR title when it differs', async () => {
        mockGetIssue.mockResolvedValue({ key: 'MOBL-58', fields: { status: { name: 'In Progress' }, summary: 'Old unrelated title', project: { key: 'MOBL' } } });
        const body = JSON.stringify({
            action: 'closed',
            pull_request: { merged: true, title: 'Fix the real bug (MOBL-58)', body: '', html_url: 'https://github.com/x/y/pull/1', head: { ref: 'fix' } },
        });

        await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body });

        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: { type: 'updateIssueSummary', input: { issueKey: 'MOBL-58', summary: 'Fix the real bug', expectedPreviousSummary: 'Old unrelated title' } },
            target: { kind: 'issue', id: 'MOBL-58' },
            actor: 'vcs-webhook-github',
        }));
    });

    it('does not propose a summary sync when the PR title already matches the issue', async () => {
        mockGetIssue.mockResolvedValue({ key: 'MOBL-58', fields: { status: { name: 'In Progress' }, summary: 'fix', project: { key: 'MOBL' } } });

        await handle({ userPath: '/the-secret', headers: headers({ 'X-GitHub-Event': 'pull_request' }), body: mergedGithubPrBody });

        expect(mockPropose).not.toHaveBeenCalledWith(expect.objectContaining({
            action: expect.objectContaining({ type: 'updateIssueSummary' }),
        }));
    });
});
