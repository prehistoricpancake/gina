import { toProjectStatusReportCsv } from '../src/skills/status/report';

describe('skills/status toProjectStatusReportCsv', () => {
    it('writes a summary section and a risks section for a single project', () => {
        const csv = toProjectStatusReportCsv([
            {
                projectKey: 'MOBL',
                status: {
                    projectKey: 'MOBL',
                    totalIssues: 55,
                    byStatusCategory: { toDo: 38, inProgress: 14, done: 3 },
                    overdueCount: 16,
                    unassignedCount: 0,
                    codeStatusMessage: 'There is no code data connected for a project-wide status.',
                    sources: [],
                },
                risks: [
                    { issueKey: 'MOBL-9', risk: 'stalled', reason: 'Not updated in 1357 days', sources: [] },
                ],
            },
        ]);

        const lines = csv.split('\n');
        expect(lines[0]).toBe('Project Status Summary');
        expect(lines[1]).toBe('Project,Total Issues,To Do,In Progress,Done,Overdue,Unassigned,Code Status');
        expect(lines[2]).toBe('MOBL,55,38,14,3,16,0,There is no code data connected for a project-wide status.');
        expect(lines[3]).toBe('');
        expect(lines[4]).toBe('Delivery Risks');
        expect(lines[5]).toBe('Project,Issue,Risk,Reason');
        expect(lines[6]).toBe('MOBL,MOBL-9,stalled,Not updated in 1357 days');
    });

    it('covers multiple projects in one report, each contributing its own summary row', () => {
        const row = (projectKey: string) => ({
            projectKey,
            status: {
                projectKey,
                totalIssues: 1,
                byStatusCategory: { toDo: 1, inProgress: 0, done: 0 },
                overdueCount: 0,
                unassignedCount: 0,
                codeStatusMessage: 'ok',
                sources: [],
            },
            risks: [],
        });

        const csv = toProjectStatusReportCsv([row('MOBL'), row('LEO')]);
        const lines = csv.split('\n');
        expect(lines[2]).toBe('MOBL,1,1,0,0,0,0,ok');
        expect(lines[3]).toBe('LEO,1,1,0,0,0,0,ok');
    });

    it('writes "(none)" under the risks section when nothing is at risk', () => {
        const csv = toProjectStatusReportCsv([
            {
                projectKey: 'MOBL',
                status: {
                    projectKey: 'MOBL',
                    totalIssues: 1,
                    byStatusCategory: { toDo: 1, inProgress: 0, done: 0 },
                    overdueCount: 0,
                    unassignedCount: 0,
                    codeStatusMessage: 'ok',
                    sources: [],
                },
                risks: [],
            },
        ]);

        const lines = csv.split('\n');
        expect(lines[lines.length - 1]).toBe('(none)');
    });

    it('quotes a field containing a comma', () => {
        const csv = toProjectStatusReportCsv([
            {
                projectKey: 'MOBL',
                status: {
                    projectKey: 'MOBL',
                    totalIssues: 1,
                    byStatusCategory: { toDo: 1, inProgress: 0, done: 0 },
                    overdueCount: 0,
                    unassignedCount: 0,
                    codeStatusMessage: 'ok, but no code data connected',
                    sources: [],
                },
                risks: [],
            },
        ]);

        expect(csv).toContain('"ok, but no code data connected"');
    });
});
