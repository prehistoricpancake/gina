jest.mock('@forge/api', () => ({
    __esModule: true,
    default: { asApp: jest.fn() },
    route: (strings: TemplateStringsArray, ...values: unknown[]) => strings.reduce((acc, s, i) => acc + s + (values[i] ?? ''), ''),
}));
jest.mock('@forge/kvs', () => ({
    kvs: { get: jest.fn() },
}));

import api from '@forge/api';
import { kvs } from '@forge/kvs';
import {
    pickDefaultIssueTypeId, listJiraProjects, getActiveSprintForProject,
    getActiveSprintForTrackedBoard, addIssueToSprint,
} from '../src/context/jira';

const mockRequestJira = jest.fn();
const mockKvsGet = kvs.get as jest.Mock;

beforeEach(() => {
    mockRequestJira.mockReset();
    mockKvsGet.mockReset();
    (api.asApp as jest.Mock).mockReturnValue({ requestJira: mockRequestJira });
});

function projectResponse(issueTypes: Array<{ id: string; name: string; subtask: boolean }>) {
    return { ok: true, json: async () => ({ issueTypes }) };
}

describe('context/jira pickDefaultIssueTypeId', () => {
    it('prefers a non-subtask "Task" type over other types', async () => {
        mockRequestJira.mockResolvedValue(projectResponse([
            { id: '1', name: 'Bug', subtask: false },
            { id: '2', name: 'Task', subtask: false },
            { id: '3', name: 'Subtask', subtask: true },
        ]));
        expect(await pickDefaultIssueTypeId('MOBL')).toBe('2');
    });

    it('falls back to "Story" when there is no "Task" type', async () => {
        mockRequestJira.mockResolvedValue(projectResponse([
            { id: '1', name: 'Bug', subtask: false },
            { id: '2', name: 'Story', subtask: false },
        ]));
        expect(await pickDefaultIssueTypeId('MOBL')).toBe('2');
    });

    it('falls back to the first non-subtask type when neither "Task" nor "Story" exists', async () => {
        mockRequestJira.mockResolvedValue(projectResponse([
            { id: '1', name: 'Bug', subtask: false },
        ]));
        expect(await pickDefaultIssueTypeId('MOBL')).toBe('1');
    });

    it('returns null when the project only has subtask types', async () => {
        mockRequestJira.mockResolvedValue(projectResponse([
            { id: '1', name: 'Subtask', subtask: true },
        ]));
        expect(await pickDefaultIssueTypeId('MOBL')).toBeNull();
    });
});

describe('context/jira listJiraProjects', () => {
    it('maps the raw project-search response to key/name/id', async () => {
        mockRequestJira.mockResolvedValue({
            ok: true,
            json: async () => ({ values: [{ key: 'MOBL', name: 'Mobile Dev', id: '10000', self: 'ignored' }] }),
        });

        expect(await listJiraProjects()).toEqual([{ key: 'MOBL', name: 'Mobile Dev', id: '10000' }]);
    });

    it('returns an empty array when the site has no projects visible to the user', async () => {
        mockRequestJira.mockResolvedValue({ ok: true, json: async () => ({}) });
        expect(await listJiraProjects()).toEqual([]);
    });

    it('throws when the request fails', async () => {
        mockRequestJira.mockResolvedValue({ ok: false, status: 500 });
        await expect(listJiraProjects()).rejects.toThrow(/failed: 500/);
    });
});

describe('context/jira getActiveSprintForProject', () => {
    it('is null when the project has no board', async () => {
        mockRequestJira.mockResolvedValue({ ok: true, json: async () => ({ values: [] }) });
        expect(await getActiveSprintForProject('MOBL')).toBeNull();
    });

    it('returns the first board\'s active sprint when one is running', async () => {
        mockRequestJira
            .mockResolvedValueOnce({ ok: true, json: async () => ({ values: [{ id: 7, name: 'MOBL board', type: 'scrum' }] }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ values: [{ id: 55, name: 'Sprint 5' }] }) });
        expect(await getActiveSprintForProject('MOBL')).toEqual({ id: 55, name: 'Sprint 5' });
    });
});

describe('context/jira getActiveSprintForTrackedBoard', () => {
    it('falls back to the first board when no board is explicitly tracked', async () => {
        mockKvsGet.mockResolvedValue(undefined);
        mockRequestJira
            .mockResolvedValueOnce({ ok: true, json: async () => ({ values: [{ id: 7, name: 'MOBL board', type: 'scrum' }] }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ values: [{ id: 55, name: 'Sprint 5' }] }) });
        expect(await getActiveSprintForTrackedBoard('MOBL')).toEqual({ id: 55, name: 'Sprint 5' });
    });

    it('uses the tracked board directly, skipping the project-wide board lookup', async () => {
        mockKvsGet.mockResolvedValue({ boardId: 99, actionLevels: {}, protectedScope: [] });
        mockRequestJira.mockResolvedValueOnce({ ok: true, json: async () => ({ values: [{ id: 55, name: 'Sprint 5' }] }) });
        expect(await getActiveSprintForTrackedBoard('MOBL')).toEqual({ id: 55, name: 'Sprint 5' });
        expect(mockRequestJira).toHaveBeenCalledTimes(1);
        expect(mockRequestJira.mock.calls[0][0]).toContain('/board/99/sprint');
    });
});

describe('context/jira addIssueToSprint', () => {
    it('posts the issue key to the sprint\'s issue endpoint', async () => {
        mockRequestJira.mockResolvedValue({ ok: true });
        await addIssueToSprint(55, 'MOBL-100');
        const [url, options] = mockRequestJira.mock.calls[0];
        expect(url).toContain('/rest/agile/1.0/sprint/55/issue');
        expect(JSON.parse(options.body)).toEqual({ issues: ['MOBL-100'] });
    });

    it('throws when the request fails', async () => {
        mockRequestJira.mockResolvedValue({ ok: false, status: 400 });
        await expect(addIssueToSprint(55, 'MOBL-100')).rejects.toThrow(/failed: 400/);
    });
});
