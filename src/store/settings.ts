import { kvs } from '@forge/kvs';
import { GateOutcome } from '../gate/types';
import { scanByPrefix } from './kvsScan';

const PREFIX = 'settings';

// The gate (src/gate/) owns this vocabulary; re-exported here under its
// original name so a project can override the gate's default per action type.
export type ActionLevel = GateOutcome;

export interface ProjectSettings {
    // The board Gina reads context from - when set, every JQL-based skill
    // (delivery risk, analytics, status) scopes to this board's own saved
    // filter instead of the whole project, so "what's on the board" and
    // "what Gina reports on" are the same set of issues. Unset means the
    // original, whole-project scope.
    boardId?: number;
    notesSpaceKey?: string;
    // The space's numeric id, resolved and stored alongside the key at
    // Phase 4.1 setup time, so the Phase 4.2 page-event trigger can match a
    // page's spaceId straight away instead of resolving id -> key on every
    // single page event.
    notesSpaceId?: string;
    actionLevels: Record<string, ActionLevel>;
    // Exact-match target ids (issue keys, project keys, page ids) a human
    // has marked off-limits for unattended action - checked literally
    // against a proposal's target.id, not against any inferred hierarchy
    // (e.g. an epic's key doesn't protect its children), the same "a few
    // plain rules, never a guess" discipline as every other gate signal.
    protectedScope: string[];
    // Phase 7.3: when true, an action that would otherwise auto-execute is
    // logged as if it had been proposed instead - so an admin can see what
    // Gina *would* have done at this project's current settings before
    // trusting it to actually do so.
    shadowMode?: boolean;
}

const DEFAULT_SETTINGS: ProjectSettings = {
    actionLevels: {},
    protectedScope: [],
    shadowMode: false,
};

export async function getSettings(projectKey: string): Promise<ProjectSettings> {
    const key = `${PREFIX}:${projectKey}`;
    const stored = await kvs.get<ProjectSettings>(key);
    if (stored === undefined || stored === null) {
        return { ...DEFAULT_SETTINGS, actionLevels: {}, protectedScope: [] };
    }
    return {
        ...DEFAULT_SETTINGS,
        ...stored,
    };
}

export async function setSettings(projectKey: string, settings: ProjectSettings): Promise<void> {
    const key = `${PREFIX}:${projectKey}`;
    await kvs.set(key, settings);
}

export interface ProjectSettingsEntry {
    projectKey: string;
    settings: ProjectSettings;
}

// Phase 4.2: which project (if any) has this Confluence space configured as
// its meeting-notes space - the reverse of the usual projectKey -> settings
// lookup, needed when a page event arrives with only a spaceId. Scans by key
// prefix via scanByPrefix(), which follows kvs's cursor to the end instead
// of stopping at the first page.
export async function findProjectByNotesSpaceId(spaceId: string): Promise<string | null> {
    const rows = await scanByPrefix<ProjectSettings>(`${PREFIX}:`);
    for (const row of rows) {
        if (row.value.notesSpaceId === spaceId) {
            return row.key.slice(`${PREFIX}:`.length);
        }
    }
    return null;
}

// Phase 4.2's scheduled fallback: every project that has a notes space
// configured, to poll each one's space for pages the live trigger missed.
export async function listProjectsWithNotesSpace(): Promise<ProjectSettingsEntry[]> {
    const rows = await scanByPrefix<ProjectSettings>(`${PREFIX}:`);
    const entries: ProjectSettingsEntry[] = [];
    for (const row of rows) {
        if (row.value.notesSpaceId) {
            entries.push({ projectKey: row.key.slice(`${PREFIX}:`.length), settings: row.value });
        }
    }
    return entries;
}
