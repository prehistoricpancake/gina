import { randomUUID } from 'crypto';
import { getSettings } from '../store/settings';
import { appendActionLogEntry, getActionLog, listPendingActions, ActionLogEntry, PendingAction } from '../store/actionLog';
import { decide } from '../gate/outcome';
import { GateDecision } from '../gate/types';
import { Source } from '../llm/types';
import { ProposedAction, StoredAction, executeAction, invertAction } from './index';

export interface ProposeInput {
    action: ProposedAction;
    projectKey: string;
    target: { kind: string; id: string };
    sources: Source[];
    actor: string;
    matchedProtectedScope?: string;
    hasConflict?: boolean;
    isAmbiguous?: boolean;
    // See ActionLogEntry.preview - what the action will do, not why the
    // gate chose to queue it.
    preview?: string;
}

export interface ProposeResult {
    actionId: string;
    decision: GateDecision;
    executed: boolean;
    result?: unknown;
}

// The one path through which Gina writes to Jira/Confluence (work.md rule
// 5): score the proposal with the gate, and only call the matching
// actions/* module's execute() when the gate says "auto". "propose" and
// "escalate" are logged for a human to approve()/reject() later; "refuse"
// is logged and never executed. Each actions/* module's own execute() does
// its own fresh read right before writing (Phase 2.3's stale-state check),
// so "auto" is re-checked against current state even though it runs
// immediately here.
export async function propose(input: ProposeInput): Promise<ProposeResult> {
    const actionId = randomUUID();
    const settings = await getSettings(input.projectKey);
    const configuredLevel = settings.actionLevels[input.action.type];
    // Computed here, once, so every skill gets protected-scope checking for
    // free instead of each one having to remember to check it itself - an
    // explicit caller-supplied match (for a future finer-grained case) still
    // wins if given.
    const matchedProtectedScope = input.matchedProtectedScope
        ?? settings.protectedScope.find((id) => id === input.target.id);

    const decision = decide({
        actionType: input.action.type,
        sources: input.sources,
        configuredLevel,
        hasConflict: input.hasConflict,
        isAmbiguous: input.isAmbiguous,
        matchedProtectedScope,
    });

    const baseEntry = {
        actionType: input.action.type,
        target: input.target,
        actor: input.actor,
        at: new Date().toISOString(),
    };

    if (decision.outcome === 'refuse') {
        await appendActionLogEntry(actionId, {
            ...baseEntry,
            status: 'rejected',
            sources: input.sources,
            outcome: decision.outcome,
            reason: decision.reason,
        });
        return { actionId, decision, executed: false };
    }

    const shadowed = decision.outcome === 'auto' && settings.shadowMode;

    if (decision.outcome !== 'auto' || shadowed) {
        await appendActionLogEntry(actionId, {
            ...baseEntry,
            status: 'proposed',
            input: input.action.input,
            sources: input.sources,
            outcome: decision.outcome,
            reason: shadowed ? `${decision.reason} (shadow mode: would have auto-executed)` : decision.reason,
            preview: input.preview,
        });
        return { actionId, decision, executed: false };
    }

    const { result, inverse } = await executeAction(input.action);
    // See the matching comment in approve() - transitionIssue can recreate
    // its target under a new key, and the logged target needs to follow it.
    const target = input.action.type === 'transitionIssue' && input.target.kind === 'issue'
        ? { ...input.target, id: (inverse as { issueKey: string }).issueKey }
        : input.target;
    await appendActionLogEntry(actionId, {
        ...baseEntry,
        target,
        status: 'executed',
        input: input.action.input,
        inverse,
        sources: input.sources,
        outcome: decision.outcome,
        reason: decision.reason,
    });
    return { actionId, decision, executed: true, result };
}

function latestEntry(entries: ActionLogEntry[], actionId: string): ActionLogEntry {
    const latest = entries[entries.length - 1];
    if (!latest) {
        throw new Error(`no action log entry found for actionId "${actionId}"`);
    }
    return latest;
}

// A human approves a queued ("propose"/"escalate") action. Replays the
// stored input through the normal execute path - the stale-state check
// happens inside that action type's own execute() (e.g. transitionIssue
// re-reads the current status, assign re-reads the current assignee), so
// approving something hours after it was proposed is safe.
export async function approve(actionId: string, actor: string): Promise<{ result?: unknown }> {
    const entries = await getActionLog(actionId);
    const entry = latestEntry(entries, actionId);
    if (entry.status !== 'proposed') {
        throw new Error(`approve(${actionId}): latest entry has status "${entry.status}", expected "proposed"`);
    }

    const action = { type: entry.actionType, input: entry.input } as unknown as ProposedAction;
    const { result, inverse } = await executeAction(action);
    // transitionIssue can recreate its target under a new key when the
    // original issue no longer exists (see transitionIssue.ts's
    // recreateAndTransition) - without this, the logged target (and every
    // link built from it) would keep pointing at a key that was never real.
    const target = entry.actionType === 'transitionIssue' && entry.target.kind === 'issue'
        ? { ...entry.target, id: (inverse as { issueKey: string }).issueKey }
        : entry.target;
    await appendActionLogEntry(actionId, {
        actionType: entry.actionType,
        status: 'executed',
        target,
        input: entry.input,
        actor,
        at: new Date().toISOString(),
        inverse,
    });
    return { result };
}

export async function reject(actionId: string, actor: string): Promise<void> {
    const entries = await getActionLog(actionId);
    const entry = latestEntry(entries, actionId);
    if (entry.status !== 'proposed') {
        throw new Error(`reject(${actionId}): latest entry has status "${entry.status}", expected "proposed"`);
    }
    await appendActionLogEntry(actionId, {
        actionType: entry.actionType,
        status: 'rejected',
        target: entry.target,
        actor,
        at: new Date().toISOString(),
    });
}

// Phase 2.4's approval/escalation queue data. There is no per-person
// decision-routing concept yet (that belongs with Phase 7's settings UI, an
// admin saying who decides what) so, as an honest stand-in, this groups by
// the gate outcome itself: "propose" items need any reviewer, "escalate"
// items need someone with authority over the protected scope or conflict
// that triggered the escalation.
export interface PendingQueue {
    propose: PendingAction[];
    escalate: PendingAction[];
}

export async function listPending(): Promise<PendingQueue> {
    const pending = await listPendingActions();
    return {
        propose: pending.filter((p) => p.entry.outcome === 'propose'),
        escalate: pending.filter((p) => p.entry.outcome === 'escalate'),
    };
}

// Undo only succeeds if nothing has changed since the write - each
// actions/* module's own invert() re-checks the specific value it changed
// (status, assignee, due date, comment body, page version, issue
// modification time) against what the forward write actually set, and
// throws instead of silently clobbering a human's edit made since.
export async function undo(actionId: string, actor: string): Promise<void> {
    const entries = await getActionLog(actionId);
    const entry = latestEntry(entries, actionId);
    if (entry.status !== 'executed') {
        throw new Error(`undo(${actionId}): latest entry has status "${entry.status}", expected "executed"`);
    }

    const stored = { type: entry.actionType, inverse: entry.inverse } as unknown as StoredAction;
    await invertAction(stored);
    await appendActionLogEntry(actionId, {
        actionType: entry.actionType,
        status: 'undone',
        target: entry.target,
        actor,
        at: new Date().toISOString(),
    });
}
