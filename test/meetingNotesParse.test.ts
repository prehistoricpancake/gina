import * as fs from 'fs';
import * as path from 'path';
import { parseTasks, parseMentions, parseDecisions } from '../src/skills/meetingNotes/parse';

const storageBody = fs.readFileSync(
    path.join(__dirname, 'fixtures/meetingNotes.storage.xml'),
    'utf-8'
);

describe('meetingNotes parse', () => {
    it('parses tasks, distinguishing mentioned vs plain-name assignees', () => {
        const tasks = parseTasks(storageBody);
        expect(tasks).toHaveLength(2);

        expect(tasks[0].status).toBe('incomplete');
        expect(tasks[0].mentionAccountIds).toEqual(['60ad2d2a06bf0c006a42fa84']);
        expect(tasks[0].text).toContain('Write the spike notes');

        expect(tasks[1].status).toBe('complete');
        expect(tasks[1].mentionAccountIds).toEqual([]);
        expect(tasks[1].text).toBe('Ask Priya to review the demo video script');
    });

    it('finds every mention on the page, not just inside tasks', () => {
        const mentions = parseMentions(storageBody);
        expect(mentions).toEqual([
            '712020:961fd1f2-2a00-4113-ab2a-f466d16aed95',
            '60ad2d2a06bf0c006a42fa84',
        ]);
    });

    it('parses decision state', () => {
        const decisions = parseDecisions(storageBody);
        expect(decisions).toEqual([{ state: 'DECIDED' }]);
    });

    it('returns no output when there is nothing to find', () => {
        expect(parseTasks('<p>no tasks here</p>')).toEqual([]);
        expect(parseMentions('<p>no mentions here</p>')).toEqual([]);
        expect(parseDecisions('<p>no decisions here</p>')).toEqual([]);
    });
});
