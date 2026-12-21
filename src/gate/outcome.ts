import { GateDecision, GateInput, GateOutcome } from './types';
import { blastRadiusOf, evidenceStrengthOf, reversibilityOf } from './signals';

const SEVERITY: Record<GateOutcome, number> = { auto: 0, propose: 1, escalate: 2, refuse: 3 };

function stricter(current: GateDecision, candidate: GateDecision): GateDecision {
    return SEVERITY[candidate.outcome] > SEVERITY[current.outcome] ? candidate : current;
}

// Scores a proposed action against work.md Phase 2.2's signals and returns
// one outcome with a single reason - only the most restrictive signal that
// fired needs explaining to a reviewer, not every signal that was checked.
//
// Track record / earned autonomy (Phase 5.4) isn't built yet. Until then,
// `configuredLevel` (an admin's explicit override, read from
// store/settings.ts by the caller) is the only way an action type starts
// above the "propose" default; every other signal here can only push the
// outcome to something MORE cautious than that floor, never less - so a
// misconfigured "auto" can't bypass a missing source or a protected-scope
// match.
export function decide(input: GateInput): GateDecision {
    let decision: GateDecision = input.configuredLevel
        ? {
            outcome: input.configuredLevel,
            reason: `action level for "${input.actionType}" is configured as "${input.configuredLevel}" for this project`,
        }
        : {
            outcome: 'propose',
            reason: 'no action level is configured for this type yet; defaulting to "propose"',
        };

    const evidence = evidenceStrengthOf(input.sources);
    if (evidence === 'none') {
        decision = stricter(decision, { outcome: 'refuse', reason: 'no sources back this proposal' });
    } else if (evidence === 'weak') {
        decision = stricter(decision, { outcome: 'propose', reason: 'only one source backs this proposal' });
    }

    if (input.matchedProtectedScope) {
        decision = stricter(decision, {
            outcome: 'escalate',
            reason: `target falls in this project's protected scope ("${input.matchedProtectedScope}")`,
        });
    }

    if (input.hasConflict) {
        decision = stricter(decision, { outcome: 'escalate', reason: 'a conflicting claim exists for this target' });
    }

    if (input.isAmbiguous) {
        decision = stricter(decision, { outcome: 'propose', reason: 'the proposal is ambiguous or low-confidence' });
    }

    if (reversibilityOf(input.actionType) === 'low') {
        decision = stricter(decision, { outcome: 'escalate', reason: `"${input.actionType}" is not reliably reversible` });
    }

    if (blastRadiusOf(input.actionType) === 'high') {
        decision = stricter(decision, { outcome: 'escalate', reason: `"${input.actionType}" has a high blast radius` });
    }

    return decision;
}
