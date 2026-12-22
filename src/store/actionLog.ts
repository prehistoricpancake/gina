import { kvs } from '@forge/kvs';
import { Source } from '../llm/types';
import { GateOutcome } from '../gate/types';
import { scanByPrefix } from './kvsScan';

const PREFIX = 'actionlog';

// One action (by actionId) moves through these steps over time; each step is
// appended, never rewritten, so the history survives even after undo.
export type ActionLogStatus = 'proposed' | 'executed' | 'rejected' | 'undone';

export interface ActionLogEntry {
    actionType: string;
    status: ActionLogStatus;
    target: { kind: string; id: string };
    // The action's input, stored when status is 'proposed' so a later human
    // approval (Phase 2.3's executor) can execute it without re-deriving it.
    input?: unknown;
    // The evidence behind the proposal and the gate's own outcome/reason -
    // Phase 2.4's approval queue context pack. `outcome` distinguishes
    // "propose" from "escalate" even though both map to the same
    // ActionLogStatus ('proposed', since neither has been decided yet).
    sources?: Source[];
    outcome?: GateOutcome;
    reason?: string;
    // A human-readable one-liner about what this proposal will actually do
    // once approved (e.g. where a new issue will land) - distinct from
    // `reason`, which explains the *gate's* decision, not the action itself.
    preview?: string;
    // What invert() needs to undo the write; present once status is 'executed'.
    inverse?: unknown;
    actor: string;
    at: string;
}

export async function appendActionLogEntry(actionId: string, entry: ActionLogEntry): Promise<void> {
    const key = `${PREFIX}:${actionId}`;
    const existing = (await kvs.get<ActionLogEntry[]>(key)) ?? [];
    existing.push(entry);
    await kvs.set(key, existing);
}

export async function getActionLog(actionId: string): Promise<ActionLogEntry[]> {
    const key = `${PREFIX}:${actionId}`;
    return (await kvs.get<ActionLogEntry[]>(key)) ?? [];
}

export interface PendingAction {
    actionId: string;
    entry: ActionLogEntry;
}

// Phase 2.4's approval/escalation queue: every action whose latest entry is
// still "proposed" (the gate said propose or escalate and no human has
// decided yet). Reads by key prefix, since every action's history lives
// under actionlog:<actionId> - no secondary index needed. Follows every
// page via scanByPrefix(), so a project with more pending actions than fit
// on one kvs page still shows all of them.
export async function listPendingActions(): Promise<PendingAction[]> {
    const rows = await scanByPrefix<ActionLogEntry[]>(`${PREFIX}:`);
    const pending: PendingAction[] = [];
    for (const row of rows) {
        const entries = row.value;
        const latest = entries[entries.length - 1];
        if (latest?.status === 'proposed') {
            pending.push({ actionId: row.key.slice(`${PREFIX}:`.length), entry: latest });
        }
    }
    // Newest first, same convention as listRecentActivity() below - scanByPrefix()
    // has no inherent order, so without this a brand-new proposal could land
    // anywhere in the list, buried under dozens of older ones instead of being
    // the first thing a reviewer sees.
    pending.sort((a, b) => (a.entry.at < b.entry.at ? 1 : -1));
    return pending;
}

export interface ActivityItem {
    actionId: string;
    entry: ActionLogEntry;
}

// Phase 3.4's Gina-home activity feed: every action's latest entry,
// regardless of status, newest first - scanned in full via scanByPrefix()
// before sorting and slicing, so "newest first" is actually newest, not just
// newest-within-whatever-page-happened-to-load-first.
export async function listRecentActivity(limit = 20): Promise<ActivityItem[]> {
    const rows = await scanByPrefix<ActionLogEntry[]>(`${PREFIX}:`);
    const items: ActivityItem[] = [];
    for (const row of rows) {
        const entries = row.value;
        const latest = entries[entries.length - 1];
        if (latest) {
            items.push({ actionId: row.key.slice(`${PREFIX}:`.length), entry: latest });
        }
    }
    items.sort((a, b) => (a.entry.at < b.entry.at ? 1 : -1));
    return items.slice(0, limit);
}

const CSV_COLUMNS = ['actionId', 'at', 'actionType', 'status', 'outcome', 'reason', 'targetKind', 'targetId', 'actor'] as const;

function csvField(value: unknown): string {
    const text = value === undefined || value === null ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// Phase 7.3's audit export: every column a reviewer would need to answer
// "what did Gina do, when, and why" without re-opening the app - one row per
// action's latest entry, same data listRecentActivity()/listAllActivity()
// already expose, just flattened to plain text. A pure function of the rows
// it's given, so it doesn't care whether those rows came from the full scan
// or an already-filtered subset.
export function toAuditCsv(items: ActivityItem[]): string {
    const rows = items.map((item) => CSV_COLUMNS.map((col) => {
        if (col === 'actionId') return csvField(item.actionId);
        if (col === 'targetKind') return csvField(item.entry.target?.kind);
        if (col === 'targetId') return csvField(item.entry.target?.id);
        return csvField((item.entry as unknown as Record<string, unknown>)[col]);
    }).join(','));
    return [CSV_COLUMNS.join(','), ...rows].join('\n');
}

// Analytics' own read: every action's latest entry, same full scan as
// listRecentActivity() but with no limit - analytics needs to count/average
// over a real time window (e.g. "the last 30 days"), not just the newest
// handful.
export async function listAllActivity(): Promise<ActivityItem[]> {
    const rows = await scanByPrefix<ActionLogEntry[]>(`${PREFIX}:`);
    const items: ActivityItem[] = [];
    for (const row of rows) {
        const entries = row.value;
        const latest = entries[entries.length - 1];
        if (latest) {
            items.push({ actionId: row.key.slice(`${PREFIX}:`.length), entry: latest });
        }
    }
    return items;
}
