import { detectProvider, parseVcsEvent, extractIssueKeys } from '../src/skills/workSync/webhookParse';

function headers(h: Record<string, string>) {
    return Object.fromEntries(Object.entries(h).map(([k, v]) => [k, [v]]));
}

describe('skills/workSync/webhookParse detectProvider', () => {
    it('detects github, gitlab and bitbucket by their event-type header, case-insensitively', () => {
        expect(detectProvider(headers({ 'X-GitHub-Event': 'push' }))).toBe('github');
        expect(detectProvider(headers({ 'x-gitlab-event': 'Push Hook' }))).toBe('gitlab');
        expect(detectProvider(headers({ 'X-Event-Key': 'repo:push' }))).toBe('bitbucket');
    });

    it('returns null when no known provider header is present', () => {
        expect(detectProvider(headers({ 'Content-Type': 'application/json' }))).toBeNull();
    });
});

describe('skills/workSync/webhookParse parseVcsEvent - GitHub', () => {
    it('recognises a merged pull request and collects title/body/branch for scanning', () => {
        const event = parseVcsEvent(headers({ 'X-GitHub-Event': 'pull_request' }), {
            action: 'closed',
            pull_request: { merged: true, title: 'MOBL-19: fix bug', body: 'closes it', html_url: 'https://github.com/x/y/pull/1', head: { ref: 'fix-branch' } },
        });
        expect(event).toEqual({
            provider: 'github',
            kind: 'merged',
            title: 'MOBL-19: fix bug',
            url: 'https://github.com/x/y/pull/1',
            textToScan: 'MOBL-19: fix bug\ncloses it\nfix-branch',
        });
    });

    it('ignores a closed-but-not-merged pull request', () => {
        const event = parseVcsEvent(headers({ 'X-GitHub-Event': 'pull_request' }), {
            action: 'closed',
            pull_request: { merged: false, title: 'abandoned' },
        });
        expect(event?.kind).toBe('ignored');
    });

    it('recognises an opened pull request', () => {
        const event = parseVcsEvent(headers({ 'X-GitHub-Event': 'pull_request' }), {
            action: 'opened',
            pull_request: { merged: false, title: 'MOBL-30: start work', body: 'wip', html_url: 'https://github.com/x/y/pull/2', head: { ref: 'wip-branch' } },
        });
        expect(event).toEqual({
            provider: 'github',
            kind: 'opened',
            title: 'MOBL-30: start work',
            url: 'https://github.com/x/y/pull/2',
            textToScan: 'MOBL-30: start work\nwip\nwip-branch',
        });
    });

    it('recognises a reopened pull request the same as opened', () => {
        const event = parseVcsEvent(headers({ 'X-GitHub-Event': 'pull_request' }), {
            action: 'reopened',
            pull_request: { merged: false, title: 'MOBL-31: back again' },
        });
        expect(event?.kind).toBe('opened');
    });

    it('ignores a ping event (first webhook delivery)', () => {
        const event = parseVcsEvent(headers({ 'X-GitHub-Event': 'ping' }), { zen: 'hello' });
        expect(event).toEqual({ provider: 'github', kind: 'ignored', textToScan: '' });
    });

    it('collects commit messages and the ref for a push event', () => {
        const event = parseVcsEvent(headers({ 'X-GitHub-Event': 'push' }), {
            ref: 'refs/heads/main',
            commits: [{ message: 'MOBL-20: wip' }, { message: 'more work' }],
        });
        expect(event).toEqual({ provider: 'github', kind: 'push', textToScan: 'refs/heads/main\nMOBL-20: wip\nmore work' });
    });
});

describe('skills/workSync/webhookParse parseVcsEvent - GitLab', () => {
    it('recognises a merged merge request', () => {
        const event = parseVcsEvent(headers({ 'X-Gitlab-Event': 'Merge Request Hook' }), {
            object_attributes: { action: 'merge', state: 'merged', title: 'MOBL-21: feature', description: 'desc', source_branch: 'feature', url: 'https://gitlab.com/x/y/-/merge_requests/1' },
        });
        expect(event).toEqual({
            provider: 'gitlab',
            kind: 'merged',
            title: 'MOBL-21: feature',
            url: 'https://gitlab.com/x/y/-/merge_requests/1',
            textToScan: 'MOBL-21: feature\ndesc\nfeature',
        });
    });

    it('recognises an opened merge request', () => {
        const event = parseVcsEvent(headers({ 'X-Gitlab-Event': 'Merge Request Hook' }), {
            object_attributes: { action: 'open', title: 'MOBL-32: start', description: 'desc', source_branch: 'feature', url: 'https://gitlab.com/x/y/-/merge_requests/2' },
        });
        expect(event?.kind).toBe('opened');
    });

    it('ignores a merge request that was only closed', () => {
        const event = parseVcsEvent(headers({ 'X-Gitlab-Event': 'Merge Request Hook' }), {
            object_attributes: { action: 'close', state: 'closed', title: 'abandoned' },
        });
        expect(event?.kind).toBe('ignored');
    });

    it('collects commit messages for a push hook', () => {
        const event = parseVcsEvent(headers({ 'X-Gitlab-Event': 'Push Hook' }), {
            ref: 'refs/heads/main',
            commits: [{ message: 'MOBL-22: wip' }],
        });
        expect(event).toEqual({ provider: 'gitlab', kind: 'push', textToScan: 'refs/heads/main\nMOBL-22: wip' });
    });
});

describe('skills/workSync/webhookParse parseVcsEvent - Bitbucket Cloud', () => {
    it('recognises a fulfilled (merged) pull request', () => {
        const event = parseVcsEvent(headers({ 'X-Event-Key': 'pullrequest:fulfilled' }), {
            pullrequest: { title: 'MOBL-23: fix', description: 'desc', source: { branch: { name: 'fix' } }, links: { html: { href: 'https://bitbucket.org/x/y/pull-requests/1' } } },
        });
        expect(event).toEqual({
            provider: 'bitbucket',
            kind: 'merged',
            title: 'MOBL-23: fix',
            url: 'https://bitbucket.org/x/y/pull-requests/1',
            textToScan: 'MOBL-23: fix\ndesc\nfix',
        });
    });

    it('collects commit messages for a repo:push event', () => {
        const event = parseVcsEvent(headers({ 'X-Event-Key': 'repo:push' }), {
            push: { changes: [{ commits: [{ message: 'MOBL-24: wip' }] }] },
        });
        expect(event).toEqual({ provider: 'bitbucket', kind: 'push', textToScan: 'MOBL-24: wip' });
    });

    it('recognises a created (opened) pull request', () => {
        const event = parseVcsEvent(headers({ 'X-Event-Key': 'pullrequest:created' }), {
            pullrequest: { title: 'MOBL-33: start', description: 'desc', source: { branch: { name: 'feature' } }, links: { html: { href: 'https://bitbucket.org/x/y/pull-requests/2' } } },
        });
        expect(event?.kind).toBe('opened');
    });

    it('ignores an unrecognised bitbucket event key', () => {
        const event = parseVcsEvent(headers({ 'X-Event-Key': 'repo:fork' }), {});
        expect(event?.kind).toBe('ignored');
    });
});

describe('skills/workSync/webhookParse extractIssueKeys', () => {
    it('finds issue keys and de-duplicates them', () => {
        expect(extractIssueKeys('MOBL-19: fix bug, also touches MOBL-19 and PLAT-5')).toEqual(['MOBL-19', 'PLAT-5']);
    });

    it('returns an empty array when there is nothing to find', () => {
        expect(extractIssueKeys('just a plain commit message')).toEqual([]);
    });
});
