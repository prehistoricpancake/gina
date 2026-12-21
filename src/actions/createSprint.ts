import api, { route } from '@forge/api';

export interface CreateSprintInput {
    name: string;
    originBoardId: number;
    goal?: string;
    startDate?: string;
    endDate?: string;
}

export interface CreateSprintInverse {
    sprintId: number;
}

export async function execute(input: CreateSprintInput): Promise<{ result: { sprintId: number; name: string }; inverse: CreateSprintInverse }> {
    const res = await api.asApp().requestJira(route`/rest/agile/1.0/sprint`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            name: input.name,
            originBoardId: input.originBoardId,
            goal: input.goal,
            startDate: input.startDate,
            endDate: input.endDate,
        }),
    });
    if (!res.ok) {
        throw new Error(`createSprint(${input.name}) failed: ${res.status}`);
    }
    const sprint = await res.json();
    return { result: { sprintId: sprint.id, name: sprint.name }, inverse: { sprintId: sprint.id } };
}

// A newly created sprint always starts in Jira's "future" (not started)
// state. Undo only succeeds while it's still there - once someone starts it,
// real planning/work may already be attached, so deleting it would destroy
// that, not just this action's own effect. Same staleness-check discipline
// as every other action here, just checking "state" instead of a timestamp.
export async function invert(inverse: CreateSprintInverse): Promise<void> {
    const getRes = await api.asApp().requestJira(route`/rest/agile/1.0/sprint/${inverse.sprintId}`);
    if (getRes.status === 404) {
        return; // already gone - nothing to undo
    }
    if (!getRes.ok) {
        throw new Error(`createSprint undo: could not re-check sprint ${inverse.sprintId}: ${getRes.status}`);
    }
    const sprint = await getRes.json();
    if (sprint.state !== 'future') {
        throw new Error(`createSprint undo: sprint ${inverse.sprintId} is no longer "future" (state: ${sprint.state}) - refusing to delete`);
    }

    const res = await api.asApp().requestJira(route`/rest/agile/1.0/sprint/${inverse.sprintId}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 404) {
        throw new Error(`createSprint undo: delete sprint ${inverse.sprintId} failed: ${res.status}`);
    }
}
