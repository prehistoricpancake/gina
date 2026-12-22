import { getOrCreateWebhookSecret, recordWebhookReceived } from '../store/vcsWebhook';
import { parseVcsEvent, extractIssueKeys, NormalizedVcsEvent } from '../skills/workSync/webhookParse';
import { getIssue, pickDefaultIssueTypeId } from '../context/jira';
import { findTransitionTo, DONE_STATUS_NAMES, IN_PROGRESS_STATUS_NAMES, targetStatusNamesFor } from '../skills/workSync/transitions';
import { getTrackedProjects } from '../store/onboarding';
import * as executor from '../actions/executor';
import { Source } from '../llm/types';

interface WebTriggerRequestLike {
    body?: string;
    headers?: Record<string, string[] | undefined>;
    userPath?: string;
}

interface StaticWebhookOutput {
    outputKey: 'ok' | 'unauthorized' | 'ignored' | 'error';
}

// This is a Runs-on-Atlassian-eligible static web trigger (manifest.yml:
// response.type: static) - it never calls fetch() or any non-Atlassian
// domain, and only ever returns one of a few pre-defined response keys.
// GitHub, GitLab, and Bitbucket Cloud repos are pointed at this URL (via
// each provider's own webhook settings, outside this app) as the path
// .../<secret>; the secret is the only authentication, since static web
// triggers can't carry provider-specific HMAC verification without an
// explicit opt-in per provider and Bitbucket Cloud has no secret/signature
// mechanism at all to match against. See src/skills/workSync/webhookParse.ts
// for the per-provider payload shapes and docs/spikes.md for which of these
// have been verified against a real webhook.
export async function handle(request: WebTriggerRequestLike): Promise<StaticWebhookOutput> {
    const secret = await getOrCreateWebhookSecret();
    const providedSecret = (request.userPath ?? '').replace(/^\//, '');
    if (providedSecret !== secret) {
        console.log('vcsWebhook: rejected - path secret did not match');
        return { outputKey: 'unauthorized' };
    }
    await recordWebhookReceived();

    let body: any;
    try {
        body = JSON.parse(request.body ?? '{}');
    } catch (err) {
        console.log('vcsWebhook: could not parse body as JSON', String(err));
        return { outputKey: 'error' };
    }

    let event: NormalizedVcsEvent | null;
    try {
        event = parseVcsEvent(request.headers ?? {}, body);
    } catch (err) {
        console.log('vcsWebhook: failed to normalize event', String(err));
        return { outputKey: 'error' };
    }

    if (!event || event.kind === 'ignored') {
        return { outputKey: 'ignored' };
    }

    const issueKeys = extractIssueKeys(event.textToScan);
    // A PR is a deliberate unit of work worth a task even with no Jira key
    // at all; a bare push isn't - most commits aren't meant to spawn one.
    const isPrEvent = event.kind === 'merged' || event.kind === 'opened';
    if (issueKeys.length === 0 && !isPrEvent) {
        console.log('vcsWebhook: no issue key found', event.provider, event.kind);
        return { outputKey: 'ignored' };
    }

    let matchedAny = false;
    if (event.kind === 'merged') {
        const targetStatusNames = targetStatusNamesFor(DONE_STATUS_NAMES, event.textToScan);
        for (const issueKey of issueKeys) {
            if (await proposeStatusCorrection(issueKey, event, targetStatusNames)) {
                matchedAny = true;
            }
            await proposeSummarySync(issueKey, event);
        }
    } else if (event.kind === 'opened') {
        for (const issueKey of issueKeys) {
            if (await proposeStatusCorrection(issueKey, event, IN_PROGRESS_STATUS_NAMES)) {
                matchedAny = true;
            }
        }
    } else {
        for (const issueKey of issueKeys) {
            if (await proposeCommitComment(issueKey, event)) {
                matchedAny = true;
            }
        }
    }

    // A referenced key that didn't resolve to a real issue, or no key at
    // all - either way, this PR matched nothing real. Auto-propose a new
    // task for it (createIssue.execute() already adds it to the tracked
    // board's active sprint on its own) rather than silently dropping the
    // PR on the floor. Only when exactly one project is tracked - with zero
    // or several, there's no safe way to guess which one it belongs to.
    if (!matchedAny && isPrEvent) {
        await proposeNewTaskForPr(event);
    }

    return { outputKey: 'ok' };
}

async function proposeNewTaskForPr(event: NormalizedVcsEvent): Promise<void> {
    try {
        const trackedProjects = await getTrackedProjects();
        if (trackedProjects.length !== 1) {
            console.log('vcsWebhook: unmatched PR, but cannot pick a project to create a task in', trackedProjects.length);
            return;
        }
        const projectKey = trackedProjects[0];
        const issueTypeId = await pickDefaultIssueTypeId(projectKey);
        if (!issueTypeId) {
            return;
        }
        const summary = (event.title || `${event.provider} pull request with no linked issue`).slice(0, 255);
        const description = [
            'Created automatically: a pull request referenced no existing Jira issue.',
            event.url ? `Pull request: ${event.url}` : null,
        ].filter(Boolean).join('\n\n');

        const now = new Date().toISOString();
        const result = await executor.propose({
            action: { type: 'createIssue', input: { projectKey, issueTypeId, summary, description } },
            projectKey,
            target: { kind: 'project', id: projectKey },
            sources: [{ kind: 'pull-request', id: event.url ?? event.title ?? 'unknown', fetchedAt: now, label: event.title }],
            actor: `vcs-webhook-${event.provider}`,
        });
        console.log('vcsWebhook: proposed new task for unmatched PR', projectKey, result.decision.outcome);
    } catch (err) {
        console.log('vcsWebhook: proposeNewTaskForPr failed', String(err));
    }
}

// Mirrors skills/workSync/check.ts's propose logic, but the evidence comes
// straight from the webhook payload (title/url) instead of a Teamwork Graph
// query - this path needs no Graph call at all, so it isn't affected by the
// Graph bug documented in S2/S11. Shared by both PR lifecycle ends: a merge
// proposes DONE_STATUS_NAMES, an open/reopen proposes IN_PROGRESS_STATUS_NAMES
// - so a board moves itself across most of a PR's life without anyone
// dragging a card by hand.
// Returns whether issueKey resolved to a real issue - a false here, not an
// action taken, is what tells handle() this PR matched nothing real and
// should fall through to proposeNewTaskForPr. An error is treated as
// "matched" (true) so a transient failure can't spawn a spurious duplicate
// task on top of an issue that genuinely exists.
async function proposeStatusCorrection(issueKey: string, event: NormalizedVcsEvent, targetStatusNames: string[]): Promise<boolean> {
    try {
        const issue = await getIssue(issueKey);
        if (!issue) {
            return false;
        }
        const currentStatusName: string = issue.fields?.status?.name;
        if (targetStatusNames.includes(currentStatusName)) {
            return true;
        }
        // Opening a PR shouldn't drag an already-finished issue backward -
        // only the merged path is allowed to move an issue to Done; the
        // opened path only nudges a not-yet-started issue forward.
        if (targetStatusNames === IN_PROGRESS_STATUS_NAMES && DONE_STATUS_NAMES.includes(currentStatusName)) {
            return true;
        }

        const transition = await findTransitionTo(issueKey, targetStatusNames);
        if (!transition) {
            return true;
        }

        const now = new Date().toISOString();
        const sources: Source[] = [
            { kind: 'issue', id: issueKey, fetchedAt: now },
            { kind: 'pull-request', id: event.url ?? event.title ?? 'unknown', fetchedAt: now, label: event.title },
        ];

        const result = await executor.propose({
            action: {
                type: 'transitionIssue',
                input: { issueKey, transitionId: transition.id, expectedCurrentStatusName: currentStatusName, targetStatusName: transition.toName },
            },
            projectKey: issue.fields.project.key,
            target: { kind: 'issue', id: issueKey },
            sources,
            actor: `vcs-webhook-${event.provider}`,
        });
        console.log('vcsWebhook: proposed status correction', issueKey, result.decision.outcome);
        return true;
    } catch (err) {
        console.log('vcsWebhook: proposeStatusCorrection failed', issueKey, String(err));
        return true;
    }
}

// Demo/seed issues and ones created ahead of their PR often carry a title
// that has nothing to do with what actually landed - a merged PR's own title
// is the freshest, most specific description of the real work, so it's what
// the issue's summary should read on merge. Strips the issue key back out
// first (as a "KEY: " prefix or a "(KEY)"/"[KEY]" suffix - the two
// conventions this codebase's own PR titles use) so the stored summary
// doesn't just repeat the issue key.
function deriveSummaryFromPrTitle(title: string | undefined, issueKey: string): string | null {
    if (!title) {
        return null;
    }
    const escapedKey = issueKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const cleaned = title
        .replace(new RegExp(`^\\s*${escapedKey}\\s*[:\\-]\\s*`, 'i'), '')
        .replace(new RegExp(`\\s*[([]\\s*${escapedKey}\\s*[)\\]]\\s*$`, 'i'), '')
        .trim();
    return cleaned.length > 0 ? cleaned : null;
}

// Mirrors proposeStatusCorrection's shape, but for the issue's title instead
// of its status - a sibling write, not a replacement, so it runs regardless
// of whether the status actually moved. A no-op when there's nothing to
// derive, or the issue is already titled that way.
async function proposeSummarySync(issueKey: string, event: NormalizedVcsEvent): Promise<void> {
    try {
        const issue = await getIssue(issueKey);
        if (!issue) {
            return;
        }
        const derivedSummary = deriveSummaryFromPrTitle(event.title, issueKey);
        const currentSummary: string = issue.fields?.summary ?? '';
        if (!derivedSummary || derivedSummary === currentSummary) {
            return;
        }

        const now = new Date().toISOString();
        const sources: Source[] = [
            { kind: 'issue', id: issueKey, fetchedAt: now },
            { kind: 'pull-request', id: event.url ?? event.title ?? 'unknown', fetchedAt: now, label: event.title },
        ];

        const result = await executor.propose({
            action: {
                type: 'updateIssueSummary',
                input: { issueKey, summary: derivedSummary, expectedPreviousSummary: currentSummary },
            },
            projectKey: issue.fields.project.key,
            target: { kind: 'issue', id: issueKey },
            sources,
            actor: `vcs-webhook-${event.provider}`,
        });
        console.log('vcsWebhook: proposed summary sync', issueKey, result.decision.outcome);
    } catch (err) {
        console.log('vcsWebhook: proposeSummarySync failed', issueKey, String(err));
    }
}

async function proposeCommitComment(issueKey: string, event: NormalizedVcsEvent): Promise<boolean> {
    try {
        const issue = await getIssue(issueKey);
        if (!issue) {
            return false;
        }

        const now = new Date().toISOString();
        const result = await executor.propose({
            action: {
                type: 'comment',
                input: { issueKey, body: `New commit(s) pushed referencing this issue (${event.provider}).` },
            },
            projectKey: issue.fields.project.key,
            target: { kind: 'issue', id: issueKey },
            sources: [{ kind: 'issue', id: issueKey, fetchedAt: now }],
            actor: `vcs-webhook-${event.provider}`,
        });
        console.log('vcsWebhook: proposed commit comment', issueKey, result.decision.outcome);
        return true;
    } catch (err) {
        console.log('vcsWebhook: proposeCommitComment failed', issueKey, String(err));
        return true;
    }
}
