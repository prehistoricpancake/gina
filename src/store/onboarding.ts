import { kvs } from '@forge/kvs';

// Phase 7.1/7.2's first-run state. Deliberately a handful of small,
// independent keys rather than one combined record - each piece (which
// projects someone tracks, whether they've dismissed the tutorial, whether
// they've tried the sample-issue demo) is read and written independently by
// different parts of the UI, and there is exactly one of this app's
// installations' worth of "tracked projects" (not per-user), unlike the
// tutorial-seen flag, which is per-user.
const TRACKED_PROJECTS_KEY = 'onboarding:trackedProjects';
const TUTORIAL_SEEN_PREFIX = 'onboarding:tutorialSeen:';
const SAMPLE_ISSUE_PREFIX = 'onboarding:sampleIssue:';

export interface SampleIssueState {
    issueKey: string;
    // actions/createIssue.ts's CreateIssueInverse - opaque here, just carried
    // so the "clean up" button can call createIssue's own invert() with it.
    inverse: { issueKey: string; updatedTimestamp: string };
}

export async function getTrackedProjects(): Promise<string[]> {
    return (await kvs.get<string[]>(TRACKED_PROJECTS_KEY)) ?? [];
}

export async function addTrackedProject(projectKey: string): Promise<string[]> {
    const current = await getTrackedProjects();
    if (current.includes(projectKey)) {
        return current;
    }
    const next = [...current, projectKey];
    await kvs.set(TRACKED_PROJECTS_KEY, next);
    return next;
}

export async function removeTrackedProject(projectKey: string): Promise<string[]> {
    const next = (await getTrackedProjects()).filter((p) => p !== projectKey);
    await kvs.set(TRACKED_PROJECTS_KEY, next);
    return next;
}

export async function getTutorialSeen(accountId: string): Promise<boolean> {
    return (await kvs.get<boolean>(`${TUTORIAL_SEEN_PREFIX}${accountId}`)) ?? false;
}

export async function setTutorialSeen(accountId: string, seen: boolean): Promise<void> {
    await kvs.set(`${TUTORIAL_SEEN_PREFIX}${accountId}`, seen);
}

// The one "Try Gina" sample issue a given person currently has live, if
// any - so reopening Gina home after creating one (without cleaning it up)
// still offers the "Clean up" button instead of losing track of it.
export async function getSampleIssue(accountId: string): Promise<SampleIssueState | null> {
    return (await kvs.get<SampleIssueState>(`${SAMPLE_ISSUE_PREFIX}${accountId}`)) ?? null;
}

export async function setSampleIssue(accountId: string, state: SampleIssueState | null): Promise<void> {
    if (state === null) {
        await kvs.delete(`${SAMPLE_ISSUE_PREFIX}${accountId}`);
        return;
    }
    await kvs.set(`${SAMPLE_ISSUE_PREFIX}${accountId}`, state);
}
