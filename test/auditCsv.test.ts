import { toAuditCsv } from '../src/store/actionLog';

describe('store/actionLog toAuditCsv', () => {
    it('writes a header row and one row per action', () => {
        const csv = toAuditCsv([
            {
                actionId: 'act-1',
                entry: {
                    actionType: 'comment',
                    status: 'executed',
                    target: { kind: 'issue', id: 'MOBL-58' },
                    outcome: 'auto',
                    reason: 'action level for "comment" is configured as "auto" for this project',
                    actor: 'vcs-webhook-github',
                    at: '2026-12-21T11:02:27.635Z',
                },
            },
        ]);

        const [header, row] = csv.split('\n');
        expect(header).toBe('actionId,at,actionType,status,outcome,reason,targetKind,targetId,actor');
        expect(row).toBe(
            'act-1,2026-12-21T11:02:27.635Z,comment,executed,auto,"action level for ""comment"" is configured as ""auto"" for this project",issue,MOBL-58,vcs-webhook-github'
        );
    });

    it('returns just the header when there is nothing to export', () => {
        expect(toAuditCsv([])).toBe('actionId,at,actionType,status,outcome,reason,targetKind,targetId,actor');
    });

    it('quotes a field containing a comma and leaves a plain field bare', () => {
        const csv = toAuditCsv([
            {
                actionId: 'act-2',
                entry: {
                    actionType: 'createSprint',
                    status: 'proposed',
                    target: { kind: 'project', id: 'MOBL' },
                    outcome: 'propose',
                    reason: 'no action level is configured for this type yet, defaulting to "propose"',
                    actor: 'meeting-notes-trigger',
                    at: '2026-12-21T09:00:00.000Z',
                },
            },
        ]);
        const row = csv.split('\n')[1];
        expect(row).toContain('"no action level is configured for this type yet, defaulting to ""propose"""');
    });
});
