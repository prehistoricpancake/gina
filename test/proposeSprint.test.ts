jest.mock('../src/context/confluence', () => ({
    getPage: jest.fn(),
}));
jest.mock('../src/context/jira', () => ({
    getBoardsForProject: jest.fn(),
}));
jest.mock('../src/actions/executor', () => ({
    propose: jest.fn(),
}));

import { getPage } from '../src/context/confluence';
import { getBoardsForProject } from '../src/context/jira';
import * as executor from '../src/actions/executor';
import { proposeSprintFromMeetingNotes } from '../src/skills/meetingNotes/proposeSprint';

const mockGetPage = getPage as jest.Mock;
const mockGetBoards = getBoardsForProject as jest.Mock;
const mockPropose = executor.propose as jest.Mock;

function pageWithTasks(taskXml: string) {
    return {
        _links: { webui: '/wiki/spaces/TEAM/pages/123' },
        body: { storage: { value: `<ac:task-list>${taskXml}</ac:task-list>` } },
    };
}

function taskXml(body: string) {
    return `<ac:task><ac:task-status>incomplete</ac:task-status><ac:task-body>${body}</ac:task-body></ac:task>`;
}

beforeEach(() => {
    mockGetPage.mockReset();
    mockGetBoards.mockReset().mockResolvedValue([{ id: 7, name: 'MOBL board', type: 'scrum' }]);
    mockPropose.mockReset().mockResolvedValue({ actionId: 'act-1', decision: { outcome: 'propose', reason: 'default' }, executed: false });
});

describe('skills/meetingNotes proposeSprintFromMeetingNotes', () => {
    it('returns no output when the page does not exist', async () => {
        mockGetPage.mockResolvedValue(null);
        const result = await proposeSprintFromMeetingNotes('123', 'MOBL', 'meeting-notes-trigger');
        expect(result).toEqual({ pageId: '123', proposals: [] });
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('does nothing when no task matches the literal "sprint:" pattern', async () => {
        mockGetPage.mockResolvedValue(pageWithTasks(taskXml('Just a regular action item')));
        const result = await proposeSprintFromMeetingNotes('123', 'MOBL', 'meeting-notes-trigger');
        expect(result).toEqual({ pageId: '123', proposals: [] });
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('proposes creating a sprint named after the text following "Sprint:"', async () => {
        mockGetPage.mockResolvedValue(pageWithTasks(taskXml('Sprint: Checkout redesign')));

        const result = await proposeSprintFromMeetingNotes('123', 'MOBL', 'meeting-notes-trigger');

        expect(mockGetBoards).toHaveBeenCalledWith('MOBL');
        expect(mockPropose).toHaveBeenCalledWith(expect.objectContaining({
            action: {
                type: 'createSprint',
                input: { name: 'Checkout redesign', originBoardId: 7, goal: expect.stringContaining('/wiki/spaces/TEAM/pages/123') },
            },
            projectKey: 'MOBL',
            target: { kind: 'project', id: 'MOBL' },
            actor: 'meeting-notes-trigger',
        }));
        expect(result.proposals).toEqual([{ sprintName: 'Checkout redesign', actionId: 'act-1', outcome: 'propose' }]);
    });

    it('recognises "New sprint:" and "Start sprint:" prefixes too', async () => {
        mockGetPage.mockResolvedValue(pageWithTasks(
            taskXml('New sprint: Onboarding polish') + taskXml('Start Sprint: Billing cleanup')
        ));

        const result = await proposeSprintFromMeetingNotes('123', 'MOBL', 'meeting-notes-trigger');

        expect(result.proposals.map((p) => p.sprintName).sort()).toEqual(['Billing cleanup', 'Onboarding polish']);
    });

    it('does nothing when the project has no Scrum board to create a sprint on', async () => {
        mockGetBoards.mockResolvedValue([]);
        mockGetPage.mockResolvedValue(pageWithTasks(taskXml('Sprint: Checkout redesign')));

        const result = await proposeSprintFromMeetingNotes('123', 'MOBL', 'meeting-notes-trigger');

        expect(result).toEqual({ pageId: '123', proposals: [] });
        expect(mockPropose).not.toHaveBeenCalled();
    });

    it('de-dupes an identical sprint name mentioned twice on the same page', async () => {
        mockGetPage.mockResolvedValue(pageWithTasks(
            taskXml('Sprint: Checkout redesign') + taskXml('sprint: Checkout redesign')
        ));

        const result = await proposeSprintFromMeetingNotes('123', 'MOBL', 'meeting-notes-trigger');

        expect(mockPropose).toHaveBeenCalledTimes(1);
        expect(result.proposals).toHaveLength(1);
    });
});
