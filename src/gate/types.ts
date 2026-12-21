import { ActionType } from '../actions/types';
import { Source } from '../llm/types';

// The vocabulary work.md Phase 2.2 asks for. store/settings.ts's ActionLevel
// is this same type, re-exported there for backward compatibility - this is
// the one canonical definition.
export type GateOutcome = 'auto' | 'propose' | 'escalate' | 'refuse';

export interface GateDecision {
    outcome: GateOutcome;
    reason: string;
}

export interface GateInput {
    actionType: ActionType;
    // Evidence backing the proposal (work.md rule 6 / Phase 1.4's Finding
    // type). Phase 1.4's dropUnsourced() already filters empty-source
    // findings out of a skill's output; the gate checks again defensively,
    // since it can't assume every caller went through that helper.
    sources: Source[];
    // The caller's own lookup of settings.actionLevels[actionType] for this
    // project (store/settings.ts) - the gate itself doesn't touch storage,
    // to keep it a pure scoring function.
    configuredLevel?: GateOutcome;
    // Whether another pending action or a recent human edit conflicts with
    // this proposal's assumptions (e.g. two agents claiming the same issue).
    hasConflict?: boolean;
    // Whether the caller judged the proposal itself to be low-confidence or
    // open to more than one interpretation.
    isAmbiguous?: boolean;
    // The entry from the project's protectedScope list (store/settings.ts)
    // that this target matched, if any - membership-checking is the
    // caller's job, since only it knows how a target maps to a project's
    // protected scope entries (component, label, etc).
    matchedProtectedScope?: string;
}
