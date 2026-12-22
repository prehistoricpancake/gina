import api, { route, webTrigger } from '@forge/api';
import Resolver from '@forge/resolver';
import { getPage, getSpaceByKey, listConfluenceSpaces } from './context/confluence';
import { listJiraProjects, getBoardsForProject } from './context/jira';
import { parseTasks, parseMentions, parseDecisions } from './skills/meetingNotes/parse';
import { callLlm } from './llm/wrapper';
import * as commentAction from './actions/comment';
import * as executor from './actions/executor';
import { setSettings, getSettings } from './store/settings';
import { getActionLog, listRecentActivity, listAllActivity, toAuditCsv } from './store/actionLog';
import { getProjectStatus } from './skills/status/projectStatus';
import { toProjectStatusReportCsv } from './skills/status/report';
import { getDeliveryRisks } from './skills/deliveryRisk/check';
import { proposeMeetingNotesTasks } from './skills/meetingNotes/propose';
import { getOrCreateWebhookSecret, rotateWebhookSecret, getLastWebhookReceivedAt } from './store/vcsWebhook';
import {
    getTrackedProjects, addTrackedProject, removeTrackedProject,
    getTutorialSeen, setTutorialSeen, getSampleIssue, setSampleIssue,
} from './store/onboarding';
import { createSampleIssue, cleanupSampleIssue } from './skills/onboarding/tryGina';
import { respond, ChatMessage } from './skills/chat/respond';
import { getProjectAnalytics } from './skills/analytics/compute';
import { getSprintHealth } from './skills/analytics/sprint';
import { proposeFollowUps } from './skills/followUp/nudge';
import { textToSpeechElevenLabs, ELEVENLABS_VOICES } from './skills/chat/tts';

const resolver = new Resolver();

resolver.define('getText', () => {
    return 'Hello world!';
});

// S1/S2 spike: can we reach the Teamwork Graph at all, as the user?
resolver.define('graphEcho', async () => {
    const response = await api.asUser().requestTeamworkGraph(
        `query gina_echo { echo(myString: "Hello from Gina spike S1") }`
    );
    const body = await response.json();
    return { status: response.status, body };
});

// S1/S2 spike: does a curated query return real pull request / repository data
// for a given issue's linked development work?
resolver.define('graphDevArtifacts', async (req) => {
    const issueKey = (req.payload && req.payload.issueKey) || 'PLAT-4148';
    const cloudId = req.context.cloudId;

    const issueRes = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary`);
    const issueStatus = issueRes.status;
    const issue = await issueRes.json();
    const issueAri = `ari:cloud:jira:${cloudId}:issue/${issue.id}`;

    const query = `
        query gina_devArtifacts($id: ID!) {
            jiraWorkItemDevelopmentArtifacts(id: $id, first: 10) {
                edges {
                    node {
                        __typename
                        ... on ExternalPullRequest {
                            title
                            status
                            url
                            containerId
                        }
                        ... on ExternalRepository {
                            name
                        }
                    }
                }
            }
        }
    `;

    const graphRes = await api.asUser().requestTeamworkGraph(query, { id: issueAri });
    const graphStatus = graphRes.status;
    const graphBody = await graphRes.json();

    return {
        issueKey,
        issueStatus,
        issueAri,
        graphStatus,
        graphBody,
    };
});

// S4 spike: can we read a page body, including mentions and tasks?
resolver.define('pageSpike', async (req) => {
    const pageId = (req.payload && req.payload.pageId) || '3309573';
    const page = await getPage(pageId);
    const raw = page?.body?.storage?.value ?? '';

    return {
        pageId,
        title: page?.title,
        tasks: parseTasks(raw),
        mentions: parseMentions(raw),
        decisions: parseDecisions(raw),
    };
});

// S7 spike: can the llm module call Claude from a function, with structured output?
resolver.define('llmSpike', async (req) => {
    const text = (req.payload && req.payload.text) ||
        'The login page throws a 500 error for all users since the last deploy. Nobody has picked this up yet.';

    const result = await callLlm<{ isRisk: boolean; reason: string }>({
        skillName: 'gina-spike-s7',
        systemPrompt: 'You triage short engineering status notes for delivery risk.',
        context: text,
        schemaDescription: '{ "isRisk": boolean, "reason": string (one sentence) }',
    });

    return result;
});

// Phase 2.1 smoke test: does the comment action's execute()/invert() round
// trip against a real issue? Posts a comment, then immediately deletes it
// via the stored inverse, and reports both the posted and post-undo state
// so the result is visible without having to check Jira by hand. Temporary -
// remove alongside the other debug endpoints in Phase 7.
resolver.define('actionsSpike', async (req) => {
    const issueKey = (req.payload && req.payload.issueKey) || 'MOBL-58';

    const { result, inverse } = await commentAction.execute({
        issueKey,
        body: 'Gina Phase 2.1 action-pipeline smoke test - this comment is deleted immediately via the stored inverse.',
    });

    const afterCommentRes = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${result.commentId}`);
    const afterComment = afterCommentRes.ok ? await afterCommentRes.json() : { status: afterCommentRes.status };

    await commentAction.invert(inverse);

    const afterUndoRes = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${result.commentId}`);

    return {
        issueKey,
        postedCommentId: result.commentId,
        commentExistedAfterPost: afterCommentRes.ok,
        commentBodyAfterPost: afterComment?.body ?? null,
        commentStatusAfterUndo: afterUndoRes.status,
    };
});

// Phase 2.3 smoke test: does the full propose() -> gate -> execute() ->
// actionLog -> undo() path work end to end against a real issue? Temporarily
// configures MOBL's "comment" action level to "auto" (restoring whatever was
// there before, including "unset", once done), proposes a comment with real
// sources, confirms it executed and was logged, then undoes it via the
// executor (not by calling the action module directly) and confirms the
// comment is gone. Temporary - remove alongside the other debug endpoints in
// Phase 7.
resolver.define('executorSpike', async (req) => {
    const issueKey = (req.payload && req.payload.issueKey) || 'MOBL-58';
    const projectKey = (req.payload && req.payload.projectKey) || 'MOBL';

    const before = await getSettings(projectKey);
    await setSettings(projectKey, { ...before, actionLevels: { ...before.actionLevels, comment: 'auto' } });

    const proposeResult = await executor.propose({
        action: {
            type: 'comment',
            input: { issueKey, body: 'Gina Phase 2.3 executor smoke test - this comment is undone immediately via the executor.' },
        },
        projectKey,
        target: { kind: 'issue', id: issueKey },
        sources: [
            { kind: 'issue', id: issueKey, fetchedAt: new Date().toISOString() },
            { kind: 'issue', id: issueKey, fetchedAt: new Date().toISOString() },
        ],
        actor: 'gina-executor-spike',
    });

    const afterProposeRes = proposeResult.executed
        ? await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${(proposeResult.result as { commentId: string }).commentId}`)
        : null;

    if (proposeResult.executed) {
        await executor.undo(proposeResult.actionId, 'gina-executor-spike');
    }

    const afterUndoRes = proposeResult.executed
        ? await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${(proposeResult.result as { commentId: string }).commentId}`)
        : null;

    await setSettings(projectKey, before);
    const log = await getActionLog(proposeResult.actionId);

    return {
        issueKey,
        decision: proposeResult.decision,
        executed: proposeResult.executed,
        commentExistedAfterExecute: afterProposeRes?.ok ?? null,
        commentStatusAfterUndo: afterUndoRes?.status ?? null,
        actionLog: log,
    };
});

// Seeds one real "propose"-level action (default gate outcome, no override)
// so the real queue UI below has something to show and its Approve/Reject
// buttons can be exercised against real Jira writes. Temporary - remove
// alongside the other debug endpoints in Phase 7.
resolver.define('queueSeedSpike', async (req) => {
    const issueKey = (req.payload && req.payload.issueKey) || 'MOBL-58';
    const projectKey = (req.payload && req.payload.projectKey) || 'MOBL';

    const proposeResult = await executor.propose({
        action: {
            type: 'comment',
            input: { issueKey, body: 'Gina Phase 2.4 queue smoke test - approve or reject me from the queue above.' },
        },
        projectKey,
        target: { kind: 'issue', id: issueKey },
        sources: [
            { kind: 'issue', id: issueKey, fetchedAt: new Date().toISOString() },
            { kind: 'issue', id: issueKey, fetchedAt: new Date().toISOString() },
        ],
        actor: 'gina-queue-seed-spike',
    });

    return proposeResult;
});

// Phase 2.4: the approval/escalation queue's real (non-debug) data and
// actions. Visual polish is explicitly deferred to Phase 7; this exposes the
// underlying queryable queue and lets a human actually approve/reject a
// proposed action or undo an executed one, which the UI below renders
// plainly for now.
resolver.define('getPendingActions', async () => {
    return executor.listPending();
});

resolver.define('approveQueuedAction', async (req) => {
    const actionId = req.payload?.actionId;
    const result = await executor.approve(actionId, req.context.accountId);
    return { ok: true, result };
});

resolver.define('rejectQueuedAction', async (req) => {
    const actionId = req.payload?.actionId;
    await executor.reject(actionId, req.context.accountId);
    return { ok: true };
});

resolver.define('undoExecutedAction', async (req) => {
    const actionId = req.payload?.actionId;
    await executor.undo(actionId, req.context.accountId);
    return { ok: true };
});

// Phase 3.4: Gina home's status and activity view. Visual polish is
// explicitly deferred to Phase 7; this is the real (non-debug, kept past
// Phase 7) status summary and activity feed, reusing the same skills the
// Rovo actions already call.
resolver.define('getGinaHomeStatus', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        return { error: 'projectKey is required' };
    }
    const [status, risks] = await Promise.all([
        getProjectStatus(projectKey),
        getDeliveryRisks(projectKey),
    ]);
    return { status, risks };
});

resolver.define('getActivity', async () => {
    return listRecentActivity(20);
});

// A combined project-status report across one or more projects the
// developer picks - the same real status/risk reads getGinaHomeStatus
// already does, one project at a time, just scoped to a chosen set and
// flattened into a downloadable file instead of the Overview tab's view.
resolver.define('exportProjectStatusReport', async (req) => {
    const projectKeys: string[] = req.payload?.projectKeys ?? [];
    if (projectKeys.length === 0) {
        return { ok: false, error: 'Select at least one project.' };
    }
    const rows = await Promise.all(projectKeys.map(async (projectKey) => {
        const [status, risks] = await Promise.all([
            getProjectStatus(projectKey),
            getDeliveryRisks(projectKey),
        ]);
        return { projectKey, status, risks };
    }));
    return { ok: true, csv: toProjectStatusReportCsv(rows) };
});

// Phase 4.1: which Confluence space holds a project's meeting notes.
// Resolves the key to a space before saving it - work.md's own "and a check
// that Gina can read it" requirement - rather than trusting a typo'd key
// until the first page event silently never matches anything.
resolver.define('setNotesSpace', async (req) => {
    const projectKey = req.payload?.projectKey;
    const spaceKey = req.payload?.spaceKey;
    if (!projectKey || !spaceKey) {
        return { ok: false, error: 'projectKey and spaceKey are both required' };
    }

    const space = await getSpaceByKey(spaceKey);
    if (!space) {
        return { ok: false, error: `No space "${spaceKey}" found, or Gina doesn't have permission to view it.` };
    }

    const current = await getSettings(projectKey);
    await setSettings(projectKey, { ...current, notesSpaceKey: space.key, notesSpaceId: space.id });
    return { ok: true, spaceKey: space.key, spaceId: space.id, spaceName: space.name };
});

resolver.define('getNotesSpace', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        return { notesSpaceKey: null, notesSpaceId: null };
    }
    const settings = await getSettings(projectKey);
    return { notesSpaceKey: settings.notesSpaceKey ?? null, notesSpaceId: settings.notesSpaceId ?? null };
});

// Phase 7.3: the settings data model (actionLevels, protectedScope,
// shadowMode) has existed in store/settings.ts since Phase 2.2 and the gate
// has always read it (actions/executor.ts) - this is the first UI-facing way
// to actually set it, instead of only the dev-tools spike's hardcoded demo.
resolver.define('getProjectSettings', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        return { ok: false, error: 'projectKey is required' };
    }
    const settings = await getSettings(projectKey);
    return {
        ok: true,
        actionLevels: settings.actionLevels,
        protectedScope: settings.protectedScope,
        shadowMode: settings.shadowMode ?? false,
        boardId: settings.boardId ?? null,
    };
});

resolver.define('updateProjectSettings', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        return { ok: false, error: 'projectKey is required' };
    }
    const current = await getSettings(projectKey);
    const actionLevels = req.payload?.actionLevels ?? current.actionLevels;
    const protectedScope = req.payload?.protectedScope ?? current.protectedScope;
    const shadowMode = req.payload?.shadowMode ?? current.shadowMode ?? false;
    const boardId = req.payload?.boardId !== undefined ? req.payload.boardId : current.boardId;
    await setSettings(projectKey, { ...current, actionLevels, protectedScope, shadowMode, boardId });
    return { ok: true, actionLevels, protectedScope, shadowMode, boardId: boardId ?? null };
});

// Onboarding: let a person pick which of a tracked project's boards Gina
// should place new issues on and read sprint state from, from a real list
// of boards they actually have access to - same pattern as listJiraProjects
// and listConfluenceSpaces below, not a typed-in board id.
resolver.define('listBoardsForProject', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        return { boards: [] };
    }
    return { boards: await getBoardsForProject(projectKey) };
});

resolver.define('exportAuditLog', async (req) => {
    const projectKey = req.payload?.projectKey;
    const activity = await listAllActivity();
    const filtered = projectKey
        ? activity.filter((item) => (
            (item.entry.target.kind === 'project' && item.entry.target.id === projectKey)
            || (item.entry.target.kind === 'issue' && item.entry.target.id.startsWith(`${projectKey}-`))
        ))
        : activity;
    return { csv: toAuditCsv(filtered), rowCount: filtered.length };
});

// Phase 4 smoke test: resolves a known fixture page's real space, configures
// it as MOBL's notes space via the real setNotesSpace path, runs the real
// proposeMeetingNotesTasks() skill against it, then restores whatever
// notes-space setting MOBL had before. Temporary - remove alongside the
// other debug endpoints in Phase 7.
resolver.define('meetingNotesSetupSpike', async (req) => {
    const pageId = (req.payload && req.payload.pageId) || '3309573';
    const projectKey = (req.payload && req.payload.projectKey) || 'MOBL';

    const page = await getPage(pageId);
    if (!page?.spaceId) {
        return { error: `could not read page ${pageId} or it has no spaceId` };
    }

    const spaceRes = await api.asApp().requestConfluence(route`/wiki/api/v2/spaces?ids=${page.spaceId}`);
    const spaceBody = await spaceRes.json();
    const space = spaceBody.results?.[0];
    if (!space) {
        return { error: `could not resolve space id ${page.spaceId} to a key` };
    }

    const before = await getSettings(projectKey);
    // Re-resolves by key (not just reusing the ids-based lookup above) to
    // also exercise getSpaceByKey() - the same function the real
    // setNotesSpace resolver uses.
    const resolvedByKey = await getSpaceByKey(space.key);
    await setSettings(projectKey, { ...before, notesSpaceKey: resolvedByKey.key, notesSpaceId: resolvedByKey.id });

    const proposeResult = await proposeMeetingNotesTasks(pageId, projectKey, 'meeting-notes-spike');

    await setSettings(projectKey, before);

    return {
        pageId,
        projectKey,
        resolvedSpaceKey: space.key,
        resolvedSpaceId: space.id,
        proposeResult,
    };
});

// Real (non-debug, kept past Phase 7) VCS webhook connection settings: the
// admin pastes this URL into GitHub/GitLab/Bitbucket Cloud's own webhook
// settings page for any repo they want Gina to react to. One shared secret
// for the whole installation, embedded in the URL path (see
// store/vcsWebhook.ts for why a uniform path secret instead of per-provider
// signing).
resolver.define('getVcsWebhookInfo', async () => {
    const secret = await getOrCreateWebhookSecret();
    const baseUrl = await webTrigger.getUrl('gina-vcs-webhook');
    return { url: `${baseUrl}/${secret}` };
});

resolver.define('rotateVcsWebhookSecret', async () => {
    const secret = await rotateWebhookSecret();
    const baseUrl = await webTrigger.getUrl('gina-vcs-webhook');
    return { url: `${baseUrl}/${secret}` };
});

// Phase 7.1: the first-run checklist's state. One call so the "Get started"
// tab can compute all four checklist items' done/not-done state without a
// resolver round trip per item. "Confirm permissions" has no stored state of
// its own - Forge already gated every scope this app uses at install/upgrade
// time (see docs/pending-tasks.md's version-bump notes), so there is nothing
// further to "confirm" here; the checklist shows it as always satisfied,
// with an explanation, rather than faking a toggle for a step that doesn't
// exist on this platform.
resolver.define('getFirstRunState', async (req) => {
    const accountId = req.context.accountId;
    const [trackedProjects, tutorialSeen, sampleIssue, lastWebhookReceivedAt] = await Promise.all([
        getTrackedProjects(),
        getTutorialSeen(accountId),
        getSampleIssue(accountId),
        getLastWebhookReceivedAt(),
    ]);
    return { trackedProjects, tutorialSeen, sampleIssue, lastWebhookReceivedAt };
});

// Phase 7's easier onboarding: real pickers instead of type-from-memory
// text fields, for the two checklist steps that used to ask for a raw key.
resolver.define('listJiraProjects', async () => {
    return { projects: await listJiraProjects() };
});

resolver.define('listConfluenceSpaces', async () => {
    return { spaces: await listConfluenceSpaces() };
});

resolver.define('addTrackedProject', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        throw new Error('projectKey is required');
    }
    return { trackedProjects: await addTrackedProject(projectKey) };
});

resolver.define('removeTrackedProject', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        throw new Error('projectKey is required');
    }
    return { trackedProjects: await removeTrackedProject(projectKey) };
});

resolver.define('setTutorialSeen', async (req) => {
    const seen = req.payload?.seen ?? true;
    await setTutorialSeen(req.context.accountId, seen);
    return { tutorialSeen: seen };
});

// Phase 7.1's "Try Gina" step: creates a real sample issue directly through
// actions/createIssue.ts (see skills/onboarding/tryGina.ts for why this
// bypasses the propose()/gate pipeline), and remembers it against this
// person's accountId so a page reload still offers "Clean up" instead of
// losing track of a live sample object.
resolver.define('tryGinaCreateSample', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        throw new Error('projectKey is required');
    }
    const accountId = req.context.accountId;
    const state = await createSampleIssue(projectKey);
    await setSampleIssue(accountId, state);
    return state;
});

resolver.define('tryGinaCleanupSample', async (req) => {
    const accountId = req.context.accountId;
    const state = await getSampleIssue(accountId);
    if (!state) {
        return { ok: true };
    }
    await cleanupSampleIssue(state);
    await setSampleIssue(accountId, null);
    return { ok: true };
});

// The Gina-home chat box: a second front door onto the exact same tools the
// Rovo agent already has (see skills/chat/respond.ts) - not a new, separate
// capability. req.context already carries accountId/cloudId directly for a
// Custom UI resolver (unlike a Rovo action's nested context shape - see S11
// in docs/spikes.md), and respond()'s tool dispatch passes it straight
// through to runWorkSync(), which already knows how to read both shapes.
resolver.define('chatSend', async (req) => {
    const history = (req.payload?.history ?? []) as ChatMessage[];
    const documentContext = req.payload?.documentContext as string | undefined;
    const currentProjectKey = req.payload?.currentProjectKey as string | undefined;
    const { text, proposedCount } = await respond(history, documentContext, req.context, currentProjectKey);
    return { reply: text, proposedCount };
});

// "How soon do projects get updates?" - sourced cadence/velocity figures
// from the three real channels Gina actually touches: Jira issue throughput,
// the meeting-notes-to-task pipeline, and autonomous VCS reactions. See
// skills/analytics/compute.ts for why these stay three separate readings
// rather than one blended number.
resolver.define('getProjectAnalytics', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        throw new Error('projectKey is required');
    }
    return getProjectAnalytics(projectKey);
});

// "How to make sprints better" starts with an honest read on the current
// one - see skills/analytics/sprint.ts.
resolver.define('getSprintHealth', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        throw new Error('projectKey is required');
    }
    return getSprintHealth(projectKey);
});

// Follow-up nudges: proposes a comment (with an @ mention, so Jira emails
// the assignee for real) for each overdue/stalled issue with an assignee.
// Goes through the same propose()/gate pipeline as every other write - see
// skills/followUp/nudge.ts for why this is the Runs-on-Atlassian-safe
// reading of "send follow-up emails".
resolver.define('proposeFollowUps', async (req) => {
    const projectKey = req.payload?.projectKey;
    if (!projectKey) {
        throw new Error('projectKey is required');
    }
    return proposeFollowUps(projectKey, `gina-home:${req.context.accountId}`);
});

// Real neural TTS (ElevenLabs), an upgrade over the browser's own
// speechSynthesis voices - see skills/chat/tts.ts for why this is the one
// genuine external call in the app, and what that costs. Never throws: a
// missing key or a failed request both come back as { ok: false }, which
// the frontend treats as "fall back to the browser voice", not an error.
resolver.define('textToSpeech', async (req) => {
    const text = req.payload?.text;
    if (!text) {
        throw new Error('text is required');
    }
    const result = await textToSpeechElevenLabs(text, req.payload?.voiceId);
    if ('error' in result) {
        console.log('textToSpeech:', result.error);
    } else {
        console.log('textToSpeech: ok,', result.audioBase64.length, 'base64 chars');
    }
    return result;
});

resolver.define('getElevenLabsVoices', async () => {
    return { voices: ELEVENLABS_VOICES, configured: Boolean(process.env.ELEVENLABS_API_KEY) };
});

// Lets the frontend hide the Developer tools tab (raw diagnostic spikes,
// not meant for a real production audience) once this app is actually
// running in production - environmentType comes from Forge itself, so
// there's nothing to configure per-install.
resolver.define('getEnvironmentType', async (req) => {
    return { environmentType: req.context.environmentType };
});

export const handler = resolver.getDefinitions();
