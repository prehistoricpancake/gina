import { getIssue } from '../context/jira';
import { checkWorkSync } from '../skills/workSync/check';
import { getProjectStatus as computeProjectStatus } from '../skills/status/projectStatus';
import { getDeliveryRisks as computeDeliveryRisks } from '../skills/deliveryRisk/check';

// S8/S9 spike + Phase 5 seed: a Rovo action an agent (or an MCP client) can
// invoke. Always returns sources and a fetch time, per work.md's rule that
// status answers must be sourced, never guessed.
export async function getIssueStatus(payload: { issueKey: string }, context?: any) {
    // Names/identity supplied by a caller (agent or MCP client) are logged for
    // audit, never trusted for rights (work.md 5.2) - the real authorization
    // check happens in getIssue()'s asApp() call, scoped by installation.
    console.log('getIssueStatus: called by', extractAccountId(context));
    const issue = await getIssue(payload.issueKey);
    if (!issue) {
        return {
            found: false,
            issueKey: payload.issueKey,
            message: `No issue found for key ${payload.issueKey}.`,
        };
    }

    return {
        found: true,
        issueKey: issue.key,
        summary: issue.fields?.summary ?? null,
        status: issue.fields?.status?.name ?? null,
        assignee: issue.fields?.assignee?.displayName ?? null,
        sources: [{ issueKey: issue.key, fetchedAt: new Date().toISOString() }],
    };
}

// Confirmed by a real invocation (forge logs) via the native rovo:agent -
// see docs/spikes.md's S11: a Rovo action's context arrives as
// { principal: { accountId }, installContext, installation: { contexts: [
// { cloudId, workspaceId, resourceOwner } ] } }, not the top-level
// `context.accountId`/`context.cloudId` the generic Action docs example
// implies. The rovo:mcp path (S9) logs the same `principal.accountId` shape,
// so this is shared by both callers.
export function extractAccountId(context: any): string {
    return context?.principal?.accountId ?? context?.accountId ?? 'unknown';
}

export function extractCloudId(context: any): string | undefined {
    const jiraContext = context?.installation?.contexts?.find((c: any) => c.resourceOwner === 'jira');
    return jiraContext?.cloudId ?? context?.cloudId;
}

// Phase 3.1 work-sync skill, exposed as a Rovo action/mcp tool. Needs a real
// user's identity and cloudId to query the Teamwork Graph (Tier B, as-user
// only - see src/context/graph.ts).
export async function runWorkSync(payload: { issueKey: string }, context?: any) {
    const cloudId = extractCloudId(context);
    const accountId = extractAccountId(context);

    if (!cloudId) {
        return {
            issueKey: payload.issueKey,
            message: 'Could not determine the site (cloudId) for this request - no code-status check was run.',
            proposed: false,
        };
    }

    return checkWorkSync(payload.issueKey, cloudId, accountId);
}

// Phase 3.2 status skill, exposed as a Rovo action/mcp tool: project-level
// "how's X going?" answers, always with sources and age.
export async function getProjectStatus(payload: { projectKey: string }) {
    return computeProjectStatus(payload.projectKey);
}

// Phase 3.3 delivery-risk skill, exposed as a Rovo action/mcp tool. Plain
// rules only (overdue, no owner, stalled, blocked) - read-only, proposes
// nothing, silent (an empty list) when no risk is found rather than forcing
// a finding.
export async function getDeliveryRisks(payload: { projectKey: string }) {
    const findings = await computeDeliveryRisks(payload.projectKey);
    return {
        projectKey: payload.projectKey,
        findings,
        message: findings.length === 0 ? 'No delivery risks found for this project right now.' : undefined,
    };
}
