import { isDuplicate, markSeen } from '../store/dedup';
import { getIssue } from '../context/jira';
import { getPage, listRecentPagesInSpace } from '../context/confluence';
import { findProjectByNotesSpaceId, listProjectsWithNotesSpace } from '../store/settings';
import { proposeMeetingNotesTasks } from '../skills/meetingNotes/propose';
import { proposeSprintFromMeetingNotes } from '../skills/meetingNotes/proposeSprint';

type AnyEvent = Record<string, any>;

const JIRA_ISSUE_EVENTS = new Set(['avi:jira:created:issue', 'avi:jira:updated:issue']);
const CONFLUENCE_PAGE_EVENTS = new Set(['avi:confluence:created:page', 'avi:confluence:updated:page']);

// Bitbucket pull request trigger events (avi:bitbucket:*) are intentionally not
// subscribed here: Forge rejects a manifest that mixes Bitbucket "workspace"
// scopes (e.g. read:pullrequest:bitbucket) with Jira/Confluence "site" scopes
// in the same app ("Workspace scopes can not be used with site scopes"). See
// docs/spikes.md S6. Code status for Bitbucket-linked work relies on the
// Teamwork Graph (S1/S2) plus a scheduled poll fallback instead.

export const run = async (event: AnyEvent): Promise<void> => {
    if (event.selfGenerated) {
        console.log('router: ignoring self-generated event', event.eventType);
        return;
    }

    const eventType = event.eventType;

    if (JIRA_ISSUE_EVENTS.has(eventType)) {
        await handleJiraIssueEvent(event);
    } else if (CONFLUENCE_PAGE_EVENTS.has(eventType)) {
        await handleConfluencePageEvent(event);
    } else {
        console.log('router: unhandled event type', eventType);
    }
};

async function handleJiraIssueEvent(event: AnyEvent): Promise<void> {
    const issueId: string | undefined = event.issue?.id;
    if (!issueId) {
        console.log('router: jira issue event missing issue id', JSON.stringify(event));
        return;
    }

    const version = event.timestamp ?? Date.now();
    if (await isDuplicate('jira-issue', issueId, version)) {
        console.log(`router: duplicate jira issue event for ${issueId} at ${version}, skipping`);
        return;
    }
    await markSeen('jira-issue', issueId, version);

    const issue = await getIssue(issueId);
    console.log('router: jira issue event', JSON.stringify({
        eventType: event.eventType,
        issueId,
        key: issue?.key,
        summary: issue?.fields?.summary,
    }));
}

async function handleConfluencePageEvent(event: AnyEvent): Promise<void> {
    const pageId: string | undefined = event.content?.id ?? event.page?.id;
    if (!pageId) {
        console.log('router: confluence page event missing page id', JSON.stringify(event));
        return;
    }

    const version = event.content?.version?.number ?? event.timestamp ?? Date.now();
    if (await isDuplicate('confluence-page', pageId, version)) {
        console.log(`router: duplicate confluence page event for ${pageId} at ${version}, skipping`);
        return;
    }
    await markSeen('confluence-page', pageId, version);

    const page = await getPage(pageId);
    console.log('router: confluence page event', JSON.stringify({
        eventType: event.eventType,
        pageId,
        title: page?.title,
        spaceId: page?.spaceId,
    }));

    if (!page?.spaceId) {
        return;
    }
    const projectKey = await findProjectByNotesSpaceId(page.spaceId);
    if (!projectKey) {
        return;
    }
    await runMeetingNotesForPage(pageId, projectKey, 'meeting-notes-trigger');
}

// Phase 4.2/4.4: propose tasks for a meeting-notes page once its project is
// already known. Never lets an unexpected page shape or a downstream write
// failure crash event processing - this is a best-effort side path off the
// main event-routing job, not the job itself.
async function runMeetingNotesForPage(pageId: string, projectKey: string, actor: string): Promise<void> {
    try {
        const result = await proposeMeetingNotesTasks(pageId, projectKey, actor);
        console.log('router: meeting notes proposals', JSON.stringify({ pageId, projectKey, ...result }));
    } catch (err) {
        console.log('router: meeting notes processing failed', pageId, String(err));
    }

    try {
        const sprintResult = await proposeSprintFromMeetingNotes(pageId, projectKey, actor);
        if (sprintResult.proposals.length > 0) {
            console.log('router: meeting notes sprint proposals', JSON.stringify({ pageId, projectKey, ...sprintResult }));
        }
    } catch (err) {
        console.log('router: meeting notes sprint processing failed', pageId, String(err));
    }
}

// Phase 4.2's scheduled fallback: for every project with a configured notes
// space, check pages created since the last run. Dedup is the same
// store/dedup.ts record the live trigger above uses, so a page handled by
// one path is never reprocessed by the other.
export const runScheduledMeetingNotesCheck = async (): Promise<void> => {
    const projects = await listProjectsWithNotesSpace();
    for (const { projectKey, settings } of projects) {
        if (!settings.notesSpaceId) {
            continue;
        }
        const pages = await listRecentPagesInSpace(settings.notesSpaceId, 25);
        for (const page of pages) {
            const version = page.version?.number ?? page.createdAt;
            if (await isDuplicate('confluence-page', page.id, version)) {
                continue;
            }
            await markSeen('confluence-page', page.id, version);
            await runMeetingNotesForPage(page.id, projectKey, 'meeting-notes-scheduled');
        }
    }
};
