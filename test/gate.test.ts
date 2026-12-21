import { reversibilityOf, blastRadiusOf, evidenceStrengthOf } from '../src/gate/signals';
import { decide } from '../src/gate/outcome';
import { Source } from '../src/llm/types';

const oneSource: Source[] = [{ kind: 'issue', id: 'MOBL-58', fetchedAt: '2026-12-20T09:00:00.000Z' }];
const twoSources: Source[] = [
    { kind: 'issue', id: 'MOBL-58', fetchedAt: '2026-12-20T09:00:00.000Z' },
    { kind: 'pull-request', id: 'PR-1', fetchedAt: '2026-12-20T09:00:00.000Z' },
];

describe('gate/signals', () => {
    it('rates the always-invertible, low-blast-radius actions as high/low', () => {
        for (const actionType of ['comment', 'assign', 'setDueDate', 'linkIssues'] as const) {
            expect(reversibilityOf(actionType)).toBe('high');
            expect(blastRadiusOf(actionType)).toBe('low');
        }
    });

    it('rates conditionally-invertible actions as medium, editPageSection as high blast radius', () => {
        expect(reversibilityOf('transitionIssue')).toBe('medium');
        expect(reversibilityOf('createIssue')).toBe('medium');
        expect(reversibilityOf('editPageSection')).toBe('medium');
        expect(blastRadiusOf('transitionIssue')).toBe('medium');
        expect(blastRadiusOf('createIssue')).toBe('medium');
        expect(blastRadiusOf('editPageSection')).toBe('high');
    });

    it('scores evidence strength by source count', () => {
        expect(evidenceStrengthOf([])).toBe('none');
        expect(evidenceStrengthOf(oneSource)).toBe('weak');
        expect(evidenceStrengthOf(twoSources)).toBe('strong');
    });
});

describe('gate/outcome decide', () => {
    it('defaults to propose when no action level is configured', () => {
        const decision = decide({ actionType: 'comment', sources: twoSources });
        expect(decision.outcome).toBe('propose');
        expect(decision.reason).toMatch(/defaulting to "propose"/);
    });

    it('honours an explicit "auto" override when nothing else objects', () => {
        const decision = decide({ actionType: 'comment', sources: twoSources, configuredLevel: 'auto' });
        expect(decision.outcome).toBe('auto');
    });

    it('refuses outright when there are no sources, even with "auto" configured', () => {
        const decision = decide({ actionType: 'comment', sources: [], configuredLevel: 'auto' });
        expect(decision.outcome).toBe('refuse');
        expect(decision.reason).toMatch(/no sources/);
    });

    it('caps at propose when only one source backs the proposal', () => {
        const decision = decide({ actionType: 'comment', sources: oneSource, configuredLevel: 'auto' });
        expect(decision.outcome).toBe('propose');
        expect(decision.reason).toMatch(/only one source/);
    });

    it('escalates when the target matches the project\'s protected scope, even with "auto" configured', () => {
        const decision = decide({
            actionType: 'comment',
            sources: twoSources,
            configuredLevel: 'auto',
            matchedProtectedScope: 'billing',
        });
        expect(decision.outcome).toBe('escalate');
        expect(decision.reason).toMatch(/protected scope \("billing"\)/);
    });

    it('escalates on a conflicting claim', () => {
        const decision = decide({ actionType: 'comment', sources: twoSources, configuredLevel: 'auto', hasConflict: true });
        expect(decision.outcome).toBe('escalate');
        expect(decision.reason).toMatch(/conflicting claim/);
    });

    it('proposes (never auto) when the proposal is flagged ambiguous', () => {
        const decision = decide({ actionType: 'comment', sources: twoSources, configuredLevel: 'auto', isAmbiguous: true });
        expect(decision.outcome).toBe('propose');
        expect(decision.reason).toMatch(/ambiguous/);
    });

    it('escalates a high-blast-radius action type even with "auto" configured and strong evidence', () => {
        const decision = decide({ actionType: 'editPageSection', sources: twoSources, configuredLevel: 'auto' });
        expect(decision.outcome).toBe('escalate');
        expect(decision.reason).toMatch(/high blast radius/);
    });

    it('never downgrades: an admin "escalate" override stays escalate even with strong evidence and no other flags', () => {
        const decision = decide({ actionType: 'comment', sources: twoSources, configuredLevel: 'escalate' });
        expect(decision.outcome).toBe('escalate');
    });

    it('never downgrades: a protected-scope escalate is not pulled back down by an unrelated ambiguity flag', () => {
        const decision = decide({
            actionType: 'comment',
            sources: twoSources,
            matchedProtectedScope: 'billing',
            isAmbiguous: true,
        });
        expect(decision.outcome).toBe('escalate');
    });

    it('an admin "refuse" override cannot be bypassed by strong evidence', () => {
        const decision = decide({ actionType: 'comment', sources: twoSources, configuredLevel: 'refuse' });
        expect(decision.outcome).toBe('refuse');
    });
});
