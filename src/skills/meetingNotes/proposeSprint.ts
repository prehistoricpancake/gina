import { getPage } from '../../context/confluence';
import { getBoardsForProject } from '../../context/jira';
import { parseTasks } from './parse';
import * as executor from '../../actions/executor';
import { Source } from '../../llm/types';

export interface SprintFromNotesProposal {
    sprintName: string;
    actionId: string;
    outcome: string;
}

export interface SprintFromNotesResult {
    pageId: string;
    proposals: SprintFromNotesProposal[];
}

// A narrow, literal trigger by design, not a fuzzy "this sounds like sprint
// planning" guess: only a meeting-notes task item whose text starts with the
// literal word "sprint" (optionally preceded by start/create/new), followed
// by a colon, proposes creating a new sprint named after the rest of that
// line - e.g. a task reading "Sprint: Checkout redesign". This reuses
// parseTasks() because parseDecisions() can't help here yet - the Decisions
// section's own text isn't parsed, only its state (see parse.ts) - and the
// project's "only act on explicit structure, never infer intent from free
// text" discipline rules out guessing from prose elsewhere on the page.
const SPRINT_TASK_PATTERN = /^(?:start|create|new)?\s*sprint\s*:\s*(.+)$/i;

export async function proposeSprintFromMeetingNotes(pageId: string, projectKey: string, actor: string): Promise<SprintFromNotesResult> {
    const page = await getPage(pageId);
    if (!page) {
        return { pageId, proposals: [] };
    }

    const body = page.body?.storage?.value ?? '';
    const tasks = parseTasks(body);
    const sprintNames = [...new Set(
        tasks
            .map((t) => t.text.match(SPRINT_TASK_PATTERN)?.[1]?.trim())
            .filter((name): name is string => Boolean(name))
    )];
    if (sprintNames.length === 0) {
        return { pageId, proposals: [] };
    }

    const boards = await getBoardsForProject(projectKey);
    if (boards.length === 0) {
        return { pageId, proposals: [] }; // no Scrum board to create a sprint on - silent, not a guess
    }
    const originBoardId = boards[0].id;

    const pageLink: string = page._links?.webui ?? `Confluence page ${pageId}`;
    const fetchedAt = new Date().toISOString();
    const sources: Source[] = [{ kind: 'page', id: pageId, fetchedAt }];

    const proposals: SprintFromNotesProposal[] = [];
    for (const sprintName of sprintNames) {
        const result = await executor.propose({
            action: {
                type: 'createSprint',
                input: { name: sprintName, originBoardId, goal: `From meeting notes: ${pageLink}` },
            },
            projectKey,
            target: { kind: 'project', id: projectKey },
            sources,
            actor,
        });
        proposals.push({ sprintName, actionId: result.actionId, outcome: result.decision.outcome });
    }

    return { pageId, proposals };
}
