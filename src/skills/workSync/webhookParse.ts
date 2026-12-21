// Normalizes GitHub, GitLab and Bitbucket Cloud webhook payloads into one
// shape the webhook handler can act on, without ever calling back out to
// any of these providers' own APIs - everything needed (title, description,
// branch name, commit messages, a URL) is read straight out of the webhook
// body itself. That's what keeps src/events/vcsWebhook.ts a static web
// trigger (no egress), and it's also why this needs no stored API token per
// provider - only the one shared path secret in store/vcsWebhook.ts.
//
// GitHub's shapes are confirmed against a real webhook received on the
// dev site's throwaway test repo (see docs/spikes.md) - 'merged' and
// 'opened'/'reopened' both verified live. GitLab's are confirmed against
// GitLab's current webhook_events docs. Bitbucket Cloud's header
// (`X-Event-Key`, values `repo:push` / `pullrequest:fulfilled` /
// `pullrequest:created`) is confirmed against Atlassian's own docs; the exact
// payload field paths below are built from third-party integration
// references (Atlassian's own Cloud event-payload page could not be fully
// loaded) and are not yet verified against a real Bitbucket Cloud webhook -
// flagged in docs/status.md.
export type VcsProvider = 'github' | 'gitlab' | 'bitbucket';
export type VcsEventKind = 'merged' | 'opened' | 'push' | 'ignored';

export interface NormalizedVcsEvent {
    provider: VcsProvider;
    kind: VcsEventKind;
    title?: string;
    url?: string;
    // Every bit of text worth scanning for a Jira issue key: title,
    // description/body, branch name, commit messages.
    textToScan: string;
}

type Headers = Record<string, string[] | undefined>;

function header(headers: Headers, name: string): string | undefined {
    const key = Object.keys(headers ?? {}).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? headers[key]?.[0] : undefined;
}

export function detectProvider(headers: Headers): VcsProvider | null {
    if (header(headers, 'x-github-event')) {
        return 'github';
    }
    if (header(headers, 'x-gitlab-event')) {
        return 'gitlab';
    }
    if (header(headers, 'x-event-key')) {
        return 'bitbucket';
    }
    return null;
}

function parseGithubEvent(headers: Headers, body: any): NormalizedVcsEvent {
    const eventType = header(headers, 'x-github-event');
    if (eventType === 'pull_request') {
        const pr = body.pull_request ?? {};
        if (body.action === 'closed' && pr.merged) {
            return {
                provider: 'github',
                kind: 'merged',
                title: pr.title,
                url: pr.html_url,
                textToScan: [pr.title, pr.body, pr.head?.ref].filter(Boolean).join('\n'),
            };
        }
        if (body.action === 'opened' || body.action === 'reopened') {
            return {
                provider: 'github',
                kind: 'opened',
                title: pr.title,
                url: pr.html_url,
                textToScan: [pr.title, pr.body, pr.head?.ref].filter(Boolean).join('\n'),
            };
        }
        return { provider: 'github', kind: 'ignored', textToScan: '' };
    }
    if (eventType === 'push') {
        const messages: string[] = (body.commits ?? []).map((c: any) => c.message).filter(Boolean);
        return { provider: 'github', kind: 'push', textToScan: [body.ref, ...messages].filter(Boolean).join('\n') };
    }
    return { provider: 'github', kind: 'ignored', textToScan: '' };
}

function parseGitlabEvent(headers: Headers, body: any): NormalizedVcsEvent {
    const eventType = header(headers, 'x-gitlab-event');
    if (eventType === 'Merge Request Hook') {
        const attrs = body.object_attributes ?? {};
        if (attrs.action === 'merge' || attrs.state === 'merged') {
            return {
                provider: 'gitlab',
                kind: 'merged',
                title: attrs.title,
                url: attrs.url,
                textToScan: [attrs.title, attrs.description, attrs.source_branch].filter(Boolean).join('\n'),
            };
        }
        if (attrs.action === 'open' || attrs.action === 'reopen') {
            return {
                provider: 'gitlab',
                kind: 'opened',
                title: attrs.title,
                url: attrs.url,
                textToScan: [attrs.title, attrs.description, attrs.source_branch].filter(Boolean).join('\n'),
            };
        }
        return { provider: 'gitlab', kind: 'ignored', textToScan: '' };
    }
    if (eventType === 'Push Hook') {
        const messages: string[] = (body.commits ?? []).map((c: any) => c.message).filter(Boolean);
        return { provider: 'gitlab', kind: 'push', textToScan: [body.ref, ...messages].filter(Boolean).join('\n') };
    }
    return { provider: 'gitlab', kind: 'ignored', textToScan: '' };
}

function parseBitbucketEvent(headers: Headers, body: any): NormalizedVcsEvent {
    const eventKey = header(headers, 'x-event-key');
    if (eventKey === 'pullrequest:fulfilled') {
        const pr = body.pullrequest ?? {};
        return {
            provider: 'bitbucket',
            kind: 'merged',
            title: pr.title,
            url: pr.links?.html?.href,
            textToScan: [pr.title, pr.description, pr.source?.branch?.name].filter(Boolean).join('\n'),
        };
    }
    if (eventKey === 'pullrequest:created') {
        const pr = body.pullrequest ?? {};
        return {
            provider: 'bitbucket',
            kind: 'opened',
            title: pr.title,
            url: pr.links?.html?.href,
            textToScan: [pr.title, pr.description, pr.source?.branch?.name].filter(Boolean).join('\n'),
        };
    }
    if (eventKey === 'repo:push') {
        const changes: any[] = body.push?.changes ?? [];
        const messages: string[] = changes
            .flatMap((change) => change.commits ?? [])
            .map((commit: any) => commit.message)
            .filter(Boolean);
        return { provider: 'bitbucket', kind: 'push', textToScan: messages.join('\n') };
    }
    return { provider: 'bitbucket', kind: 'ignored', textToScan: '' };
}

export function parseVcsEvent(headers: Headers, body: any): NormalizedVcsEvent | null {
    const provider = detectProvider(headers);
    if (!provider) {
        return null;
    }
    if (provider === 'github') {
        return parseGithubEvent(headers, body);
    }
    if (provider === 'gitlab') {
        return parseGitlabEvent(headers, body);
    }
    return parseBitbucketEvent(headers, body);
}

const ISSUE_KEY_PATTERN = /\b[A-Z][A-Z0-9]+-\d+\b/g;

// A false-positive match (e.g. "UTF-8") just means a harmless extra
// getIssue() lookup downstream that returns nothing - not worth a stricter
// project-key allowlist for this.
export function extractIssueKeys(text: string): string[] {
    const matches = text.match(ISSUE_KEY_PATTERN) ?? [];
    return [...new Set(matches)];
}
