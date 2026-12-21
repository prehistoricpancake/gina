jest.mock('../src/store/dedup', () => ({
    isDuplicate: jest.fn(),
    markSeen: jest.fn(),
}));
jest.mock('../src/context/jira', () => ({
    getIssue: jest.fn(),
}));
jest.mock('../src/context/confluence', () => ({
    getPage: jest.fn(),
    listRecentPagesInSpace: jest.fn(),
}));
jest.mock('../src/store/settings', () => ({
    findProjectByNotesSpaceId: jest.fn(),
    listProjectsWithNotesSpace: jest.fn(),
}));
jest.mock('../src/skills/meetingNotes/propose', () => ({
    proposeMeetingNotesTasks: jest.fn(),
}));

import { isDuplicate, markSeen } from '../src/store/dedup';
import { getIssue } from '../src/context/jira';
import { getPage, listRecentPagesInSpace } from '../src/context/confluence';
import { findProjectByNotesSpaceId, listProjectsWithNotesSpace } from '../src/store/settings';
import { proposeMeetingNotesTasks } from '../src/skills/meetingNotes/propose';
import { run, runScheduledMeetingNotesCheck } from '../src/events/router';

const mockIsDuplicate = isDuplicate as jest.Mock;
const mockMarkSeen = markSeen as jest.Mock;
const mockGetIssue = getIssue as jest.Mock;
const mockGetPage = getPage as jest.Mock;
const mockListRecentPagesInSpace = listRecentPagesInSpace as jest.Mock;
const mockFindProjectByNotesSpaceId = findProjectByNotesSpaceId as jest.Mock;
const mockListProjectsWithNotesSpace = listProjectsWithNotesSpace as jest.Mock;
const mockProposeMeetingNotesTasks = proposeMeetingNotesTasks as jest.Mock;

describe('events/router', () => {
    beforeEach(() => {
        mockIsDuplicate.mockReset().mockResolvedValue(false);
        mockMarkSeen.mockReset();
        mockGetIssue.mockReset().mockResolvedValue({ key: 'MOBL-58', fields: { summary: 'Spike test issue' } });
        mockGetPage.mockReset().mockResolvedValue({ title: 'Meeting notes', spaceId: '123' });
        mockListRecentPagesInSpace.mockReset();
        mockFindProjectByNotesSpaceId.mockReset().mockResolvedValue(null);
        mockListProjectsWithNotesSpace.mockReset();
        mockProposeMeetingNotesTasks.mockReset().mockResolvedValue({ pageId: '55', taskCount: 0, proposals: [] });
    });

    it('ignores self-generated events without touching dedup or context', async () => {
        await run({ eventType: 'avi:jira:updated:issue', selfGenerated: true, issue: { id: '1' } });
        expect(mockIsDuplicate).not.toHaveBeenCalled();
        expect(mockGetIssue).not.toHaveBeenCalled();
    });

    it('skips a duplicate jira issue event without re-fetching the issue', async () => {
        mockIsDuplicate.mockResolvedValue(true);
        await run({ eventType: 'avi:jira:updated:issue', issue: { id: '1' }, timestamp: 100 });
        expect(mockMarkSeen).not.toHaveBeenCalled();
        expect(mockGetIssue).not.toHaveBeenCalled();
    });

    it('handles a new jira issue event: marks it seen and re-fetches the issue', async () => {
        await run({ eventType: 'avi:jira:created:issue', issue: { id: '1' }, timestamp: 100 });
        expect(mockMarkSeen).toHaveBeenCalledWith('jira-issue', '1', 100);
        expect(mockGetIssue).toHaveBeenCalledWith('1');
    });

    it('skips a duplicate confluence page event without re-fetching the page', async () => {
        mockIsDuplicate.mockResolvedValue(true);
        await run({ eventType: 'avi:confluence:updated:page', content: { id: '55', version: { number: 2 } } });
        expect(mockMarkSeen).not.toHaveBeenCalled();
        expect(mockGetPage).not.toHaveBeenCalled();
    });

    it('handles a new confluence page event: marks it seen and re-fetches the page', async () => {
        await run({ eventType: 'avi:confluence:created:page', content: { id: '55', version: { number: 1 } } });
        expect(mockMarkSeen).toHaveBeenCalledWith('confluence-page', '55', 1);
        expect(mockGetPage).toHaveBeenCalledWith('55');
    });

    it('logs and does nothing for an unhandled event type', async () => {
        await run({ eventType: 'avi:bitbucket:pullrequest:merged' });
        expect(mockIsDuplicate).not.toHaveBeenCalled();
    });

    it('does not propose meeting-notes tasks when the page\'s space is not configured as any project\'s notes space', async () => {
        mockFindProjectByNotesSpaceId.mockResolvedValue(null);
        await run({ eventType: 'avi:confluence:created:page', content: { id: '55', version: { number: 1 } } });
        expect(mockProposeMeetingNotesTasks).not.toHaveBeenCalled();
    });

    it('proposes meeting-notes tasks when the page\'s space matches a project\'s configured notes space', async () => {
        mockFindProjectByNotesSpaceId.mockResolvedValue('MOBL');
        await run({ eventType: 'avi:confluence:created:page', content: { id: '55', version: { number: 1 } } });
        expect(mockFindProjectByNotesSpaceId).toHaveBeenCalledWith('123');
        expect(mockProposeMeetingNotesTasks).toHaveBeenCalledWith('55', 'MOBL', 'meeting-notes-trigger');
    });

    it('does not let a meeting-notes processing failure crash event handling', async () => {
        mockFindProjectByNotesSpaceId.mockResolvedValue('MOBL');
        mockProposeMeetingNotesTasks.mockRejectedValue(new Error('boom'));
        await expect(run({ eventType: 'avi:confluence:created:page', content: { id: '55', version: { number: 1 } } }))
            .resolves.toBeUndefined();
    });
});

describe('events/router runScheduledMeetingNotesCheck', () => {
    beforeEach(() => {
        mockIsDuplicate.mockReset().mockResolvedValue(false);
        mockMarkSeen.mockReset();
        mockListRecentPagesInSpace.mockReset();
        mockFindProjectByNotesSpaceId.mockReset();
        mockListProjectsWithNotesSpace.mockReset();
        mockProposeMeetingNotesTasks.mockReset().mockResolvedValue({ pageId: '55', taskCount: 0, proposals: [] });
    });

    it('skips projects with no notes space configured', async () => {
        mockListProjectsWithNotesSpace.mockResolvedValue([{ projectKey: 'MOBL', settings: { actionLevels: {}, protectedScope: [] } }]);
        await runScheduledMeetingNotesCheck();
        expect(mockListRecentPagesInSpace).not.toHaveBeenCalled();
    });

    it('processes a page not yet seen by the live trigger, then marks it seen', async () => {
        mockListProjectsWithNotesSpace.mockResolvedValue([
            { projectKey: 'MOBL', settings: { notesSpaceId: '999', actionLevels: {}, protectedScope: [] } },
        ]);
        mockListRecentPagesInSpace.mockResolvedValue([{ id: '55', version: { number: 1 } }]);

        await runScheduledMeetingNotesCheck();

        expect(mockMarkSeen).toHaveBeenCalledWith('confluence-page', '55', 1);
        expect(mockProposeMeetingNotesTasks).toHaveBeenCalledWith('55', 'MOBL', 'meeting-notes-scheduled');
    });

    it('skips a page the live trigger already handled', async () => {
        mockListProjectsWithNotesSpace.mockResolvedValue([
            { projectKey: 'MOBL', settings: { notesSpaceId: '999', actionLevels: {}, protectedScope: [] } },
        ]);
        mockListRecentPagesInSpace.mockResolvedValue([{ id: '55', version: { number: 1 } }]);
        mockIsDuplicate.mockResolvedValue(true);

        await runScheduledMeetingNotesCheck();

        expect(mockMarkSeen).not.toHaveBeenCalled();
        expect(mockProposeMeetingNotesTasks).not.toHaveBeenCalled();
    });
});
