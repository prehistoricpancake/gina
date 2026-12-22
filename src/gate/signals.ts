import { ActionType } from '../actions/types';
import { Source } from '../llm/types';

export type ReversibilityLevel = 'high' | 'medium' | 'low';
export type BlastRadiusLevel = 'low' | 'medium' | 'high';
export type EvidenceStrength = 'none' | 'weak' | 'strong';

// How reliably each action type's invert() can undo it, and how visible or
// wide-reaching its effect is. Static per action type, not per instance -
// Phase 2.1's actions/ modules already show which are unconditionally
// invertible (comment, assign, setDueDate, linkIssues) versus only
// conditionally so: transitionIssue's undo depends on the workflow having a
// transition back; createIssue's undo window is short (deleting the issue
// stops being safe once anything else references it); editPageSection
// overwrites a document other people may be actively watching.
const REVERSIBILITY: Record<ActionType, ReversibilityLevel> = {
    comment: 'high',
    assign: 'high',
    setDueDate: 'high',
    linkIssues: 'high',
    transitionIssue: 'medium',
    createIssue: 'medium',
    editPageSection: 'medium',
    // Undo only works while the sprint is still "future" (not started) -
    // same conditional-reversibility reasoning as createIssue.
    createSprint: 'medium',
    // A single-field PUT, unconditionally reversible like setDueDate.
    updateIssueSummary: 'high',
};

const BLAST_RADIUS: Record<ActionType, BlastRadiusLevel> = {
    comment: 'low',
    assign: 'low',
    setDueDate: 'low',
    linkIssues: 'low',
    transitionIssue: 'medium',
    createIssue: 'medium',
    editPageSection: 'high',
    // Visible to the whole team's planning view, not just one issue - more
    // than a single createIssue, but it's additive (nothing existing is
    // touched), so not as high as overwriting a shared document.
    createSprint: 'medium',
    // One field on one existing issue, same as setDueDate.
    updateIssueSummary: 'low',
};

export function reversibilityOf(actionType: ActionType): ReversibilityLevel {
    return REVERSIBILITY[actionType];
}

export function blastRadiusOf(actionType: ActionType): BlastRadiusLevel {
    return BLAST_RADIUS[actionType];
}

// Phase 1.4's dropUnsourced() already removes empty-source findings from a
// skill's output; this is the gate's own defensive read of the same rule
// (work.md rule 6: untrusted text alone is never enough to act on).
export function evidenceStrengthOf(sources: Source[]): EvidenceStrength {
    if (sources.length === 0) {
        return 'none';
    }
    if (sources.length === 1) {
        return 'weak';
    }
    return 'strong';
}
