import { dropUnsourced, Finding } from '../src/llm/types';

describe('llm/types dropUnsourced', () => {
    it('keeps findings that carry at least one source', () => {
        const findings: Finding[] = [
            { sources: [{ kind: 'issue', id: 'MOBL-58', fetchedAt: '2026-12-20T09:00:00.000Z' }] },
        ];
        expect(dropUnsourced(findings)).toEqual(findings);
    });

    it('drops findings with an empty or missing sources array', () => {
        const findings: Finding[] = [
            { sources: [] },
            { sources: [{ kind: 'page', id: '3309573', fetchedAt: '2026-12-20T09:00:00.000Z' }] },
        ];
        expect(dropUnsourced(findings)).toEqual([findings[1]]);
    });
});
