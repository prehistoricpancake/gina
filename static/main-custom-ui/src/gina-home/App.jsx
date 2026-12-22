import React, { useState, useEffect, useRef, useMemo } from 'react';
import { invoke, router } from '@forge/bridge';
import { token } from '@atlaskit/tokens';
import Heading from '@atlaskit/heading';
import Button from '@atlaskit/button/default/button';
import Lozenge from '@atlaskit/lozenge';
import Badge from '@atlaskit/badge';
import SectionMessage from '@atlaskit/section-message';
import EmptyState from '@atlaskit/empty-state';
import Spinner from '@atlaskit/spinner';
import Textfield from '@atlaskit/textfield';
import Tabs, { TabList, Tab, TabPanel } from '@atlaskit/tabs';
import ginaMarkUrl from '../assets/gina-mark.png';
import { extractDocumentText } from './documentParse';

// @atlaskit/primitives (Box/Inline/Stack/Text) styles itself through @emotion/react's
// runtime <style> injection, which Forge's Custom UI iframe CSP silently drops - gaps,
// padding and font-weight never apply, with no console error to say why (confirmed live
// on the dev site: Button/Lozenge/Badge/SectionMessage/EmptyState/Spinner/Textfield/Tabs/
// Heading are all @compiled/react based instead, pre-extracted to a real bundled
// stylesheet, and those render correctly). So layout here is plain flex divs/spans with
// inline `style`, using token() for colors only - a literal style attribute always
// renders, confirmed live, regardless of that CSP.
const RISK_APPEARANCE = { overdue: 'danger', 'no-owner': 'warning', stalled: 'neutral', blocked: 'danger' };
const STATUS_APPEARANCE = { proposed: 'neutral', executed: 'success', rejected: 'danger', undone: 'neutral' };
const TREND_LABEL = { accelerating: 'Accelerating', slowing: 'Slowing', steady: 'Steady', unknown: 'Not enough data yet' };

function row(gap = 8, align = 'center', wrap = false) {
    return { display: 'flex', flexDirection: 'row', gap, alignItems: align, flexWrap: wrap ? 'wrap' : 'nowrap' };
}
function col(gap = 8) {
    return { display: 'flex', flexDirection: 'column', gap };
}
function subtleText(extra) {
    return { color: token('color.text.subtle', '#626F86'), ...extra };
}
function cardStyle(extra) {
    return {
        border: `1px solid ${token('color.border', '#DFE1E6')}`,
        borderRadius: token('border.radius.100', '3px'),
        padding: 12,
        ...extra,
    };
}

// A small bordered "chip" for a toolbar-style control (the upload button,
// a labeled dropdown) - reads as one coherent control strip under the chat
// input instead of plain underlined text and bare native inputs.
// The chat composer - a single pill-shaped bar (textarea, mic, Ask) with a
// soft shadow instead of a flat bordered box, closer to a modern chat
// composer than a plain form row.
function composerStyle() {
    return {
        ...row(8, 'flex-end', true),
        padding: 8,
        borderRadius: 24,
        border: `1px solid ${token('color.border', '#DFE1E6')}`,
        background: token('elevation.surface', '#fff'),
        boxShadow: `0 2px 6px ${token('color.border', '#DFE1E6')}`,
    };
}

function composerTextareaStyle() {
    return {
        flex: '1 1 300px',
        padding: '10px 14px',
        borderRadius: 18,
        border: 'none',
        background: 'transparent',
        fontFamily: 'inherit',
        fontSize: 14,
        resize: 'none',
        maxHeight: 160,
        overflowY: 'auto',
        outline: 'none',
    };
}

function micButtonStyle(listening) {
    return {
        width: 40,
        height: 40,
        borderRadius: '50%',
        border: `1px solid ${listening ? token('color.border.danger', '#EE3D3D') : token('color.border', '#DFE1E6')}`,
        background: listening ? token('color.background.danger', '#FFECEB') : token('color.background.neutral', '#F7F8F9'),
        color: listening ? token('color.icon.danger', '#E2483D') : token('color.icon', '#44546F'),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        flexShrink: 0,
        transition: 'background 0.15s ease, border-color 0.15s ease',
    };
}

// Lives inside the composer pill itself (a <label> wrapping the hidden file
// input, so clicking it opens the file picker with no ref/click() plumbing
// needed) - matches the mic button's circular sizing so the two sit evenly
// on either side of the textarea instead of the attach control living in a
// separate row underneath.
function attachButtonStyle() {
    return {
        width: 40,
        height: 40,
        borderRadius: '50%',
        border: `1px solid ${token('color.border', '#DFE1E6')}`,
        background: token('color.background.neutral', '#F7F8F9'),
        color: token('color.icon', '#44546F'),
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        flexShrink: 0,
    };
}

function chipStyle(extra) {
    return {
        ...row(6),
        padding: '6px 10px',
        borderRadius: token('border.radius.100', '3px'),
        border: `1px solid ${token('color.border', '#DFE1E6')}`,
        background: token('elevation.surface', '#fff'),
        fontSize: 13,
        color: token('color.text.subtle', '#626F86'),
        cursor: 'pointer',
        ...extra,
    };
}

// A native <select>, restyled everywhere it appears instead of looking like
// a bare OS dropdown - custom chevron, no default arrow, consistent radius.
// `standalone` (the default) draws its own border/background for a select
// sitting directly in a form row; pass `standalone: false` only when it's
// already nested inside a chipStyle() wrapper that provides those.
function selectStyle({ maxWidth = 220, standalone = true } = {}) {
    const chevron = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23626F86' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`;
    return {
        padding: standalone ? '8px 30px 8px 10px' : '2px 22px 2px 4px',
        borderRadius: token('border.radius.100', '3px'),
        border: standalone ? `1px solid ${token('color.border', '#DFE1E6')}` : 'none',
        background: `${standalone ? `${token('elevation.surface', '#fff')} ` : 'transparent '}${chevron} no-repeat right ${standalone ? '10px' : '2px'} center`,
        backgroundSize: 14,
        fontSize: 13,
        maxWidth,
        appearance: 'none',
        WebkitAppearance: 'none',
        MozAppearance: 'none',
        cursor: 'pointer',
        color: token('color.text', '#172B4D'),
    };
}

function preStyle() {
    return {
        ...cardStyle({ background: token('color.background.neutral.subtle', '#F7F8F9') }),
        fontFamily: 'monospace',
        fontSize: 12,
        margin: 0,
        overflowX: 'auto',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
    };
}

const AGENT_CAPABILITIES = [
    'Moves issue status on her own as a pull request opens or merges, across GitHub, GitLab and Bitbucket - no one has to drag a card.',
    'Answers project status and delivery-risk questions, grounded in real Jira data - right here in the Ask Gina tab, by voice or by typing.',
    'Turns Confluence meeting notes into tracked Jira tasks, and new sprints, on her own.',
    'Every write she makes still goes through your approval queue first, unless you configure otherwise.',
];

// Gina's one consistent accent, used only for her own identity mark (here,
// and beside her chat replies) - never for host-chrome elements like the tab
// indicator, which stays whatever color Jira's own theme already gives it.
function GinaMark({ size = 28 }) {
    return (
        <img
            src={ginaMarkUrl}
            alt="Gina"
            width={size}
            height={size}
            style={{ minWidth: size, display: 'block' }}
        />
    );
}

// Plain inline SVG, not an Atlaskit icon component - sidesteps any question
// of whether a given icon package relies on the same Emotion/primitives
// mechanism already confirmed broken in this iframe (see the note on
// bundleStyle/row/col above). A size prop keeps it usable inside Button's
// iconBefore at whatever size a given button needs.
function MicIcon({ size = 16 }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor" />
            <path d="M5 11a7 7 0 0 0 14 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
            <path d="M12 18v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
    );
}

function StopIcon({ size = 16 }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor" />
        </svg>
    );
}

function UploadIcon({ size = 16 }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path d="M12 15V4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            <path d="M8 8l4-4 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
        </svg>
    );
}

function AppHeading({ onOpenHelp }) {
    return (
        <div style={col(8)}>
            <div style={row(10)}>
                <GinaMark size={32} />
                <Heading size="large">Gina</Heading>
            </div>
            <p style={subtleText({ margin: 0 })}>
                Gina keeps your team on track, always - she watches your Jira, Confluence and
                connected repositories and acts on what she finds, grounded in real data and backed
                by evidence.
            </p>
            <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {AGENT_CAPABILITIES.map((line, i) => (
                    <li key={i} style={subtleText({ fontSize: 13 })}>{line}</li>
                ))}
            </ul>
            <button onClick={onOpenHelp} style={linkButtonStyle()}>
                User guide - every tab explained, plus troubleshooting
            </button>
        </div>
    );
}

// The one project selector that drives Overview, Analytics and Ask Gina's
// sample questions together - change it anywhere (here, or inside either
// tab) and all three stay in sync, instead of three independent "type a
// project key" fields that can silently disagree with each other.
function ProjectSelect({ projectKey, setProjectKey, availableProjects, projectsError }) {
    if (projectsError || availableProjects === null) {
        return (
            <Textfield value={projectKey} onChange={(e) => setProjectKey(e.target.value)} placeholder="Project key, e.g. MOBL" width={160} />
        );
    }
    if (availableProjects.length === 0) {
        return <span style={subtleText({ fontSize: 13 })}>No projects found in this account.</span>;
    }
    return (
        <select
            value={projectKey}
            onChange={(e) => setProjectKey(e.target.value)}
            style={selectStyle({ maxWidth: 280 })}
        >
            {availableProjects.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.key})</option>)}
        </select>
    );
}

const AUTONOMOUS_ACTOR_PREFIXES = ['vcs-webhook-', 'meeting-notes'];
const AUTONOMY_WINDOW_DAYS = 7;

// Both of Gina's autonomous channels (a merged PR's webhook reaction, a new
// meeting-notes page) act silently in the background - nothing before this
// told anyone it had happened unless they went looking in the Activity tab.
// This is the cheap fix: summarize it from data already being fetched for
// the Activity tab, right under the header, so it's the first thing anyone
// sees rather than something they'd only find by digging.
// Every executed action, not just the autonomous ones - "anything Gina
// does should be in the notifications" includes what a human just approved
// in the queue, same as a VCS webhook's own reaction. Visible on every tab
// (it's rendered once, right under the header), and refreshes immediately
// after an approval via decide()'s own loadActivity() call - not on the
// next scheduled poll.
function NotificationsBanner({ activity }) {
    if (!activity) {
        return null;
    }
    const cutoff = Date.now() - AUTONOMY_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const recentExecuted = activity.filter((item) => (
        item.entry.status === 'executed' && new Date(item.entry.at).getTime() >= cutoff
    ));
    if (recentExecuted.length === 0) {
        return null;
    }
    const shown = recentExecuted.slice(0, 5);
    return (
        <SectionMessage appearance="success" title={`${plural(recentExecuted.length, 'action')} in the last ${AUTONOMY_WINDOW_DAYS} days`}>
            <div style={col(6)}>
                {shown.map((item) => {
                    const link = activityLinkFor(item.entry);
                    const isAutomatic = AUTONOMOUS_ACTOR_PREFIXES.some((p) => item.entry.actor.startsWith(p));
                    return (
                        <div key={item.actionId} style={row(8)}>
                            <Lozenge appearance={isAutomatic ? 'success' : 'default'}>{isAutomatic ? 'automatic' : 'approved'}</Lozenge>
                            <span style={{ fontSize: 13 }}>
                                <strong>{item.entry.actionType}</strong> on{' '}
                                {link
                                    ? <button onClick={() => router.open(link.path)} style={linkButtonStyle()}>{link.label}</button>
                                    : `${item.entry.target.kind} ${item.entry.target.id}`}
                            </span>
                        </div>
                    );
                })}
                {recentExecuted.length > shown.length && (
                    <span style={subtleText({ fontSize: 12 })}>
                        +{recentExecuted.length - shown.length} more - see the Activity list in the Overview tab.
                    </span>
                )}
            </div>
        </SectionMessage>
    );
}

// A guided tour switches the real tab selection as it goes, rather than
// describing the tabs from a separate static card grid - each step shows the
// actual tab it's talking about. Deliberately hand-built with plain fixed-
// position divs instead of @atlaskit/spotlight or the deprecated
// @atlaskit/onboarding: both depend on @atlaskit/primitives internally for
// their own dialog layout, which is the same Emotion-based package already
// confirmed broken inside this iframe (see the primitives note at the top of
// this file) - too risky for a positioning-critical floating component.
// Get started comes first - a brand-new install has nothing tracked yet, so
// the tour's own first stop should be the one tab that actually sets that
// up, not the chat tab it'll have nothing useful to say in until a project
// is tracked.
const TOUR_STEPS = [
    {
        tab: 1,
        title: 'Get started',
        body: 'Start here: track a project, point Gina at your meeting notes space, and try a real sample issue that cleans itself up.',
    },
    {
        tab: 0,
        title: 'Ask Gina',
        body: 'This is Gina\'s front door. Ask about a project\'s status, its delivery risks, or whether an issue\'s pull request has merged - by typing or by voice.',
    },
    {
        tab: 2,
        title: 'Overview',
        body: 'A sourced snapshot of any tracked project - status counts, delivery risks and recent activity, every figure traceable to when it was fetched.',
    },
    {
        tab: 3,
        title: 'Analytics',
        body: 'How soon this project actually gets updated - issue throughput, how stale open work is, and how often meeting notes and merged PRs drive a real change.',
    },
    {
        tab: 4,
        title: 'VCS connections',
        body: 'Paste this URL into GitHub, GitLab or Bitbucket\'s webhook settings and Gina reacts to merges on its own, with nothing to ask.',
    },
    {
        tab: 5,
        title: 'Approval queue',
        body: 'Every write Gina proposes waits here first. Nothing reaches Jira or Confluence until you say yes.',
    },
];

function Tour({ step, onNext, onPrev, onSkip, onDone }) {
    const current = TOUR_STEPS[step];
    const isLast = step === TOUR_STEPS.length - 1;
    return (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000 }}>
            <div
                style={{ position: 'fixed', inset: 0, background: 'rgba(9, 30, 66, 0.32)' }}
                onClick={onSkip}
            />
            <div style={{
                position: 'fixed',
                top: 180,
                left: '50%',
                transform: 'translateX(-50%)',
                width: 'min(420px, 90vw)',
                background: token('elevation.surface.overlay', '#fff'),
                borderLeft: `4px solid ${token('color.background.accent.teal.bolder', '#1D7F8C')}`,
                borderRadius: token('border.radius.100', '3px'),
                boxShadow: '0 8px 24px rgba(9, 30, 66, 0.25)',
                padding: 20,
            }}
            >
                <div style={col(10)}>
                    <span style={subtleText({ fontSize: 12 })}>Step {step + 1} of {TOUR_STEPS.length}</span>
                    <Heading size="small">{current.title}</Heading>
                    <span style={{ fontSize: 14 }}>{current.body}</span>
                    <div style={row(8)}>
                        <div style={{ flex: 1 }} />
                        <Button appearance="subtle" onClick={onSkip}>Skip</Button>
                        {step > 0 && <Button onClick={onPrev}>Back</Button>}
                        <Button appearance="primary" onClick={isLast ? onDone : onNext}>{isLast ? 'Done' : 'Next'}</Button>
                    </div>
                </div>
            </div>
        </div>
    );
}

function ChecklistItem({ done, title, children }) {
    return (
        <div style={cardStyle()}>
            <div style={col(8)}>
                <div style={row(8)}>
                    <Lozenge appearance={done ? 'success' : 'neutral'}>{done ? 'Done' : 'Not yet'}</Lozenge>
                    <span style={{ fontWeight: 600 }}>{title}</span>
                </div>
                {children}
            </div>
        </div>
    );
}

// A visible "X of N" bar at the top of the checklist - not required to
// finish onboarding, but seeing exactly how much is left (and that it's
// only 2-3 real steps) is what makes "very easy" actually feel that way,
// rather than an open-ended list with no sense of an end.
function ChecklistProgress({ done, total }) {
    const pct = total === 0 ? 0 : Math.round((done / total) * 100);
    return (
        <div style={col(6)}>
            <div style={row(8)}>
                <span style={{ fontWeight: 600 }}>{done} of {total} steps done</span>
                {done === total && <Lozenge appearance="success">All set</Lozenge>}
            </div>
            <div style={{ height: 6, borderRadius: 3, background: token('color.background.neutral', '#F7F8F9'), overflow: 'hidden' }}>
                <div style={{
                    height: '100%',
                    width: `${pct}%`,
                    background: token('color.background.accent.teal.bolder', '#1D7F8C'),
                    transition: 'width 0.3s ease',
                }}
                />
            </div>
        </div>
    );
}

// A plain magnitude comparison across people - one series, so no legend or
// per-bar hue is needed (the name labels already carry identity); the bar
// length is the only encoding, and the count is a direct label at the tip
// rather than a hover-only tooltip, since there are only ever a handful of
// rows. Deliberately a throughput view, not a ranked "leaderboard" - rows
// stay in the order the caller passes (already sorted, highest first, but
// the visual itself doesn't editorialize further with rank numbers or color).
function ContributionBars({ items }) {
    const max = Math.max(...items.map((i) => i.closedLast30Days), 1);
    return (
        <div style={col(6)}>
            {items.map((item) => {
                const pct = Math.round((item.closedLast30Days / max) * 100);
                return (
                    <div key={item.assigneeName} style={row(8)}>
                        <span style={{ width: 120, flexShrink: 0, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.assigneeName}
                        </span>
                        <div style={{ flex: 1, height: 16, background: token('color.background.neutral', '#F7F8F9'), overflow: 'hidden' }}>
                            <div style={{
                                height: '100%',
                                width: `${pct}%`,
                                background: token('color.background.accent.teal.bolder', '#1D7F8C'),
                                borderTopRightRadius: 4,
                                borderBottomRightRadius: 4,
                            }}
                            />
                        </div>
                        <span style={{ width: 28, flexShrink: 0, fontSize: 13, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                            {item.closedLast30Days}
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

// A dropdown of the user's own Jira projects (fetched live), so "track a
// project" is a pick, not a recall-the-key-from-memory exercise. Falls back
// to the old free-text field - shown by default if the list failed to load
// or came back empty, and otherwise tucked behind a link for the rare case
// the user's project genuinely isn't in it.
function ProjectPicker({ availableProjects, projectsError, trackedProjects, onPick, newProjectKey, setNewProjectKey, onManualAdd }) {
    const [manual, setManual] = useState(false);
    const pickable = (availableProjects ?? []).filter((p) => !trackedProjects.includes(p.key));

    if (availableProjects === null && !projectsError) {
        return <Spinner size="small" />;
    }

    const showManualOnly = Boolean(projectsError) || (availableProjects !== null && pickable.length === 0 && trackedProjects.length === 0);

    if (!showManualOnly && !manual) {
        return (
            <div style={col(6)}>
                <select
                    value=""
                    onChange={(e) => e.target.value && onPick(e.target.value)}
                    style={selectStyle({ maxWidth: 320 })}
                >
                    <option value="">Choose a project to track...</option>
                    {pickable.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.key})</option>)}
                </select>
                {pickable.length === 0 && (
                    <span style={subtleText({ fontSize: 12 })}>Every project you have access to is already tracked.</span>
                )}
                <Button appearance="subtle" spacing="compact" onClick={() => setManual(true)}>
                    Can&apos;t find it? Enter the project key manually
                </Button>
            </div>
        );
    }

    return (
        <div style={col(6)}>
            <div style={row(8)}>
                <Textfield
                    value={newProjectKey}
                    onChange={(e) => setNewProjectKey(e.target.value)}
                    placeholder="Project key, e.g. MOBL"
                    width={160}
                />
                <Button onClick={onManualAdd}>Track</Button>
            </div>
            {projectsError && <span style={subtleText({ fontSize: 12 })}>Couldn&apos;t load your projects list ({projectsError}) - enter the key directly.</span>}
            {!showManualOnly && <Button appearance="subtle" spacing="compact" onClick={() => setManual(false)}>Back to picking from a list</Button>}
        </div>
    );
}

function SpacePicker({ availableSpaces, spacesError, onPick, notesSpaceKeyInput, setNotesSpaceKeyInput, onManualSave }) {
    const [manual, setManual] = useState(false);

    if (availableSpaces === null && !spacesError) {
        return <Spinner size="small" />;
    }

    const showManualOnly = Boolean(spacesError) || (availableSpaces !== null && availableSpaces.length === 0);

    if (!showManualOnly && !manual) {
        return (
            <div style={col(6)}>
                <select
                    value=""
                    onChange={(e) => e.target.value && onPick(e.target.value)}
                    style={selectStyle({ maxWidth: 320 })}
                >
                    <option value="">Choose a space for meeting notes...</option>
                    {availableSpaces.map((s) => <option key={s.key} value={s.key}>{s.name} ({s.key})</option>)}
                </select>
                <Button appearance="subtle" spacing="compact" onClick={() => setManual(true)}>
                    Can&apos;t find it? Enter the space key manually
                </Button>
            </div>
        );
    }

    return (
        <div style={col(6)}>
            <div style={row(8)}>
                <Textfield
                    value={notesSpaceKeyInput}
                    onChange={(e) => setNotesSpaceKeyInput(e.target.value)}
                    placeholder="Confluence space key, e.g. TEAM"
                    width={200}
                />
                <Button onClick={onManualSave}>Set notes space</Button>
            </div>
            {spacesError && <span style={subtleText({ fontSize: 12 })}>Couldn&apos;t load your spaces list ({spacesError}) - enter the key directly.</span>}
            {!showManualOnly && <Button appearance="subtle" spacing="compact" onClick={() => setManual(false)}>Back to picking from a list</Button>}
        </div>
    );
}

// Which board, among the ones the viewer actually has access to, Gina
// places new issues on and reads sprint state from - a real list (same
// pattern as ProjectPicker/SpacePicker), not a board id typed from memory.
function BoardPicker({ availableBoards, boardsError, trackedBoardId, onPick }) {
    if (availableBoards === null && !boardsError) {
        return <Spinner size="small" />;
    }
    if (boardsError) {
        return <span style={subtleText({ fontSize: 12 })}>Couldn&apos;t load this project&apos;s boards ({boardsError}).</span>;
    }
    if (availableBoards.length === 0) {
        return <span style={subtleText({ fontSize: 13 })}>No boards found for this project - Gina will use the backlog.</span>;
    }
    return (
        <select
            value={trackedBoardId ?? ''}
            onChange={(e) => onPick(e.target.value ? Number(e.target.value) : null)}
            style={selectStyle({ maxWidth: 320 })}
        >
            <option value="">Use the first board found (default)</option>
            {availableBoards.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.type})</option>)}
        </select>
    );
}

function GetStartedTab({ onStartTour, onViewVcsConnections }) {
    const [firstRun, setFirstRun] = useState(null);
    const [availableProjects, setAvailableProjects] = useState(null);
    const [projectsError, setProjectsError] = useState('');
    const [newProjectKey, setNewProjectKey] = useState('');
    const [selectedProject, setSelectedProject] = useState('');
    const [availableSpaces, setAvailableSpaces] = useState(null);
    const [spacesError, setSpacesError] = useState('');
    const [notesSpaceKeyInput, setNotesSpaceKeyInput] = useState('');
    const [notesSpaceResult, setNotesSpaceResult] = useState(null);
    const [notesSpaceMessage, setNotesSpaceMessage] = useState('');
    const [tryGinaBusy, setTryGinaBusy] = useState(false);
    const [tryGinaMessage, setTryGinaMessage] = useState('');
    const [availableBoards, setAvailableBoards] = useState(null);
    const [boardsError, setBoardsError] = useState('');
    const [trackedBoardId, setTrackedBoardId] = useState(null);

    const refresh = () => invoke('getFirstRunState').then((state) => {
        setFirstRun(state);
        setSelectedProject((prev) => prev || state.trackedProjects[0] || '');
    });

    useEffect(() => { refresh(); }, []);

    useEffect(() => {
        invoke('listJiraProjects')
            .then((r) => setAvailableProjects(r.projects))
            .catch((e) => setProjectsError(e?.message ?? String(e)));
        invoke('listConfluenceSpaces')
            .then((r) => setAvailableSpaces(r.spaces))
            .catch((e) => setSpacesError(e?.message ?? String(e)));
    }, []);

    useEffect(() => {
        if (!selectedProject) {
            setNotesSpaceResult(null);
            setAvailableBoards(null);
            setTrackedBoardId(null);
            return;
        }
        invoke('getNotesSpace', { projectKey: selectedProject }).then(setNotesSpaceResult);
        invoke('listBoardsForProject', { projectKey: selectedProject })
            .then((r) => setAvailableBoards(r.boards))
            .catch((e) => setBoardsError(e?.message ?? String(e)));
        invoke('getProjectSettings', { projectKey: selectedProject }).then((r) => setTrackedBoardId(r.boardId ?? null));
    }, [selectedProject]);

    function pickBoard(boardId) {
        if (!selectedProject) {
            return;
        }
        invoke('updateProjectSettings', { projectKey: selectedProject, boardId }).then((r) => setTrackedBoardId(r.boardId ?? null));
    }

    function addProject(key) {
        const trimmed = (key ?? newProjectKey).trim().toUpperCase();
        if (!trimmed) {
            return;
        }
        invoke('addTrackedProject', { projectKey: trimmed }).then((r) => {
            setFirstRun((prev) => ({ ...prev, trackedProjects: r.trackedProjects }));
            setSelectedProject((prev) => prev || trimmed);
            setNewProjectKey('');
        });
    }

    function removeProject(key) {
        invoke('removeTrackedProject', { projectKey: key }).then((r) => {
            setFirstRun((prev) => ({ ...prev, trackedProjects: r.trackedProjects }));
            setSelectedProject((prev) => (prev === key ? (r.trackedProjects[0] || '') : prev));
        });
    }

    function saveNotesSpace(key) {
        const trimmed = (key ?? notesSpaceKeyInput).trim();
        if (!selectedProject || !trimmed) {
            return;
        }
        invoke('setNotesSpace', { projectKey: selectedProject, spaceKey: trimmed }).then((r) => {
            if (!r.ok) {
                setNotesSpaceMessage(r.error);
                return;
            }
            setNotesSpaceMessage(`Set to "${r.spaceName}" (${r.spaceKey}).`);
            setNotesSpaceResult({ notesSpaceKey: r.spaceKey, notesSpaceId: r.spaceId });
            setNotesSpaceKeyInput('');
        });
    }

    function tryGina() {
        if (!selectedProject) {
            return;
        }
        setTryGinaBusy(true);
        invoke('tryGinaCreateSample', { projectKey: selectedProject }).then((state) => {
            setFirstRun((prev) => ({ ...prev, sampleIssue: state }));
            setTryGinaMessage(`Created ${state.issueKey}.`);
            setTryGinaBusy(false);
        }).catch((e) => { setTryGinaMessage(e.message ?? String(e)); setTryGinaBusy(false); });
    }

    function cleanupSample() {
        setTryGinaBusy(true);
        invoke('tryGinaCleanupSample').then(() => {
            setFirstRun((prev) => ({ ...prev, sampleIssue: null }));
            setTryGinaMessage('Cleaned up.');
            setTryGinaBusy(false);
        });
    }

    if (!firstRun) {
        return <Spinner size="small" />;
    }

    const hasTrackedProject = firstRun.trackedProjects.length > 0;
    const hasNotesSpace = Boolean(notesSpaceResult?.notesSpaceId);
    const hasTriedGina = Boolean(firstRun.sampleIssue) || tryGinaMessage.startsWith('Cleaned');
    const hasVcsConnection = Boolean(firstRun.lastWebhookReceivedAt);
    const stepsDone = [hasTrackedProject, hasNotesSpace, hasVcsConnection, hasTriedGina].filter(Boolean).length;
    const allStepsDone = stepsDone === 4;

    return (
        <div style={col(24)}>
            {!firstRun.tutorialSeen ? (
                <div className="gina-tour-glow" style={tourBannerStyle()}>
                    <style>{`
                        @keyframes gina-tour-glow-pulse {
                            0%, 100% { box-shadow: 0 4px 12px ${token('color.border.accent.teal', '#8DD3DA')}; }
                            50% { box-shadow: 0 4px 22px ${token('color.border.accent.teal.bolder', '#1D7F8C')}; }
                        }
                        .gina-tour-glow { animation: gina-tour-glow-pulse 2.2s ease-in-out infinite; }
                    `}
                    </style>
                    <div style={row(14)}>
                        <SparkleIcon size={26} />
                        <div style={col(2)}>
                            <span style={{ fontWeight: 700, fontSize: 15 }}>New here? Start with the two-minute tour.</span>
                            <span style={subtleText({ fontSize: 13 })}>
                                See exactly where everything lives before tracking your first project.
                            </span>
                        </div>
                    </div>
                    <Button appearance="primary" onClick={onStartTour}>Start the tour</Button>
                </div>
            ) : (
                <div style={row(8)}>
                    <Button appearance="subtle" onClick={onStartTour}>Replay the tour</Button>
                </div>
            )}

            <div style={col(12)}>
                <Heading size="small">First-run checklist</Heading>
                <ChecklistProgress done={stepsDone} total={4} />

                {allStepsDone && (
                    <SectionMessage appearance="success" title="You're all set">
                        <p style={{ fontSize: 13, margin: 0 }}>
                            Gina is tracking a project, watching your meeting notes, connected to a code platform,
                            and you&apos;ve seen her create a real issue. Every compulsory step is done - from
                            here, try asking a question in Ask Gina.
                        </p>
                    </SectionMessage>
                )}

                <ChecklistItem done={hasTrackedProject} title="Track a project">
                    <ProjectPicker
                        availableProjects={availableProjects}
                        projectsError={projectsError}
                        trackedProjects={firstRun.trackedProjects}
                        onPick={addProject}
                        newProjectKey={newProjectKey}
                        setNewProjectKey={setNewProjectKey}
                        onManualAdd={() => addProject()}
                    />
                    {hasTrackedProject && (
                        <div style={row(8, 'center', true)}>
                            {firstRun.trackedProjects.map((p) => (
                                <div key={p} style={row(4)}>
                                    <Badge appearance="neutral">{p}</Badge>
                                    <Button appearance="subtle" spacing="compact" onClick={() => removeProject(p)}>Remove</Button>
                                </div>
                            ))}
                        </div>
                    )}
                </ChecklistItem>

                <ChecklistItem done={hasNotesSpace} title="Choose your meeting notes space">
                    {!hasTrackedProject ? (
                        <span style={subtleText({ fontSize: 13 })}>Track a project above first.</span>
                    ) : (
                        <div style={col(8)}>
                            <div style={row(8)}>
                                <span style={subtleText({ fontSize: 13 })}>Project:</span>
                                <select
                                    value={selectedProject}
                                    onChange={(e) => setSelectedProject(e.target.value)}
                                    style={selectStyle({ maxWidth: 200 })}
                                >
                                    {firstRun.trackedProjects.map((p) => <option key={p} value={p}>{p}</option>)}
                                </select>
                            </div>
                            {hasNotesSpace && (
                                <span style={subtleText({ fontSize: 13 })}>
                                    Current space: {notesSpaceResult.notesSpaceKey}
                                </span>
                            )}
                            <SpacePicker
                                availableSpaces={availableSpaces}
                                spacesError={spacesError}
                                onPick={saveNotesSpace}
                                notesSpaceKeyInput={notesSpaceKeyInput}
                                setNotesSpaceKeyInput={setNotesSpaceKeyInput}
                                onManualSave={() => saveNotesSpace()}
                            />
                            {notesSpaceMessage && <span style={subtleText({ fontSize: 13 })}>{notesSpaceMessage}</span>}
                        </div>
                    )}
                </ChecklistItem>

                <ChecklistItem done={hasVcsConnection} title="Connect a code platform">
                    {hasVcsConnection ? (
                        <span style={subtleText({ fontSize: 13 })}>
                            Connected - Gina last heard from a repository&apos;s webhook on {firstRun.lastWebhookReceivedAt}.
                        </span>
                    ) : (
                        <div style={col(8)}>
                            <span style={subtleText({ fontSize: 13 })}>
                                Needed for pull requests to move issue status on their own (GitHub, GitLab, or
                                Bitbucket Cloud - one connection works for all three). Not required for status,
                                risk, or meeting-notes features.
                            </span>
                            <div style={row(8)}>
                                <Button onClick={onViewVcsConnections}>Go to VCS connections</Button>
                            </div>
                        </div>
                    )}
                </ChecklistItem>

                {hasTrackedProject && (
                    <div style={cardStyle()}>
                        <div style={col(8)}>
                            <span style={{ fontWeight: 600 }}>Which board should Gina use? (optional)</span>
                            <span style={subtleText({ fontSize: 13 })}>
                                New issues Gina creates are added to this board&apos;s active sprint, so they
                                actually show up on the board instead of sitting unseen in the backlog. A
                                project with just one board needs no change here.
                            </span>
                            <div style={row(8)}>
                                <span style={subtleText({ fontSize: 13 })}>Project:</span>
                                <select
                                    value={selectedProject}
                                    onChange={(e) => setSelectedProject(e.target.value)}
                                    style={selectStyle({ maxWidth: 200 })}
                                >
                                    {firstRun.trackedProjects.map((p) => <option key={p} value={p}>{p}</option>)}
                                </select>
                            </div>
                            <BoardPicker
                                availableBoards={availableBoards}
                                boardsError={boardsError}
                                trackedBoardId={trackedBoardId}
                                onPick={pickBoard}
                            />
                        </div>
                    </div>
                )}

                <ChecklistItem done title="Confirm permissions">
                    <span style={subtleText({ fontSize: 13 })}>
                        Already granted when Gina was installed - Jira and Confluence read/write access, and
                        a webhook endpoint for VCS connections. There is nothing further to approve here;
                        every individual write Gina proposes still goes through the Approval queue tab.
                    </span>
                </ChecklistItem>

                <ChecklistItem done={hasTriedGina} title="Try Gina">
                    {!hasTrackedProject ? (
                        <span style={subtleText({ fontSize: 13 })}>Track a project above first.</span>
                    ) : firstRun.sampleIssue ? (
                        <div style={col(8)}>
                            <span style={subtleText({ fontSize: 13 })}>
                                Live sample issue: <strong>{firstRun.sampleIssue.issueKey}</strong>
                            </span>
                            <div style={row(8)}>
                                <Button appearance="danger" onClick={cleanupSample} isLoading={tryGinaBusy}>Clean up</Button>
                            </div>
                        </div>
                    ) : (
                        <div style={col(8)}>
                            <span style={subtleText({ fontSize: 13 })}>
                                Creates a real, disposable sample issue in {selectedProject || 'the selected project'},
                                then deletes it again when you clean up.
                            </span>
                            <div style={row(8)}>
                                <Button onClick={tryGina} isLoading={tryGinaBusy}>Create sample issue</Button>
                            </div>
                        </div>
                    )}
                    {tryGinaMessage && <span style={subtleText({ fontSize: 13 })}>{tryGinaMessage}</span>}
                </ChecklistItem>
            </div>
        </div>
    );
}

// Reflects whichever project the shared selector currently has loaded,
// rather than a hardcoded "MOBL" - still just examples, not a restriction:
// the chat itself can be asked about any tracked project by name.
function buildSampleChatPrompts(projectKey) {
    const key = projectKey || 'MOBL';
    return [
        `How's the ${key} project going?`,
        `What's at risk in ${key}?`,
        "What's waiting for my approval?",
    ];
}

// A real chat-bubble shape, not a generic bordered card: rounded throughout
// except the corner nearest the sender's own side, which stays square so
// the bubble visually "points" at who sent it - the usual chat-UI
// convention. A soft shadow instead of a border reads as a floating
// bubble rather than a boxed panel.
function bubbleStyle(isUser) {
    return {
        background: isUser ? token('color.background.selected', '#E9F2FF') : token('elevation.surface', '#fff'),
        color: token('color.text', '#172B4D'),
        maxWidth: '80%',
        padding: '10px 14px',
        borderRadius: isUser ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
        boxShadow: `0 1px 2px ${token('color.border', '#DFE1E6')}`,
        border: `1px solid ${isUser ? token('color.border.selected', '#C8E6FA') : token('color.border', '#DFE1E6')}`,
        alignSelf: isUser ? 'flex-end' : 'flex-start',
    };
}

function suggestionPillStyle() {
    return {
        ...row(8),
        padding: '10px 14px',
        borderRadius: 999,
        border: `1px solid ${token('color.border', '#DFE1E6')}`,
        background: token('elevation.surface', '#fff'),
        fontSize: 13,
        textAlign: 'left',
        cursor: 'pointer',
        color: token('color.text', '#172B4D'),
    };
}

function SparkleIcon({ size = 14 }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path
                d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"
                fill={token('color.icon.accent.teal', '#1D7F8C')}
            />
        </svg>
    );
}

// A small, deliberately limited markdown subset (bold/italic/inline code/
// links, bullet and numbered lists, fenced code blocks) - not a full
// CommonMark parser, and no syntax highlighting (that needs a real
// highlighter library, out of scope here). Good enough for the kind of
// replies Gina actually gives: short prose, the occasional list, rarely a
// code block.
const INLINE_PATTERN = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;

function renderInline(text, keyPrefix) {
    return text.split(INLINE_PATTERN).filter((part) => part).map((part, i) => {
        const key = `${keyPrefix}-${i}`;
        if (/^\*\*[^*]+\*\*$/.test(part)) {
            return <strong key={key}>{part.slice(2, -2)}</strong>;
        }
        if (/^\*[^*]+\*$/.test(part)) {
            return <em key={key}>{part.slice(1, -1)}</em>;
        }
        if (/^`[^`]+`$/.test(part)) {
            return <code key={key} style={inlineCodeStyle()}>{part.slice(1, -1)}</code>;
        }
        const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if (linkMatch) {
            return <a key={key} href={linkMatch[2]} target="_blank" rel="noreferrer">{linkMatch[1]}</a>;
        }
        return <span key={key}>{part}</span>;
    });
}

function inlineCodeStyle() {
    return {
        background: token('color.background.neutral', '#F7F8F9'),
        borderRadius: 3,
        padding: '1px 4px',
        fontFamily: 'monospace',
        fontSize: '0.9em',
    };
}

function linkButtonStyle() {
    return {
        background: 'none',
        border: 'none',
        padding: 0,
        color: token('color.text.subtle', '#626F86'),
        fontSize: 12,
        cursor: 'pointer',
        textDecoration: 'underline',
    };
}

// A small call-to-action, not just an underlined link - this is pointing at
// something that genuinely needs a decision (an item now sitting in the
// Approval queue), so it reads as a nudge toward action, not a footnote.
function approvalLinkStyle() {
    return {
        ...row(6),
        padding: '6px 10px',
        borderRadius: 999,
        border: `1px solid ${token('color.border.accent.teal', '#8DD3DA')}`,
        background: token('color.background.accent.teal.subtlest', '#E7F9FA'),
        color: token('color.text.accent.teal', '#164555'),
        fontSize: 12,
        fontWeight: 600,
        cursor: 'pointer',
    };
}

// Builds a real, navigable link to whatever a logged action actually
// affected - shared by the approval queue's just-approved message and the
// persistent Activity trail, so every entry (human-approved or fully
// automatic - a VCS webhook, meeting notes) points at real evidence, not
// just a label. createIssue's target is the project it was created in, not
// the issue itself, so its real key only exists once stored as inverse
// (confirmed-executed) or handed back as the immediate approve result.
// createSprint has no single-object browse URL in Jira, so this links to
// the board the new sprint now lives on instead of inventing one.
function activityLinkFor(entry) {
    const { actionType, target, input, inverse } = entry ?? {};
    if (actionType === 'createIssue') {
        const issueKey = inverse?.issueKey;
        return issueKey ? { label: issueKey, path: `/browse/${issueKey}` } : null;
    }
    if (actionType === 'createSprint') {
        const boardId = input?.originBoardId;
        return boardId && target?.kind === 'project'
            ? { label: 'view board', path: `/jira/software/projects/${target.id}/boards/${boardId}` }
            : null;
    }
    if (target?.kind === 'issue') {
        return { label: target.id, path: `/browse/${target.id}` };
    }
    if (target?.kind === 'page') {
        return { label: `page ${target.id}`, path: `/wiki/pages/viewpage.action?pageId=${target.id}` };
    }
    return null;
}

// Deliberately loud - a bordered, tinted, shadowed banner with a bold
// primary button, not a quiet line of subtle-appearance text easy to never
// notice on a page that also has a checklist competing for attention.
function tourBannerStyle() {
    return {
        ...row(16, 'center', true),
        justifyContent: 'space-between',
        padding: 16,
        borderRadius: token('border.radius.100', '3px'),
        border: `2px solid ${token('color.border.accent.teal.bolder', '#1D7F8C')}`,
        background: token('color.background.accent.teal.subtlest', '#E7F9FA'),
        boxShadow: `0 4px 12px ${token('color.border.accent.teal', '#8DD3DA')}`,
    };
}

// Groups a run of non-code-fence text into paragraphs and bullet/numbered
// lists - the block-level half of the renderer, handed inline runs to
// renderInline() for bold/italic/code/link formatting within each line.
function ProseBlock({ text, blockKey }) {
    const lines = text.split('\n');
    const blocks = [];
    let currentList = null;
    let currentPara = [];

    function flushPara() {
        if (currentPara.length > 0) {
            blocks.push({ type: 'p', text: currentPara.join(' ') });
            currentPara = [];
        }
    }
    function flushList() {
        if (currentList) {
            blocks.push(currentList);
            currentList = null;
        }
    }

    for (const rawLine of lines) {
        const line = rawLine.trim();
        const bulletMatch = line.match(/^[-*]\s+(.*)$/);
        const numberedMatch = line.match(/^\d+\.\s+(.*)$/);
        if (bulletMatch) {
            flushPara();
            if (!currentList || currentList.type !== 'ul') { flushList(); currentList = { type: 'ul', items: [] }; }
            currentList.items.push(bulletMatch[1]);
        } else if (numberedMatch) {
            flushPara();
            if (!currentList || currentList.type !== 'ol') { flushList(); currentList = { type: 'ol', items: [] }; }
            currentList.items.push(numberedMatch[1]);
        } else if (line === '') {
            flushPara();
            flushList();
        } else {
            flushList();
            currentPara.push(line);
        }
    }
    flushPara();
    flushList();

    return (
        <div style={col(6)}>
            {blocks.map((b, i) => {
                const key = `${blockKey}-${i}`;
                if (b.type === 'ul') {
                    return <ul key={key} style={{ margin: 0, paddingLeft: 20 }}>{b.items.map((it, j) => <li key={j}>{renderInline(it, `${key}-${j}`)}</li>)}</ul>;
                }
                if (b.type === 'ol') {
                    return <ol key={key} style={{ margin: 0, paddingLeft: 20 }}>{b.items.map((it, j) => <li key={j}>{renderInline(it, `${key}-${j}`)}</li>)}</ol>;
                }
                return <p key={key} style={{ margin: 0 }}>{renderInline(b.text, key)}</p>;
            })}
        </div>
    );
}

function CodeBlock({ lang, code }) {
    const [copied, setCopied] = useState(false);
    function copy() {
        navigator.clipboard?.writeText(code).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        });
    }
    return (
        <div style={{ borderRadius: 4, overflow: 'hidden', border: `1px solid ${token('color.border', '#DFE1E6')}` }}>
            <div style={{ ...row(8), justifyContent: 'space-between', padding: '4px 10px', background: token('color.background.neutral', '#F7F8F9') }}>
                <span style={subtleText({ fontSize: 12 })}>{lang || 'text'}</span>
                <button onClick={copy} style={linkButtonStyle()}>{copied ? 'Copied' : 'Copy'}</button>
            </div>
            <pre style={{ margin: 0, padding: 10, overflowX: 'auto', fontSize: 12.5, fontFamily: 'monospace', background: token('elevation.surface', '#fff') }}>
                <code>{code}</code>
            </pre>
        </div>
    );
}

function renderMarkdown(text, blockKey) {
    const parts = [];
    const codeFenceRegex = /```(\w*)\n?([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;
    let i = 0;
    while ((match = codeFenceRegex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            parts.push({ type: 'prose', text: text.slice(lastIndex, match.index), key: i++ });
        }
        parts.push({ type: 'code', lang: match[1], code: match[2].replace(/\n$/, ''), key: i++ });
        lastIndex = codeFenceRegex.lastIndex;
    }
    if (lastIndex < text.length) {
        parts.push({ type: 'prose', text: text.slice(lastIndex), key: i++ });
    }
    return (
        <div style={col(8)}>
            {parts.map((part) => (part.type === 'code'
                ? <CodeBlock key={`${blockKey}-${part.key}`} lang={part.lang} code={part.code} />
                : <ProseBlock key={`${blockKey}-${part.key}`} blockKey={`${blockKey}-${part.key}`} text={part.text} />
            ))}
        </div>
    );
}

// What gets spoken aloud should be the words, not the syntax - strips
// markdown punctuation without trying to re-parse structure, since speech
// has no need for it.
function stripMarkdownForSpeech(text) {
    return text
        .replace(/```[\s\S]*?```/g, ' code block omitted ')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/^[-*]\s+/gm, '')
        .replace(/^\d+\.\s+/gm, '');
}

// Browsers default speechSynthesis to whichever voice happens to be first in
// their internal list - usually the oldest, most robotic one on the system,
// not necessarily the best one actually installed. This scores the voices
// the browser reports and picks the best-sounding available one instead,
// preferring the newer "Natural"/"Neural"/"Premium"/"Enhanced" voices modern
// OSes and browsers ship. Only matters as a fallback now - ElevenLabs is
// tried first - but still worth getting right for when it's needed (a
// lapsed/rate-limited key, or no key at all).
const VOICE_QUALITY_HINTS = [/natural/i, /neural/i, /premium/i, /enhanced/i, /siri/i, /google/i];
// The Web Speech API gives no gender field, so this is the only lever for
// "female voice only" on the native fallback - known female voice names
// outweigh everything else, and known male names are actively avoided
// rather than just un-boosted.
const FEMALE_VOICE_NAME_HINTS = [/samantha/i, /victoria/i, /zira/i, /fiona/i, /moira/i, /tessa/i, /karen/i, /susan/i, /allison/i, /\bava\b/i, /serena/i, /\bzoe\b/i, /catherine/i, /\bkate\b/i, /emma/i, /female/i];
const MALE_VOICE_NAME_HINTS = [/\bdaniel\b/i, /\bdavid\b/i, /\balex\b/i, /\bfred\b/i, /\btom\b/i, /\bmark\b/i, /\bjames\b/i, /\baaron\b/i, /\bmale\b/i];

function scoreVoice(voice) {
    let score = 0;
    if (FEMALE_VOICE_NAME_HINTS.some((pattern) => pattern.test(voice.name))) {
        score += 1000;
    }
    if (MALE_VOICE_NAME_HINTS.some((pattern) => pattern.test(voice.name))) {
        score -= 1000;
    }
    VOICE_QUALITY_HINTS.forEach((pattern, i) => {
        if (pattern.test(voice.name)) {
            score += (VOICE_QUALITY_HINTS.length - i) * 10;
        }
    });
    if (/^en/i.test(voice.lang)) {
        score += 5;
    }
    return score;
}

function sortVoicesByQuality(voices) {
    return [...voices].sort((a, b) => scoreVoice(b) - scoreVoice(a));
}

function pickBestVoice(voices) {
    return voices.length > 0 ? sortVoicesByQuality(voices)[0] : null;
}

let currentAudioEl = null;

function stopSpeaking() {
    if (currentAudioEl) {
        currentAudioEl.pause();
        currentAudioEl = null;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
    }
}

// Pause/resume, not stop - keeps the Audio element (or the speechSynthesis
// queue) exactly where it was instead of discarding it, so the same button
// can toggle back and forth on one answer.
function pauseSpeaking() {
    if (currentAudioEl) {
        currentAudioEl.pause();
        return;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.pause();
    }
}

function resumeSpeaking() {
    if (currentAudioEl) {
        currentAudioEl.play();
        return;
    }
    if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.resume();
    }
}

// Tries a real neural voice first (ElevenLabs, via the backend resolver -
// the API key never reaches this frontend code), falling back to the
// browser's own speechSynthesis voice if ElevenLabs isn't configured for
// this environment or the request fails for any reason (a lapsed key, rate
// limiting, exhausted credits). An enhancement over that baseline, never a
// hard dependency - something always speaks rather than nothing at all.
// Only throws if neither path can produce audio (e.g. the browser has no
// speechSynthesis either), so callers can surface that rare case. `onEnd`
// fires when playback genuinely finishes, so the caller (ChatTab) can reset
// its "which message is speaking" state back to idle.
async function speakText(text, { nativeVoice, onEnd } = {}) {
    stopSpeaking();
    const plainText = stripMarkdownForSpeech(text);
    try {
        const result = await invoke('textToSpeech', { text: plainText });
        if (result?.ok) {
            const audio = new window.Audio(`data:${result.contentType};base64,${result.audioBase64}`);
            currentAudioEl = audio;
            if (onEnd) {
                audio.addEventListener('ended', onEnd, { once: true });
            }
            await audio.play();
            return;
        }
    } catch {
        // falls through to the browser voice below
    }
    if (typeof window === 'undefined' || !window.speechSynthesis) {
        throw new Error('No voice is available to read this aloud.');
    }
    const utterance = new window.SpeechSynthesisUtterance(plainText);
    if (nativeVoice) {
        utterance.voice = nativeVoice;
    }
    if (onEnd) {
        utterance.onend = onEnd;
    }
    window.speechSynthesis.speak(utterance);
}

// Read aloud only ever appears here, under an answered message - no
// auto-speak-on-reply anywhere else. isSpeaking/isPaused are driven by
// ChatTab (which message, if any, currently owns the shared audio), not
// local state, since only one message can genuinely be speaking at a time.
function MessageActions({ text, ttsSupported, isSpeaking, isPaused, onReadAloud }) {
    const [copied, setCopied] = useState(false);
    function copy() {
        navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        });
    }
    const readAloudLabel = !isSpeaking ? 'Read aloud' : (isPaused ? 'Resume' : 'Pause');
    return (
        <div style={{ ...row(12), marginTop: 2 }}>
            <button onClick={copy} style={linkButtonStyle()}>{copied ? 'Copied' : 'Copy'}</button>
            {ttsSupported && <button onClick={onReadAloud} style={linkButtonStyle()}>{readAloudLabel}</button>}
        </div>
    );
}

// Rendered once, unconditionally, by ChatTab - both ThinkingIndicator and the
// listening pulse dot below depend on this keyframe existing in the DOM
// before they ever get a chance to animate.
function PulseKeyframes() {
    return (
        <style>{`
            @keyframes gina-think-pulse { 0%, 80%, 100% { opacity: 0.25; } 40% { opacity: 1; } }
            .gina-think-dot { animation: gina-think-pulse 1.1s infinite; }
        `}
        </style>
    );
}

function ThinkingIndicator() {
    return (
        <div style={row(4)}>
            {[0, 1, 2].map((i) => (
                <span
                    key={i}
                    className="gina-think-dot"
                    style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        background: token('color.text.subtle', '#626F86'),
                        animationDelay: `${i * 0.18}s`,
                    }}
                />
            ))}
        </div>
    );
}

const STICK_TO_BOTTOM_THRESHOLD = 60;

function ChatTab({ currentProjectKey, onViewApprovalQueue, onProposalsMade }) {
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [sending, setSending] = useState(false);
    const [speakingIndex, setSpeakingIndex] = useState(null);
    const [speakPaused, setSpeakPaused] = useState(false);
    const [voices, setVoices] = useState([]);
    const [listening, setListening] = useState(false);
    const [interimTranscript, setInterimTranscript] = useState('');
    const [docName, setDocName] = useState('');
    const [docText, setDocText] = useState('');
    const [docLoading, setDocLoading] = useState(false);
    const [error, setError] = useState('');
    const [stickToBottom, setStickToBottom] = useState(true);

    const recognitionRef = useRef(null);
    const listEndRef = useRef(null);
    const scrollContainerRef = useRef(null);
    const textareaRef = useRef(null);
    const baseTranscriptRef = useRef('');

    const SpeechRecognitionCtor = typeof window !== 'undefined'
        ? (window.SpeechRecognition || window.webkitSpeechRecognition)
        : null;
    const sttSupported = Boolean(SpeechRecognitionCtor);
    const ttsSupported = typeof window !== 'undefined' && Boolean(window.speechSynthesis);

    // Voices load asynchronously in most browsers (empty on the first call),
    // so this both reads the list immediately and re-reads it once the
    // browser fires voiceschanged.
    useEffect(() => {
        if (!ttsSupported) {
            return;
        }
        function loadVoices() {
            const available = window.speechSynthesis.getVoices();
            if (available.length > 0) {
                setVoices(available);
            }
        }
        loadVoices();
        window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
        return () => window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    }, [ttsSupported]);

    // No per-viewer override - one voice, the best-sounding female one the
    // browser offers, auto-picked every time.
    const selectedVoice = useMemo(() => pickBestVoice(voices), [voices]);

    // Stick-to-bottom, prompt-kit's ChatContainer style: auto-scroll follows
    // new messages only while the reader is already at the bottom; scrolling
    // up to re-read something cancels it instead of fighting the reader, and
    // scrolling back down re-arms it.
    useEffect(() => {
        if (stickToBottom) {
            listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [messages, sending]);

    useEffect(() => {
        const el = textareaRef.current;
        if (!el) {
            return;
        }
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }, [input]);

    function handleScroll() {
        const el = scrollContainerRef.current;
        if (!el) {
            return;
        }
        const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        setStickToBottom(distanceFromBottom < STICK_TO_BOTTOM_THRESHOLD);
    }

    function scrollToBottom() {
        listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        setStickToBottom(true);
    }

    // The only place read-aloud ever starts - the button under an answered
    // message, never automatically. Clicking the same message's button
    // again toggles pause/resume instead of restarting it from the top.
    function handleReadAloud(index, text) {
        if (!ttsSupported) {
            return;
        }
        if (speakingIndex === index) {
            if (speakPaused) {
                resumeSpeaking();
                setSpeakPaused(false);
            } else {
                pauseSpeaking();
                setSpeakPaused(true);
            }
            return;
        }
        setError('');
        setSpeakingIndex(index);
        setSpeakPaused(false);
        speakText(text, {
            nativeVoice: selectedVoice,
            onEnd: () => setSpeakingIndex((cur) => (cur === index ? null : cur)),
        }).catch((e) => {
            setError(e?.message ?? String(e));
            setSpeakingIndex((cur) => (cur === index ? null : cur));
        });
    }

    function toggleListening() {
        if (!sttSupported) {
            return;
        }
        if (listening) {
            recognitionRef.current?.stop();
            return;
        }
        baseTranscriptRef.current = input;
        setInterimTranscript('');
        const recognition = new SpeechRecognitionCtor();
        recognition.lang = 'en-US';
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.onresult = (event) => {
            let finalText = '';
            let interimText = '';
            for (let i = event.resultIndex; i < event.results.length; i += 1) {
                const transcript = event.results[i][0].transcript;
                if (event.results[i].isFinal) {
                    finalText += transcript;
                } else {
                    interimText += transcript;
                }
            }
            if (finalText) {
                const base = baseTranscriptRef.current;
                baseTranscriptRef.current = base ? `${base} ${finalText}` : finalText;
                setInput(baseTranscriptRef.current);
            }
            setInterimTranscript(interimText);
        };
        recognition.onend = () => { setListening(false); setInterimTranscript(''); };
        recognition.onerror = () => { setListening(false); setInterimTranscript(''); };
        recognitionRef.current = recognition;
        recognition.start();
        setListening(true);
    }

    function handleFileChange(e) {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) {
            return;
        }
        setError('');
        setDocLoading(true);
        extractDocumentText(file)
            .then((text) => {
                setDocName(file.name);
                setDocText(text);
            })
            .catch((err) => {
                setError(err?.message ?? String(err));
            })
            .finally(() => setDocLoading(false));
    }

    function sendMessage() {
        const text = input.trim();
        if (!text || sending) {
            return;
        }
        setError('');
        const nextHistory = [...messages, { role: 'user', content: text }];
        setMessages(nextHistory);
        setInput('');
        setSending(true);
        invoke('chatSend', { history: nextHistory, documentContext: docText || undefined, currentProjectKey })
            .then((r) => {
                setMessages((prev) => [...prev, { role: 'assistant', content: r.reply, proposedCount: r.proposedCount ?? 0 }]);
                if (r.proposedCount > 0) {
                    onProposalsMade?.();
                }
                setSending(false);
            })
            .catch((e) => {
                setError(e?.message ?? String(e));
                setSending(false);
            });
    }

    function handleInputKeyDown(e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    }

    return (
        <div style={col(16)}>
            <PulseKeyframes />
            <div style={col(4)}>
                <Heading size="small">Ask Gina</Heading>
                <span style={subtleText({ fontSize: 13 })}>
                    Ask about a project's status, its delivery risks, or whether an issue's pull request has
                    merged - Gina answers from real Jira data, through the same tools the Rovo chat agent uses.
                </span>
            </div>

            <div style={{ position: 'relative' }}>
                <div
                    ref={scrollContainerRef}
                    onScroll={handleScroll}
                    style={{ ...cardStyle(), minHeight: 240, maxHeight: 420, overflowY: 'auto' }}
                >
                    {messages.length === 0 ? (
                        <div style={col(10)}>
                            <div style={row(10, 'flex-start')}>
                                <GinaMark size={22} />
                                <div style={bubbleStyle(false)}>
                                    <span>
                                        Try one of these for <strong>{currentProjectKey || 'the selected project'}</strong> - pick
                                        a different project above, or just ask about any tracked one by name.
                                    </span>
                                </div>
                            </div>
                            <div style={row(8, 'center', true)}>
                                {buildSampleChatPrompts(currentProjectKey).map((p) => (
                                    <button key={p} style={suggestionPillStyle()} onClick={() => setInput(p)}>
                                        <SparkleIcon />
                                        {p}
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div style={col(10)}>
                            {messages.map((m, i) => (
                                m.role === 'user' ? (
                                    <div key={i} style={bubbleStyle(true)}>
                                        <span style={{ whiteSpace: 'pre-wrap' }}>{m.content}</span>
                                        <MessageActions text={m.content} ttsSupported={false} />
                                    </div>
                                ) : (
                                    <div key={i} style={row(8, 'flex-start')}>
                                        <GinaMark size={22} />
                                        <div style={bubbleStyle(false)}>
                                            {renderMarkdown(m.content, `msg-${i}`)}
                                            <MessageActions
                                                text={m.content}
                                                ttsSupported={ttsSupported}
                                                isSpeaking={speakingIndex === i}
                                                isPaused={speakPaused}
                                                onReadAloud={() => handleReadAloud(i, m.content)}
                                            />
                                            {m.proposedCount > 0 && (
                                                <div style={{ marginTop: 6 }}>
                                                    <button onClick={onViewApprovalQueue} style={approvalLinkStyle()}>
                                                        {plural(m.proposedCount, 'action')} added to the Approval queue - view it
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )
                            ))}
                            {sending && (
                                <div style={row(8, 'flex-start')}>
                                    <GinaMark size={22} />
                                    <div style={bubbleStyle(false)}><ThinkingIndicator /></div>
                                </div>
                            )}
                            <div ref={listEndRef} />
                        </div>
                    )}
                </div>
                {!stickToBottom && messages.length > 0 && (
                    <button
                        onClick={scrollToBottom}
                        aria-label="Scroll to latest message"
                        style={{
                            position: 'absolute',
                            right: 12,
                            bottom: 12,
                            width: 32,
                            height: 32,
                            borderRadius: '50%',
                            border: `1px solid ${token('color.border', '#DFE1E6')}`,
                            background: token('elevation.surface.overlay', '#fff'),
                            boxShadow: '0 2px 6px rgba(9, 30, 66, 0.25)',
                            cursor: 'pointer',
                            fontSize: 16,
                            lineHeight: '1',
                        }}
                    >
                        ↓
                    </button>
                )}
            </div>

            {error && <SectionMessage appearance="error"><span>{error}</span></SectionMessage>}

            {listening && (
                <div style={{ ...row(8), ...subtleText({ fontSize: 13 }) }}>
                    <span
                        className="gina-think-dot"
                        style={{ width: 8, height: 8, borderRadius: '50%', background: token('color.icon.danger', '#E2483D') }}
                    />
                    <span>Listening{interimTranscript ? `: "${interimTranscript}"` : '...'}</span>
                </div>
            )}

            <div style={composerStyle()}>
                <label style={attachButtonStyle()} title="Attach a document for context (.txt, .md, .pdf, or .docx)">
                    <input type="file" accept=".txt,.md,.markdown,.pdf,.docx" onChange={handleFileChange} style={{ display: 'none' }} />
                    <UploadIcon size={16} />
                </label>
                <textarea
                    ref={textareaRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleInputKeyDown}
                    placeholder="Ask Gina something..."
                    rows={1}
                    style={composerTextareaStyle()}
                />
                {sttSupported && (
                    <button
                        type="button"
                        onClick={toggleListening}
                        aria-label={listening ? 'Stop listening' : 'Speak'}
                        title={listening ? 'Stop listening' : 'Speak'}
                        style={micButtonStyle(listening)}
                    >
                        {listening ? <StopIcon /> : <MicIcon />}
                    </button>
                )}
                <Button appearance="primary" onClick={sendMessage} isLoading={sending}>Ask</Button>
            </div>

            <div style={row(8, 'center', true)}>
                {docLoading && (
                    <>
                        <Spinner size="small" />
                        <span style={subtleText({ fontSize: 12 })}>Reading document...</span>
                    </>
                )}
                {docName && !docLoading && (
                    <>
                        <Badge appearance="neutral">{docName}</Badge>
                        <Button appearance="subtle" spacing="compact" onClick={() => { setDocName(''); setDocText(''); }}>Remove</Button>
                    </>
                )}
                {!docName && !docLoading && (
                    <span style={subtleText({ fontSize: 12 })}>
                        Tip: attach a .txt, .md, .pdf or .docx file (meeting notes, a spec, anything written down) with
                        the <UploadIcon size={11} /> icon for extra context.
                    </span>
                )}
                {!sttSupported && <span style={subtleText({ fontSize: 12 })}>(Speech input isn&apos;t supported in this browser.)</span>}
            </div>
        </div>
    );
}

// One connected instrument strip instead of six identical floating cards -
// the values are facets of a single reading, not six unrelated widgets, so
// the layout says so: one container, thin dividers between cells.
function StatStrip({ items }) {
    return (
        <div style={{ ...cardStyle({ padding: 0 }), display: 'flex', flexDirection: 'row', overflowX: 'auto' }}>
            {items.map((it, i) => (
                <div
                    key={it.label}
                    style={{
                        padding: 12,
                        minWidth: 110,
                        flex: '1 1 110px',
                        borderLeft: i === 0 ? 'none' : `1px solid ${token('color.border', '#DFE1E6')}`,
                    }}
                >
                    <div style={col(4)}>
                        <span style={subtleText({ fontSize: 12 })}>{it.label}</span>
                        <Heading size="medium">{it.value}</Heading>
                    </div>
                </div>
            ))}
        </div>
    );
}

// A thin bottom-divider list row - used where items are members of one list
// (risks, activity), as opposed to ChecklistItem/QueueSection's bordered
// cards, reserved for items that are actually distinct, actionable units.
function listRowStyle(isLast) {
    return {
        padding: '8px 2px',
        borderBottom: isLast ? 'none' : `1px solid ${token('color.border', '#DFE1E6')}`,
    };
}

// Developer tools' spikes are a sequential list of separate diagnostics, not
// parallel cards competing for attention - a top divider between sections
// reads that way; a repeated bordered box around each one doesn't.
function devSectionStyle(isFirst) {
    return {
        paddingTop: isFirst ? 0 : 16,
        borderTop: isFirst ? 'none' : `1px solid ${token('color.border', '#DFE1E6')}`,
    };
}

// A report can cover more than just whichever single project is currently
// loaded above - a developer reviewing several projects at once (e.g.
// before a status meeting) picks exactly which ones to include here,
// rather than exporting and re-exporting one at a time.
function ExportReportSection({ availableProjects, defaultProjectKey }) {
    const [selected, setSelected] = useState(() => new Set(defaultProjectKey ? [defaultProjectKey] : []));
    const [exporting, setExporting] = useState(false);
    const [message, setMessage] = useState('');

    function toggle(key) {
        setSelected((prev) => {
            const next = new Set(prev);
            if (next.has(key)) {
                next.delete(key);
            } else {
                next.add(key);
            }
            return next;
        });
    }

    function exportReport() {
        const projectKeys = Array.from(selected);
        if (projectKeys.length === 0) {
            setMessage('Select at least one project.');
            return;
        }
        setExporting(true);
        setMessage('');
        invoke('exportProjectStatusReport', { projectKeys })
            .then((r) => {
                setExporting(false);
                if (!r.ok) {
                    setMessage(r.error);
                    return;
                }
                const blob = new Blob([r.csv], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `gina-status-report-${projectKeys.join('-')}.csv`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
            })
            .catch((e) => { setExporting(false); setMessage(e?.message ?? String(e)); });
    }

    if (!availableProjects || availableProjects.length === 0) {
        return null;
    }

    return (
        <div style={col(10)}>
            <Heading size="small">Export report</Heading>
            <span style={subtleText({ fontSize: 13 })}>
                Pick which projects to include - the report covers each one&apos;s status summary and
                delivery risks.
            </span>
            <div style={row(14, 'center', true)}>
                {availableProjects.map((p) => (
                    <label key={p.key} style={{ ...row(6, 'center'), fontSize: 13, cursor: 'pointer' }}>
                        <input type="checkbox" checked={selected.has(p.key)} onChange={() => toggle(p.key)} />
                        {p.key}
                    </label>
                ))}
            </div>
            {message && <span style={subtleText({ fontSize: 13 })}>{message}</span>}
            <div>
                <Button onClick={exportReport} isLoading={exporting}>Export report</Button>
            </div>
        </div>
    );
}

function OverviewTab({
    statusProjectKey, setStatusProjectKey, availableProjects, projectsError, loadStatus, statusLoading, homeStatus,
    activity, activityLoading,
}) {
    const status = homeStatus?.status;
    const risks = homeStatus?.risks ?? [];

    return (
        <div style={col(24)}>
            <div style={col(12)}>
                <Heading size="small">Project status</Heading>
                <div style={row(8)}>
                    <ProjectSelect
                        projectKey={statusProjectKey}
                        setProjectKey={setStatusProjectKey}
                        availableProjects={availableProjects}
                        projectsError={projectsError}
                    />
                    <Button onClick={loadStatus} isLoading={statusLoading}>Load status</Button>
                </div>

                {status && (
                    <div style={col(12)}>
                        <StatStrip items={[
                            { label: 'Total issues', value: status.totalIssues },
                            { label: 'To do', value: status.byStatusCategory.toDo },
                            { label: 'In progress', value: status.byStatusCategory.inProgress },
                            { label: 'Done', value: status.byStatusCategory.done },
                            { label: 'Overdue', value: status.overdueCount },
                            { label: 'Unassigned', value: status.unassignedCount },
                        ]}
                        />
                        <SectionMessage appearance="information">
                            <p style={{ fontSize: 13, margin: 0 }}>
                                {status.codeStatusMessage} Source: {status.sources?.[0]?.id} (fetched {status.sources?.[0]?.fetchedAt}).
                            </p>
                        </SectionMessage>
                    </div>
                )}
            </div>

            <div style={col(12)}>
                <Heading size="small">Delivery risks {homeStatus ? `(${risks.length})` : ''}</Heading>
                {!homeStatus && <span style={subtleText()}>Load a project's status above to see its risks.</span>}
                {homeStatus && risks.length === 0 && (
                    <EmptyState header="No delivery risks found" description="Nothing overdue, unowned, stalled or blocked right now." />
                )}
                {risks.length > 0 && (
                    <div style={col(0)}>
                        {risks.map((f, i) => (
                            <div key={i} style={{ ...listRowStyle(i === risks.length - 1), ...row(8) }}>
                                <Lozenge appearance={RISK_APPEARANCE[f.risk] ?? 'neutral'}>{f.risk}</Lozenge>
                                <span style={{ fontWeight: 600 }}>{f.issueKey}</span>
                                <span style={subtleText()}>{f.reason}</span>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <ExportReportSection availableProjects={availableProjects} defaultProjectKey={statusProjectKey} />

            <div style={col(12)}>
                <Heading size="small">Activity</Heading>
                {activityLoading && <Spinner size="small" />}
                {!activityLoading && (!activity || activity.length === 0) && (
                    <EmptyState header="No activity yet" description="Proposed, executed and undone actions will show up here." />
                )}
                {activity && activity.length > 0 && (
                    <div style={col(0)}>
                        {activity.map((item, i) => {
                            const link = activityLinkFor(item.entry);
                            const isAutomatic = AUTONOMOUS_ACTOR_PREFIXES.some((p) => item.entry.actor.startsWith(p));
                            return (
                                <div key={item.actionId} style={{ ...listRowStyle(i === activity.length - 1), ...row(8, 'center', true) }}>
                                    <Lozenge appearance={STATUS_APPEARANCE[item.entry.status] ?? 'neutral'}>{item.entry.status}</Lozenge>
                                    {isAutomatic && <Lozenge appearance="success">automatic</Lozenge>}
                                    <span>
                                        <span style={{ fontWeight: 600 }}>{item.entry.actionType}</span> on{' '}
                                        {link
                                            ? <button onClick={() => router.open(link.path)} style={linkButtonStyle()}>{link.label}</button>
                                            : `${item.entry.target.kind} ${item.entry.target.id}`}
                                        {' '}— by {item.entry.actor} at {item.entry.at}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}

function plural(n, word) {
    return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function formatDays(n) {
    if (n === null || n === undefined) {
        return 'no data yet';
    }
    return n < 1 ? 'under a day' : `about ${Math.round(n)} day${Math.round(n) === 1 ? '' : 's'}`;
}

function AnalyticsTab({ projectKey, setProjectKey, availableProjects, projectsError, onProposalsMade }) {
    const [loading, setLoading] = useState(false);
    const [analytics, setAnalytics] = useState(null);
    const [sprint, setSprint] = useState(null);
    const [error, setError] = useState('');
    const [nudging, setNudging] = useState(false);
    const [nudgeMessage, setNudgeMessage] = useState('');

    function load() {
        setLoading(true);
        setError('');
        Promise.all([
            invoke('getProjectAnalytics', { projectKey }),
            invoke('getSprintHealth', { projectKey }),
        ])
            .then(([a, s]) => { setAnalytics(a); setSprint(s); setLoading(false); })
            .catch((e) => { setError(e?.message ?? String(e)); setLoading(false); });
    }

    function sendNudges() {
        setNudging(true);
        setNudgeMessage('');
        invoke('proposeFollowUps', { projectKey })
            .then((r) => {
                setNudging(false);
                const parts = [];
                if (r.proposed.length > 0) {
                    parts.push(`${plural(r.proposed.length, 'nudge')} proposed - check the Approval queue.`);
                    onProposalsMade?.();
                }
                if (r.skippedUnassigned.length > 0) parts.push(`${plural(r.skippedUnassigned.length, 'issue')} skipped (no assignee).`);
                setNudgeMessage(parts.length > 0 ? parts.join(' ') : 'Nothing overdue or stalled to nudge right now.');
            })
            .catch((e) => { setNudging(false); setNudgeMessage(e?.message ?? String(e)); });
    }

    // Re-loads whenever the shared project selector changes, not just on
    // mount - this tab no longer owns its own notion of "which project".
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { load(); }, [projectKey]);

    return (
        <div style={col(24)}>
            <div style={col(4)}>
                <Heading size="small">Analytics</Heading>
                <span style={subtleText({ fontSize: 13 })}>
                    How soon this project actually gets updated, from three real channels: Jira issue
                    throughput, the meeting-notes-to-task pipeline, and autonomous VCS reactions.
                </span>
            </div>
            <div style={row(8)}>
                <ProjectSelect
                    projectKey={projectKey}
                    setProjectKey={setProjectKey}
                    availableProjects={availableProjects}
                    projectsError={projectsError}
                />
                <Button onClick={load} isLoading={loading}>Load analytics</Button>
            </div>

            {error && <SectionMessage appearance="error"><span>{error}</span></SectionMessage>}

            {analytics && (
                <div style={col(20)}>
                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Issue throughput</span>
                        <StatStrip items={[
                            { label: 'Closed, last 7 days', value: analytics.issueVelocity.closedLast7Days },
                            { label: 'Closed, last 30 days', value: analytics.issueVelocity.closedLast30Days },
                            { label: 'Avg. days to resolve', value: analytics.issueVelocity.avgDaysToResolveLast30Days ?? '—' },
                        ]}
                        />
                    </div>

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Staleness</span>
                        <StatStrip items={[
                            { label: 'Open issues', value: analytics.staleness.openIssueCount },
                            { label: 'Median days since update', value: analytics.staleness.medianDaysSinceUpdate ?? '—' },
                        ]}
                        />
                    </div>

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Progress trend</span>
                        <StatStrip items={[
                            { label: 'Velocity', value: TREND_LABEL[analytics.progress.velocityTrend] ?? 'Unknown' },
                            { label: 'Closed, prior 30 days', value: analytics.progress.closedPrevious30Days },
                            { label: 'Median days to resolve', value: analytics.progress.medianDaysToResolveLast30Days ?? '—' },
                        ]}
                        />
                        {analytics.progress.workloadByAssignee.length > 0 && (
                            <div style={col(4)}>
                                <span style={subtleText({ fontSize: 13 })}>Open work by assignee, most overdue first:</span>
                                {analytics.progress.workloadByAssignee.slice(0, 6).map((w, i) => (
                                    <div key={w.assigneeName} style={{ ...row(8), ...listRowStyle(i === Math.min(5, analytics.progress.workloadByAssignee.length - 1)) }}>
                                        <span style={{ flex: 1 }}>{w.assigneeName}</span>
                                        <span style={subtleText({ fontSize: 13 })}>{w.openCount} open</span>
                                        {w.overdueCount > 0 && <Lozenge appearance="removed">{plural(w.overdueCount, 'overdue')}</Lozenge>}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {analytics.progress.contributionByAssignee.length > 0 && (
                        <div style={col(8)}>
                            <span style={{ fontWeight: 600 }}>Team contribution, last 30 days</span>
                            <span style={subtleText({ fontSize: 13 })}>
                                Issues closed per person - the throughput side of the picture above (open workload). A
                                capacity signal for the team as a whole, not a ranking of individuals.
                            </span>
                            <ContributionBars items={analytics.progress.contributionByAssignee.slice(0, 8)} />
                        </div>
                    )}

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Backlog trend</span>
                        <StatStrip items={[
                            { label: 'Created, last 30 days', value: analytics.backlog.createdLast30Days },
                            { label: 'Closed, last 30 days', value: analytics.backlog.closedLast30Days },
                            {
                                label: 'Net change',
                                value: analytics.backlog.netChange === 0
                                    ? 'Flat'
                                    : `${analytics.backlog.netChange > 0 ? '+' : ''}${analytics.backlog.netChange}`,
                            },
                        ]}
                        />
                        <span style={subtleText({ fontSize: 13 })}>
                            {analytics.backlog.netChange > 0
                                ? `The backlog is growing - ${plural(analytics.backlog.netChange, 'more issue')} created than closed this month.`
                                : analytics.backlog.netChange < 0
                                    ? `The backlog is shrinking - ${plural(Math.abs(analytics.backlog.netChange), 'more issue')} closed than created this month.`
                                    : 'Created and closed are even this month.'}
                            {analytics.backlog.forecast.clearing && (
                                <> At this pace, it would clear in about {plural(analytics.backlog.forecast.daysToClear, 'day')}.</>
                            )}
                        </span>
                    </div>

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>What&apos;s actually at risk right now</span>
                        <StatStrip items={[
                            { label: 'Overdue', value: analytics.riskBreakdown.overdue },
                            { label: 'No owner', value: analytics.riskBreakdown['no-owner'] },
                            { label: 'Stalled', value: analytics.riskBreakdown.stalled },
                            { label: 'Blocked', value: analytics.riskBreakdown.blocked },
                        ]}
                        />
                    </div>

                    {analytics.openIssuesByType.length > 0 && (
                        <div style={col(8)}>
                            <span style={{ fontWeight: 600 }}>Open work by type</span>
                            <div style={col(4)}>
                                {analytics.openIssuesByType.map((t, i) => (
                                    <div key={t.issueType} style={{ ...row(8), ...listRowStyle(i === analytics.openIssuesByType.length - 1) }}>
                                        <span style={{ flex: 1 }}>{t.issueType}</span>
                                        <Badge appearance="default">{t.count}</Badge>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Meeting notes to tasks</span>
                        <StatStrip items={[
                            { label: 'Tasks created, last 30 days', value: analytics.meetingNotes.tasksCreatedLast30Days },
                            { label: 'Tasks created, all time', value: analytics.meetingNotes.tasksCreatedTotal },
                            { label: 'Of those, now done', value: analytics.meetingNotes.tasksCompleted },
                        ]}
                        />
                    </div>

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Autonomous VCS reactions</span>
                        <StatStrip items={[
                            { label: 'Updates, last 30 days', value: analytics.vcsActivity.autonomousUpdatesLast30Days },
                            { label: 'Most recent', value: analytics.vcsActivity.lastAutonomousUpdateAt ?? 'never yet' },
                        ]}
                        />
                    </div>

                    <SectionMessage appearance="information">
                        <p style={{ fontSize: 13, margin: 0 }}>
                            {projectKey} closes {plural(analytics.issueVelocity.closedLast30Days, 'issue')} every 30 days
                            (typically taking {formatDays(analytics.issueVelocity.avgDaysToResolveLast30Days)} to resolve once
                            picked up), and its open issues go a median of {formatDays(analytics.staleness.medianDaysSinceUpdate)} between
                            updates. Source: {analytics.sources?.[0]?.id} (fetched {analytics.sources?.[0]?.fetchedAt}).
                        </p>
                    </SectionMessage>

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Current sprint</span>
                        <span style={subtleText({ fontSize: 13 })}>
                            Write a meeting-notes task starting with &quot;Sprint: &quot; (e.g. &quot;Sprint: Checkout
                            redesign&quot;) and Gina proposes creating it on its own - no manual sprint setup needed.
                        </span>
                        {!sprint?.active ? (
                            <span style={subtleText({ fontSize: 13 })}>No active sprint found for this project (no Scrum board, or nothing running).</span>
                        ) : (
                            <div style={col(8)}>
                                <StatStrip items={[
                                    { label: 'Completion', value: `${sprint.completionPercent}%` },
                                    { label: 'Issues done', value: `${sprint.doneIssues}/${sprint.totalIssues}` },
                                    { label: 'Days remaining', value: sprint.daysRemaining ?? '—' },
                                    ...(sprint.projectedCompletionPercent !== undefined
                                        ? [{ label: 'Projected finish', value: `${sprint.projectedCompletionPercent}%` }]
                                        : []),
                                ]}
                                />
                                {sprint.atRisk ? (
                                    <SectionMessage appearance="warning" title={`"${sprint.sprintName}" looks at risk`}>
                                        <p style={{ fontSize: 13, margin: 0 }}>{sprint.atRiskReason}</p>
                                    </SectionMessage>
                                ) : (
                                    <span style={subtleText({ fontSize: 13 })}>&quot;{sprint.sprintName}&quot; looks on track.</span>
                                )}
                                {sprint.projectedCompletionPercent !== undefined && (
                                    <span style={subtleText({ fontSize: 13 })}>
                                        {sprint.projectedCompletionPercent >= 100
                                            ? `At the current pace, this sprint is on track to finish fully, around ${sprint.projectedCompletionPercent}% of scope by the end date.`
                                            : `At the current pace, this sprint is projected to land around ${sprint.projectedCompletionPercent}% complete by the end date - a simple projection from progress so far, not a guarantee.`}
                                    </span>
                                )}
                            </div>
                        )}
                    </div>

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Follow up on overdue work</span>
                        <span style={subtleText({ fontSize: 13 })}>
                            Proposes an @ mention comment on every overdue or stalled issue with an assignee - Jira
                            emails them directly. Each nudge still needs your approval, same as any other write.
                        </span>
                        <div style={row(8)}>
                            <Button onClick={sendNudges} isLoading={nudging}>Send follow-up nudges</Button>
                        </div>
                        {nudgeMessage && <span style={subtleText({ fontSize: 13 })}>{nudgeMessage}</span>}
                    </div>
                </div>
            )}
        </div>
    );
}

// One instruction card per platform - the step text mirrors exactly what
// each provider's own webhook settings screen asks for, including the one
// easy-to-miss detail (leave the provider's own Secret/Secret token field
// blank - Gina's secret lives in the URL path itself, not an HMAC header).
// A colored top accent + numbered-circle steps instead of a plain bordered
// box with a browser-default <ol> marker - deliberately a plain accent
// color per card, not either provider's actual logo or brand palette (the
// submission rules bar third-party trademarks from anything judge-facing).
function VcsInstructionCard({ title, steps, accent }) {
    return (
        <div style={{ ...cardStyle({ flex: '1 1 240px', padding: 0 }), overflow: 'hidden', boxShadow: `0 1px 3px ${token('color.border', '#DFE1E6')}` }}>
            <div style={{ height: 4, background: accent }} />
            <div style={{ padding: 16, ...col(10) }}>
                <span style={{ fontWeight: 700, fontSize: 15 }}>{title}</span>
                <div style={col(8)}>
                    {steps.map((s, i) => (
                        <div key={i} style={row(10, 'flex-start')}>
                            <span
                                style={{
                                    ...row(0),
                                    justifyContent: 'center',
                                    width: 20,
                                    height: 20,
                                    borderRadius: '50%',
                                    background: accent,
                                    color: '#fff',
                                    fontSize: 11,
                                    fontWeight: 700,
                                    flexShrink: 0,
                                }}
                            >
                                {i + 1}
                            </span>
                            <span style={subtleText({ fontSize: 13 })}>{s}</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

// The webhook secret is the last path segment of the URL (see
// gina-home.ts's getVcsWebhookInfo) - shown here with most of it masked out,
// since this is the one credential in the app that's otherwise displayed in
// plain text on screen (a screen share, recording, or over-the-shoulder
// glance would leak it). First/last 4 characters stay visible so a user can
// still visually confirm the URL changed after rotating the secret; "Copy
// URL" always copies the real, full value regardless of what's shown here.
function maskWebhookUrl(url) {
    const idx = url.lastIndexOf('/');
    if (idx === -1) {
        return url;
    }
    const base = url.slice(0, idx + 1);
    const secret = url.slice(idx + 1);
    if (secret.length <= 8) {
        return `${base}${'•'.repeat(secret.length)}`;
    }
    return `${base}${secret.slice(0, 4)}${'•'.repeat(10)}${secret.slice(-4)}`;
}

function VcsTab({ webhookInfo, rotateSecret, rotating }) {
    const [copied, setCopied] = useState(false);
    function copyUrl() {
        if (!webhookInfo) {
            return;
        }
        navigator.clipboard?.writeText(webhookInfo.url).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        });
    }
    return (
        <div style={col(24)}>
            <div style={col(4)}>
                <Heading size="small">GitHub, GitLab and Bitbucket connections</Heading>
                <p style={subtleText({ margin: 0 })}>
                    One connection works for all three - copy the URL below into a repository's own
                    webhook settings (steps for each platform are below). Gina moves the referenced
                    issue's status on its own from there, no one has to drag a card: opening a PR
                    proposes moving a To Do issue to In Progress, and merging it proposes moving it to
                    Done - both still need your approval in the queue.
                </p>
            </div>
            {!webhookInfo && <Spinner size="small" />}
            {webhookInfo && (
                <div style={col(12)}>
                    <div style={row(8)}>
                        <Textfield value={maskWebhookUrl(webhookInfo.url)} isReadOnly isMonospaced />
                        <Button onClick={copyUrl}>{copied ? 'Copied' : 'Copy URL'}</Button>
                    </div>
                    <div style={row(8)}>
                        <Button onClick={rotateSecret} isLoading={rotating} appearance="warning">
                            Rotate secret (invalidates the URL above)
                        </Button>
                    </div>
                </div>
            )}

            <div style={col(12)}>
                <Heading size="small">How to connect each platform</Heading>
                <div style={row(12, 'stretch', true)}>
                    <VcsInstructionCard
                        title="GitHub"
                        accent={token('color.background.accent.teal.bolder', '#1D7F8C')}
                        steps={[
                            'Repo → Settings → Webhooks → Add webhook.',
                            'Payload URL: paste the URL above.',
                            'Content type: application/json.',
                            'Secret: leave blank - Gina\'s secret is already in the URL.',
                            '"Let me select individual events" → check Pull requests and Pushes.',
                            'Add webhook.',
                        ]}
                    />
                    <VcsInstructionCard
                        title="GitLab"
                        accent={token('color.background.accent.orange.bolder', '#A54800')}
                        steps={[
                            'Project → Settings → Webhooks → Add new webhook.',
                            'URL: paste the URL above.',
                            'Secret token: leave blank.',
                            'Trigger: check Push events and Merge request events.',
                            'Add webhook.',
                        ]}
                    />
                    <VcsInstructionCard
                        title="Bitbucket Cloud"
                        accent={token('color.background.accent.blue.bolder', '#0C66E4')}
                        steps={[
                            'Repo → Repository settings → Webhooks → Add webhook.',
                            'Title: anything, e.g. "Gina".',
                            'URL: paste the URL above.',
                            'Triggers: Repository push, Pull Request: Created, Pull Request: Merged.',
                            'Save.',
                        ]}
                    />
                </div>
                <span style={subtleText({ fontSize: 12 })}>
                    Rotating the secret invalidates every URL already pasted into a repo's webhook settings -
                    you&apos;ll need to update each one with the new URL afterward.
                </span>
            </div>
        </div>
    );
}

// A plain, human sentence for what each action type will actually do, built
// from the same `input` the executor already persists on every pending
// entry (see executor.ts's propose()) - the gate's own `reason` text only
// explains why the item needed approval (policy/evidence reasoning), never
// what the write itself is, which is the gap this closes.
function describeAction(entry) {
    const { actionType, input } = entry ?? {};
    if (!input) {
        return null;
    }
    switch (actionType) {
        case 'transitionIssue': {
            const from = input.expectedCurrentStatusName ? `from "${input.expectedCurrentStatusName}" ` : '';
            const to = input.targetStatusName ? `to "${input.targetStatusName}"` : 'to a new status';
            return `Move ${input.issueKey} ${from}${to}.`;
        }
        case 'comment':
            return `Comment on ${input.issueKey}: "${input.body}"`;
        case 'createIssue':
            return `Create a new issue in ${input.projectKey}: "${input.summary}"`;
        case 'assign':
            return input.accountId ? `Assign ${input.issueKey} to a team member.` : `Unassign ${input.issueKey}.`;
        case 'setDueDate':
            return input.dueDate ? `Set ${input.issueKey}'s due date to ${input.dueDate}.` : `Clear ${input.issueKey}'s due date.`;
        case 'linkIssues':
            return `Link ${input.inwardIssueKey} "${input.linkTypeName}" ${input.outwardIssueKey}.`;
        case 'editPageSection':
            return `Edit a section of Confluence page ${input.pageId}.`;
        case 'createSprint':
            return `Create a new sprint "${input.name}"${input.goal ? ` - goal: "${input.goal}"` : ''}.`;
        default:
            return null;
    }
}

// Where the evidence for a proposal came from - a pull request, an issue, a
// Confluence page, the Teamwork Graph, or a document someone uploaded in
// chat. A pull-request source's id is the real PR URL, so that one gets a
// real external link; the rest route through the same in-app browse/view
// links activityLinkFor already uses for consistency.
function sourceDescriptor(source) {
    if (source.kind === 'pull-request') {
        const isUrl = typeof source.id === 'string' && source.id.startsWith('http');
        return { label: source.label ? `PR: ${source.label}` : 'pull request', url: isUrl ? source.id : null, external: true };
    }
    if (source.kind === 'issue') {
        return { label: source.id, path: `/browse/${source.id}` };
    }
    if (source.kind === 'page') {
        return { label: `page ${source.id}`, path: `/wiki/pages/viewpage.action?pageId=${source.id}` };
    }
    if (source.kind === 'document') {
        return { label: 'an uploaded document' };
    }
    return { label: 'the Teamwork Graph' };
}

// One lozenge color per action type, purely so a long list scans at a
// glance (the same handful of types recur constantly) - not meaningful
// beyond that, so picked for visual variety, not any status semantics.
const ACTION_TYPE_APPEARANCE = {
    transitionIssue: 'inprogress',
    comment: 'default',
    createIssue: 'new',
    assign: 'default',
    setDueDate: 'moved',
    linkIssues: 'moved',
    editPageSection: 'default',
    createSprint: 'new',
};

function QueueCard({ item, decide, accent }) {
    const description = describeAction(item.entry);
    const link = activityLinkFor(item.entry);
    return (
        <div style={{ ...cardStyle({ padding: 0 }), overflow: 'hidden', boxShadow: `0 1px 3px ${token('color.border', '#DFE1E6')}` }}>
            <div style={{ height: 3, background: accent }} />
            <div style={{ padding: 14, ...col(10) }}>
                <div style={{ ...row(8, 'center', true), justifyContent: 'space-between' }}>
                    <div style={row(8, 'center')}>
                        <Lozenge appearance={ACTION_TYPE_APPEARANCE[item.entry.actionType] ?? 'default'}>{item.entry.actionType}</Lozenge>
                        <span style={subtleText({ fontSize: 13 })}>
                            on {item.entry.target.kind}{' '}
                            {link ? (
                                <button onClick={() => router.open(link.path)} style={linkButtonStyle()}>{link.label}</button>
                            ) : item.entry.target.id}
                        </span>
                    </div>
                    <span style={subtleText({ fontSize: 12 })}>{item.entry.at}</span>
                </div>

                {description && <span style={{ fontSize: 14, fontWeight: 500 }}>{description}</span>}

                {item.entry.sources?.length > 0 && (
                    <div style={row(6, 'center', true)}>
                        <span style={subtleText({ fontSize: 12 })}>Based on:</span>
                        {item.entry.sources.map((s, i) => {
                            const d = sourceDescriptor(s);
                            const clickable = Boolean(d.path || d.url);
                            return clickable ? (
                                <button key={i} onClick={() => router.open(d.url ?? d.path)} style={chipStyle({ padding: '2px 8px', fontSize: 12 })}>
                                    {d.label}
                                </button>
                            ) : (
                                <span key={i} style={chipStyle({ padding: '2px 8px', fontSize: 12, cursor: 'default' })}>{d.label}</span>
                            );
                        })}
                    </div>
                )}

                {item.entry.preview && <span style={subtleText({ fontSize: 13 })}>{item.entry.preview}</span>}

                <div style={{ borderTop: `1px solid ${token('color.border', '#DFE1E6')}`, paddingTop: 10, ...col(4) }}>
                    <span style={subtleText({ fontSize: 12 })}>Proposed by {item.entry.actor}</span>
                    <span style={subtleText({ fontSize: 12 })}>Why it needs approval: {item.entry.reason}</span>
                </div>

                <div style={{ ...row(8), justifyContent: 'flex-end' }}>
                    <Button appearance="danger" onClick={() => decide(item, 'reject')}>Reject</Button>
                    <Button appearance="primary" onClick={() => decide(item, 'approve')}>Approve</Button>
                </div>
            </div>
        </div>
    );
}

function QueueSection({ title, items, decide, accent }) {
    return (
        <div style={col(12)}>
            <div style={row(8)}>
                <Heading size="small">{title}</Heading>
                <Badge appearance="neutral">{items.length}</Badge>
            </div>
            {items.length === 0 && <EmptyState header="Nothing here" description="This section is empty right now." />}
            {items.length > 0 && (
                <div style={col(10)}>
                    {items.map((item) => <QueueCard key={item.actionId} item={item} decide={decide} accent={accent} />)}
                </div>
            )}
        </div>
    );
}

const QUEUE_SORTS = {
    newest: { label: 'Newest first', compare: (a, b) => (a.entry.at < b.entry.at ? 1 : -1) },
    oldest: { label: 'Oldest first', compare: (a, b) => (a.entry.at > b.entry.at ? 1 : -1) },
};

function QueueTab({ queue, queueActionMessage, decide }) {
    const [sort, setSort] = useState('newest');
    if (!queue) {
        return <Spinner size="small" />;
    }
    const compare = QUEUE_SORTS[sort].compare;
    const sortedPropose = [...queue.propose].sort(compare);
    const sortedEscalate = [...queue.escalate].sort(compare);
    return (
        <div style={col(24)}>
            {queueActionMessage && (
                <SectionMessage appearance="success"><span>{queueActionMessage}</span></SectionMessage>
            )}
            <div style={row(10, 'center')}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>Sort by</span>
                <select value={sort} onChange={(e) => setSort(e.target.value)} style={selectStyle({ maxWidth: 180 })}>
                    {Object.entries(QUEUE_SORTS).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
                </select>
            </div>
            <QueueSection
                title="Needs review"
                items={sortedPropose}
                decide={decide}
                accent={token('color.background.accent.teal.bolder', '#1D7F8C')}
            />
            <QueueSection
                title="Escalated"
                items={sortedEscalate}
                decide={decide}
                accent={token('color.background.accent.orange.bolder', '#A54800')}
            />
        </div>
    );
}

const ACTION_TYPES = ['comment', 'assign', 'setDueDate', 'linkIssues', 'transitionIssue', 'createIssue', 'editPageSection', 'createSprint'];

// A real multi-value input - each value its own removable chip, not one
// opaque comma-separated string a person has to edit carefully by hand.
// Enter or a typed comma commits the current text as a new chip; Backspace
// on an empty field removes the last one, the usual tag-input convention.
function TagInput({ values, onChange, placeholder }) {
    const [draft, setDraft] = useState('');

    function commitDraft() {
        const trimmed = draft.trim();
        setDraft('');
        if (!trimmed || values.includes(trimmed)) {
            return;
        }
        onChange([...values, trimmed]);
    }

    function handleKeyDown(e) {
        if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            commitDraft();
        } else if (e.key === 'Backspace' && draft === '' && values.length > 0) {
            onChange(values.slice(0, -1));
        }
    }

    function removeAt(index) {
        onChange(values.filter((_, i) => i !== index));
    }

    return (
        <div
            style={{
                ...row(6, 'center', true),
                padding: '6px 8px',
                borderRadius: token('border.radius.100', '3px'),
                border: `1px solid ${token('color.border', '#DFE1E6')}`,
                background: token('elevation.surface', '#fff'),
                minHeight: 20,
            }}
        >
            {values.map((v, i) => (
                <span
                    key={v}
                    style={{
                        ...row(4),
                        padding: '3px 8px',
                        borderRadius: 999,
                        background: token('color.background.neutral', '#F7F8F9'),
                        fontSize: 13,
                    }}
                >
                    {v}
                    <button
                        type="button"
                        onClick={() => removeAt(i)}
                        aria-label={`Remove ${v}`}
                        style={{ ...linkButtonStyle(), textDecoration: 'none', fontWeight: 700, fontSize: 13, lineHeight: 1 }}
                    >
                        ×
                    </button>
                </span>
            ))}
            <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={commitDraft}
                placeholder={values.length === 0 ? placeholder : ''}
                style={{ flex: '1 1 140px', border: 'none', outline: 'none', fontSize: 14, padding: '4px 2px' }}
            />
        </div>
    );
}

function SettingsTab() {
    const [projectKey, setProjectKey] = useState('MOBL');
    const [availableProjects, setAvailableProjects] = useState(null);
    const [projectsError, setProjectsError] = useState('');
    const [manualEntry, setManualEntry] = useState(false);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [actionLevels, setActionLevels] = useState({});
    const [protectedScope, setProtectedScope] = useState([]);
    const [shadowMode, setShadowMode] = useState(false);
    const [saving, setSaving] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [message, setMessage] = useState('');

    useEffect(() => {
        invoke('listJiraProjects')
            .then((r) => {
                setAvailableProjects(r.projects);
                if (r.projects?.length > 0) {
                    setProjectKey((prev) => (r.projects.some((p) => p.key === prev) ? prev : r.projects[0].key));
                }
            })
            .catch((e) => { setProjectsError(e?.message ?? String(e)); setManualEntry(true); });
    }, []);

    function load() {
        setLoading(true);
        setMessage('');
        invoke('getProjectSettings', { projectKey })
            .then((r) => {
                setLoading(false);
                if (!r.ok) { setMessage(r.error); return; }
                setActionLevels(r.actionLevels || {});
                setProtectedScope(r.protectedScope || []);
                setShadowMode(!!r.shadowMode);
                setLoaded(true);
            })
            .catch((e) => { setLoading(false); setMessage(e?.message ?? String(e)); });
    }

    function save() {
        setSaving(true);
        setMessage('');
        invoke('updateProjectSettings', { projectKey, actionLevels, protectedScope, shadowMode })
            .then((r) => {
                setSaving(false);
                setMessage(r.ok ? 'Saved.' : (r.error ?? 'Could not save.'));
            })
            .catch((e) => { setSaving(false); setMessage(e?.message ?? String(e)); });
    }

    function exportCsv() {
        setExporting(true);
        invoke('exportAuditLog', { projectKey })
            .then((r) => {
                setExporting(false);
                const blob = new Blob([r.csv], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `gina-audit-${projectKey}.csv`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                URL.revokeObjectURL(url);
            })
            .catch((e) => { setExporting(false); setMessage(e?.message ?? String(e)); });
    }

    return (
        <div style={col(20)}>
            <div style={col(4)}>
                <Heading size="small">Settings</Heading>
                <span style={subtleText({ fontSize: 13 })}>
                    Per-project control over what Gina is allowed to do without asking - the same gate every
                    proposal already goes through, now with a project&apos;s own choices wired in.
                </span>
            </div>
            <div style={row(8, 'center', true)}>
                {manualEntry || projectsError || availableProjects === null ? (
                    <Textfield value={projectKey} onChange={(e) => setProjectKey(e.target.value)} placeholder="Project key, e.g. MOBL" width={160} />
                ) : (
                    <select
                        value={projectKey}
                        onChange={(e) => setProjectKey(e.target.value)}
                        style={selectStyle({ maxWidth: 280 })}
                    >
                        {availableProjects.length === 0 && <option value="">No projects found</option>}
                        {availableProjects.map((p) => <option key={p.key} value={p.key}>{p.name} ({p.key})</option>)}
                    </select>
                )}
                <Button onClick={load} isLoading={loading}>Load settings</Button>
                {!projectsError && availableProjects !== null && (
                    <Button appearance="subtle" spacing="compact" onClick={() => setManualEntry((prev) => !prev)}>
                        {manualEntry ? 'Pick from a list' : 'Enter a key manually'}
                    </Button>
                )}
            </div>
            {projectsError && (
                <span style={subtleText({ fontSize: 12 })}>Couldn&apos;t load your projects list ({projectsError}) - enter the key directly.</span>
            )}

            {message && <span style={subtleText({ fontSize: 13 })}>{message}</span>}

            {loaded && (
                <div style={col(16)}>
                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Action levels</span>
                        <span style={subtleText({ fontSize: 13 })}>
                            Leave an action type unconfigured and it defaults to &quot;propose&quot; (needs approval).
                            &quot;Auto&quot; still re-checks evidence, protected scope and reversibility first - a
                            misconfigured &quot;auto&quot; can&apos;t bypass those.
                        </span>
                        <div style={col(6)}>
                            {ACTION_TYPES.map((type) => (
                                <div key={type} style={row(8)}>
                                    <span style={{ width: 160 }}>{type}</span>
                                    <select
                                        value={actionLevels[type] || ''}
                                        onChange={(e) => {
                                            const value = e.target.value;
                                            setActionLevels((prev) => {
                                                const next = { ...prev };
                                                if (value) next[type] = value; else delete next[type];
                                                return next;
                                            });
                                        }}
                                        style={selectStyle({ maxWidth: 180 })}
                                    >
                                        <option value="">(default: propose)</option>
                                        <option value="auto">auto</option>
                                        <option value="propose">propose</option>
                                        <option value="escalate">escalate</option>
                                        <option value="refuse">refuse</option>
                                    </select>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Protected scope</span>
                        <span style={subtleText({ fontSize: 13 })}>
                            Comma-separated issue keys, page ids, or the project key itself - an exact match always
                            escalates for human review, even if its action type is set to &quot;auto&quot;.
                        </span>
                        <TagInput
                            values={protectedScope}
                            onChange={setProtectedScope}
                            placeholder="e.g. MOBL-12, then Enter"
                        />
                    </div>

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Shadow mode</span>
                        <span style={subtleText({ fontSize: 13 })}>
                            When on, anything that would auto-execute is logged to the approval queue instead - so
                            you can see what Gina would have done before trusting it to actually do so.
                        </span>
                        <div>
                            <Button appearance={shadowMode ? 'primary' : 'default'} onClick={() => setShadowMode((v) => !v)}>
                                {shadowMode ? 'On - click to turn off' : 'Off - click to turn on'}
                            </Button>
                        </div>
                    </div>

                    <div style={row(8)}>
                        <Button appearance="primary" onClick={save} isLoading={saving}>Save settings</Button>
                    </div>

                    <div style={col(8)}>
                        <span style={{ fontWeight: 600 }}>Audit export</span>
                        <span style={subtleText({ fontSize: 13 })}>
                            Every proposed, executed, rejected and undone action for this project, as a CSV.
                        </span>
                        <div style={row(8)}>
                            <Button onClick={exportCsv} isLoading={exporting}>Export audit log (CSV)</Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function DevToolsTab({
    issueKey, setIssueKey, echoResult, devResult, runGraphEcho, runDevArtifacts,
    pageId, setPageId, pageResult, runPageSpike,
    llmResult, runLlmSpike,
    actionsResult, runActionsSpike,
    executorResult, runExecutorSpike,
    runQueueSeedSpike,
    meetingNotesResult, runMeetingNotesSpike,
}) {
    return (
        <div style={col(24)}>
            <SectionMessage appearance="warning" title="Internal diagnostics">
                <p style={{ fontSize: 13, margin: 0 }}>
                    These buttons exercise individual pieces of Gina's pipeline directly, for development only.
                    They are not part of the product experience and will be removed once the real UI no longer
                    needs them for testing.
                </p>
            </SectionMessage>

            <div style={devSectionStyle(true)}>
                <div style={col(8)}>
                    <Heading size="xsmall">Graph spike (S1/S2)</Heading>
                    <div style={row(8)}><Button onClick={runGraphEcho}>Run graph echo</Button></div>
                    <pre style={preStyle()}>{echoResult ? JSON.stringify(echoResult, null, 2) : 'not run yet'}</pre>
                    <div style={row(8)}>
                        <Textfield value={issueKey} onChange={(e) => setIssueKey(e.target.value)} width={160} />
                        <Button onClick={runDevArtifacts}>Run dev artifacts query</Button>
                    </div>
                    <pre style={preStyle()}>{devResult ? JSON.stringify(devResult, null, 2) : 'not run yet'}</pre>
                </div>
            </div>

            <div style={devSectionStyle()}>
                <div style={col(8)}>
                    <Heading size="xsmall">Page read spike (S4)</Heading>
                    <div style={row(8)}>
                        <Textfield value={pageId} onChange={(e) => setPageId(e.target.value)} width={160} />
                        <Button onClick={runPageSpike}>Run page spike</Button>
                    </div>
                    <pre style={preStyle()}>{pageResult ? JSON.stringify(pageResult, null, 2) : 'not run yet'}</pre>
                </div>
            </div>

            <div style={devSectionStyle()}>
                <div style={col(8)}>
                    <Heading size="xsmall">LLM spike (S7)</Heading>
                    <div style={row(8)}><Button onClick={runLlmSpike}>Run LLM spike</Button></div>
                    <pre style={preStyle()}>{llmResult ? JSON.stringify(llmResult, null, 2) : 'not run yet'}</pre>
                </div>
            </div>

            <div style={devSectionStyle()}>
                <div style={col(8)}>
                    <Heading size="xsmall">Action pipeline smoke test (Phase 2.1)</Heading>
                    <div style={row(8)}><Button onClick={runActionsSpike}>Run comment execute/invert round trip</Button></div>
                    <pre style={preStyle()}>{actionsResult ? JSON.stringify(actionsResult, null, 2) : 'not run yet'}</pre>
                </div>
            </div>

            <div style={devSectionStyle()}>
                <div style={col(8)}>
                    <Heading size="xsmall">Executor smoke test (Phase 2.3)</Heading>
                    <div style={row(8)}><Button onClick={runExecutorSpike}>Run propose/gate/execute/undo round trip</Button></div>
                    <pre style={preStyle()}>{executorResult ? JSON.stringify(executorResult, null, 2) : 'not run yet'}</pre>
                </div>
            </div>

            <div style={devSectionStyle()}>
                <div style={col(8)}>
                    <Heading size="xsmall">Queue seed smoke test (Phase 2.4)</Heading>
                    <div style={row(8)}>
                        <Button onClick={runQueueSeedSpike}>Propose a comment at the default gate level, then refresh the queue tab</Button>
                    </div>
                </div>
            </div>

            <div style={devSectionStyle()}>
                <div style={col(8)}>
                    <Heading size="xsmall">Meeting notes smoke test (Phase 4)</Heading>
                    <div style={row(8)}>
                        <Button onClick={runMeetingNotesSpike}>Resolve fixture page's space, propose tasks, refresh the queue tab</Button>
                    </div>
                    <pre style={preStyle()}>{meetingNotesResult ? JSON.stringify(meetingNotesResult, null, 2) : 'not run yet'}</pre>
                </div>
            </div>
        </div>
    );
}

// A plain heading + body block, reused for every Help section so the whole
// tab reads as one consistent reference rather than a wall of text.
function HelpSection({ title, children }) {
    return (
        <div style={col(6)}>
            <Heading size="small">{title}</Heading>
            <div style={{ ...subtleText({ fontSize: 13 }), display: 'flex', flexDirection: 'column', gap: 8 }}>
                {children}
            </div>
        </div>
    );
}

// The full user guide, rendered natively inside the app - judges and users
// shouldn't have to leave Jira/Confluence to find out how a feature works,
// and this never depends on an external link staying reachable.
function HelpTab() {
    return (
        <div style={col(20)}>
            <div style={col(4)}>
                <Heading size="small">Help</Heading>
                <span style={subtleText({ fontSize: 13 })}>
                    Every tab explained, plus what to check if something doesn&apos;t behave the way
                    you expect.
                </span>
            </div>

            <HelpSection title="Before you start">
                <p style={{ margin: 0 }}>
                    Gina needs to be installed on both <strong>Jira</strong> and <strong>Confluence</strong> on
                    the same site - she reads Confluence content for context and tracks meeting notes
                    there. If only one is installed, anything that depends on the other will quietly
                    fail or come back empty.
                </p>
            </HelpSection>

            <HelpSection title="Get started tab">
                <p style={{ margin: 0 }}>
                    This is where you tell Gina what to watch. A two-minute guided tour auto-launches
                    the first time anyone opens the app (replayable any time via &quot;Replay the
                    tour&quot;), alongside a first-run checklist:
                </p>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                    <li><strong>Track a project</strong> - the one thing every other feature needs.</li>
                    <li><strong>Choose your meeting notes space</strong> - the Confluence space Gina scans for action items to turn into tasks.</li>
                    <li><strong>Try Gina</strong> - creates one real, self-cleaning sample issue so you can see the whole propose → approve → done loop without touching real work.</li>
                </ul>
                <p style={{ margin: 0 }}>
                    You can also pick which board to track for a project here, if it has more than
                    one - that&apos;s the board new issues land on when Gina creates them.
                </p>
            </HelpSection>

            <HelpSection title="Ask Gina (chat)">
                <p style={{ margin: 0 }}>
                    A tool-use chat, not a canned FAQ - every answer comes from a real read of Jira,
                    Confluence, or your connected repositories, never an invented summary.
                </p>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                    <li><strong>Status and risk</strong> - &quot;How&apos;s the MOBL project going?&quot;, &quot;What&apos;s at risk in MOBL?&quot;</li>
                    <li><strong>Sprint health and forecasts</strong> - completion pace and backlog projections, always phrased as &quot;if this pace holds,&quot; never a guarantee.</li>
                    <li><strong>Search Confluence</strong> - ask about anything written down in a tracked space.</li>
                    <li><strong>Take action</strong> - ask it to create a task, comment, reassign, or transition an issue. Nothing writes directly - it proposes the action into the Approval queue, with a link straight there.</li>
                    <li><strong>Attach a document</strong> - the paperclip icon accepts .txt, .md, .pdf and .docx as extra context for that question.</li>
                    <li><strong>Voice</strong> - the mic button for input, &quot;Read aloud&quot; under any reply for output.</li>
                </ul>
            </HelpSection>

            <HelpSection title="Overview tab">
                <p style={{ margin: 0 }}>
                    A sourced snapshot of the selected project: status counts, delivery risks, and
                    recent activity, every figure traceable to when it was actually fetched. The
                    Activity section shows the last 7 days of everything Gina has done or proposed,
                    each row linking straight to the real issue, sprint, or page it touched.
                </p>
            </HelpSection>

            <HelpSection title="Analytics tab">
                <p style={{ margin: 0 }}>
                    Throughput and pace for the selected project - how fast issues move, how stale
                    open work is, and how often meeting notes or merged PRs actually drive a real
                    change. Same project selector as Overview and Ask Gina; all three stay in sync.
                </p>
            </HelpSection>

            <HelpSection title="VCS connections tab">
                <p style={{ margin: 0 }}>
                    One URL and one secret, shown at the top - this single connection works for
                    GitHub, GitLab, and Bitbucket Cloud alike. Gina figures out which platform sent a
                    webhook from its payload shape, so there&apos;s nothing to configure per provider.
                </p>
                <p style={{ margin: 0 }}>
                    Copy the URL, paste it into that repo&apos;s own webhook settings (exact steps per
                    platform are on the cards in that tab), leave the provider&apos;s own secret field
                    blank, and enable pull/merge-request and push events. From there: opening a PR
                    that references an issue key proposes moving it to In Progress; merging it
                    proposes moving it to Done - both still need approval. Rotating the secret
                    invalidates every URL already pasted in, so only do that if you suspect it&apos;s
                    leaked.
                </p>
            </HelpSection>

            <HelpSection title="Approval queue tab">
                <p style={{ margin: 0 }}>
                    Every write Gina wants to make - from chat, a meeting note, a webhook, or an
                    auto-escalation - waits here first, split into Needs review and Escalated.
                    Approving executes it immediately, with a link to where it landed, and logs it to
                    the Activity feed.
                </p>
            </HelpSection>

            <HelpSection title="Settings tab">
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                    <li><strong>Action levels</strong> - per action type, choose auto, propose (default), escalate, or refuse. Even &quot;auto&quot; still re-checks evidence, protected scope and reversibility first.</li>
                    <li><strong>Protected scope</strong> - issue keys, labels, or components Gina should never touch automatically, regardless of action level.</li>
                    <li><strong>Shadow mode</strong> - logs what Gina would do without doing it, useful for trialling a more permissive setup first.</li>
                    <li><strong>Export audit log</strong> - downloads a CSV of everything logged for the selected project.</li>
                </ul>
            </HelpSection>

            <HelpSection title="Developer tools tab">
                <p style={{ margin: 0 }}>
                    Raw diagnostic spikes used while building Gina - only visible in a development
                    environment, hidden automatically in production.
                </p>
            </HelpSection>

            <HelpSection title="Troubleshooting">
                <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <li><strong>No projects show up in a dropdown.</strong> Gina couldn&apos;t list your Jira projects - every picker falls back to a plain text field for the key in that case (e.g. MOBL).</li>
                    <li><strong>Read aloud sounds robotic instead of a real voice.</strong> That&apos;s the built-in fallback working as designed - it means the ElevenLabs path failed: the key may not be set for this environment, it may have errored (check <code>forge logs</code> for a <code>textToSpeech:</code> line with the reason), or a very long reply&apos;s synthesis took longer than Forge&apos;s 25-second function limit.</li>
                    <li><strong>Issues created by Gina aren&apos;t landing on the board.</strong> Confirm a board is tracked for that project on the Get started tab - without one, new issues land in the backlog instead of the active sprint.</li>
                    <li><strong>A webhook isn&apos;t triggering anything.</strong> Confirm the URL pasted into the repo&apos;s settings matches the one currently shown exactly (rotating the secret changes it), and that pull/merge-request and push events are enabled.</li>
                    <li><strong>Approval queue items don&apos;t seem to go anywhere after approving.</strong> They do - every approval links to exactly where the change landed, also recorded in the Overview tab&apos;s Activity list. A Jira notification (bell/email) is separate from Gina&apos;s own - Jira&apos;s native scheme only fires for writes to an existing issue, which is why a brand-new issue Gina creates includes a mention comment specifically to get one too.</li>
                    <li><strong>Confluence content isn&apos;t showing up as context.</strong> Confirm Confluence is installed alongside Jira on the same site, and a meeting notes space is chosen on the Get started tab.</li>
                    <li><strong>A document you uploaded didn&apos;t produce the task/answer you expected.</strong> If it names a project key that doesn&apos;t exist or has a typo, Gina passes it through as given and Jira correctly rejects it - re-check the key in the document itself.</li>
                </ul>
            </HelpSection>
        </div>
    );
}

function App() {
    const [echoResult, setEchoResult] = useState(null);
    const [devResult, setDevResult] = useState(null);
    const [issueKey, setIssueKey] = useState('PLAT-4148');
    const [pageResult, setPageResult] = useState(null);
    const [pageId, setPageId] = useState('3309573');
    const [llmResult, setLlmResult] = useState(null);
    const [actionsResult, setActionsResult] = useState(null);
    const [executorResult, setExecutorResult] = useState(null);
    const [queue, setQueue] = useState(null);
    const [queueActionMessage, setQueueActionMessage] = useState('');
    const [meetingNotesResult, setMeetingNotesResult] = useState(null);
    const [statusProjectKey, setStatusProjectKey] = useState('MOBL');
    const [availableProjects, setAvailableProjects] = useState(null);
    const [projectsError, setProjectsError] = useState('');
    const [statusLoading, setStatusLoading] = useState(false);
    const [homeStatus, setHomeStatus] = useState(null);
    const [activity, setActivity] = useState(null);
    const [activityLoading, setActivityLoading] = useState(true);
    const [webhookInfo, setWebhookInfo] = useState(null);
    const [rotating, setRotating] = useState(false);
    const [selectedTab, setSelectedTab] = useState(0);
    const [tourActive, setTourActive] = useState(false);
    const [tourStep, setTourStep] = useState(0);
    const [isProduction, setIsProduction] = useState(false);

    const loadQueue = () => invoke('getPendingActions').then(setQueue);
    const loadActivity = () => { setActivityLoading(true); return invoke('getActivity').then((r) => { setActivity(r); setActivityLoading(false); }); };
    const loadStatus = () => { setStatusLoading(true); return invoke('getGinaHomeStatus', { projectKey: statusProjectKey }).then((r) => { setHomeStatus(r); setStatusLoading(false); }); };
    const loadWebhookInfo = () => invoke('getVcsWebhookInfo').then(setWebhookInfo);

    useEffect(() => {
        loadQueue();
        loadActivity();
        loadWebhookInfo();
        invoke('getEnvironmentType').then((r) => setIsProduction(r.environmentType === 'PRODUCTION'));
        invoke('listJiraProjects')
            .then((r) => {
                setAvailableProjects(r.projects);
                if (r.projects?.length > 0) {
                    setStatusProjectKey((prev) => (r.projects.some((p) => p.key === prev) ? prev : r.projects[0].key));
                }
            })
            .catch((e) => setProjectsError(e?.message ?? String(e)));
        // Auto-launch the guided tour on a brand-new install - the best way to
        // show a just-downloaded customer how the app works is in context,
        // anchored to the real tabs, the first time they open it; not a wall
        // of text they have to read before touching anything.
        invoke('getFirstRunState').then((state) => {
            if (!state.tutorialSeen) {
                startTour();
            }
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Reloads project status whenever the shared project selector changes -
    // used by the header picker, Overview's own, and (by extension) the
    // same key Analytics and Ask Gina read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { loadStatus(); }, [statusProjectKey]);

    function startTour() {
        setTourStep(0);
        setSelectedTab(TOUR_STEPS[0].tab);
        setTourActive(true);
    }

    function tourGoTo(step) {
        setTourStep(step);
        setSelectedTab(TOUR_STEPS[step].tab);
    }

    function finishTour() {
        setTourActive(false);
        invoke('setTutorialSeen', { seen: true });
    }

    function decide(item, decision) {
        const { actionId } = item;
        const { actionType, target } = item.entry;
        if (decision !== 'approve') {
            invoke('rejectQueuedAction', { actionId }).then(() => {
                setQueueActionMessage(`Rejected: ${actionType} on ${target.kind} ${target.id}.`);
                loadQueue();
            });
            return;
        }
        invoke('approveQueuedAction', { actionId }).then((response) => {
            const result = response?.result?.result ?? {};
            let detail = '';
            if (actionType === 'createIssue') {
                detail = result.sprintName
                    ? ` - added to the active sprint "${result.sprintName}"`
                    : ' - added to the backlog (no active sprint)';
            } else if (actionType === 'createSprint' && result.name) {
                detail = ` - sprint "${result.name}"`;
            }
            const link = activityLinkFor({ actionType, target, input: item.entry.input, inverse: result });
            const where = link
                ? <button onClick={() => router.open(link.path)} style={linkButtonStyle()}>{link.label}</button>
                : `${target.kind} ${target.id}`;
            setQueueActionMessage(<>Approved: {actionType} on {where}{detail}.</>);
            loadQueue();
            loadActivity();
        });
    }

    function rotateSecret() {
        setRotating(true);
        invoke('rotateVcsWebhookSecret').then((r) => { setWebhookInfo(r); setRotating(false); });
    }

    return (
        <div style={{ padding: 24, maxWidth: 960, margin: '0 auto' }}>
            <div style={col(24)}>
                <AppHeading onOpenHelp={() => setSelectedTab(7)} />
                <div style={{ ...row(8), alignSelf: 'flex-start' }}>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>Project:</span>
                    <ProjectSelect
                        projectKey={statusProjectKey}
                        setProjectKey={setStatusProjectKey}
                        availableProjects={availableProjects}
                        projectsError={projectsError}
                    />
                </div>
                <NotificationsBanner activity={activity} />
                <Tabs id="gina-home-tabs" selected={selectedTab} onChange={setSelectedTab}>
                    <TabList>
                        <Tab>Ask Gina</Tab>
                        <Tab>Get started</Tab>
                        <Tab>Overview</Tab>
                        <Tab>Analytics</Tab>
                        <Tab>VCS connections</Tab>
                        <Tab>Approval queue{queue ? ` (${queue.propose.length + queue.escalate.length})` : ''}</Tab>
                        <Tab>Settings</Tab>
                        <Tab>Help</Tab>
                        {!isProduction && <Tab>Developer tools</Tab>}
                    </TabList>
                    <TabPanel>
                        <div style={{ paddingTop: 16 }}>
                            <ChatTab
                                currentProjectKey={statusProjectKey}
                                onViewApprovalQueue={() => setSelectedTab(5)}
                                onProposalsMade={loadQueue}
                            />
                        </div>
                    </TabPanel>
                    <TabPanel>
                        <div style={{ paddingTop: 16 }}>
                            <GetStartedTab onStartTour={startTour} onViewVcsConnections={() => setSelectedTab(4)} />
                        </div>
                    </TabPanel>
                    <TabPanel>
                        <div style={{ paddingTop: 16 }}>
                            <OverviewTab
                                statusProjectKey={statusProjectKey}
                                setStatusProjectKey={setStatusProjectKey}
                                availableProjects={availableProjects}
                                projectsError={projectsError}
                                loadStatus={loadStatus}
                                statusLoading={statusLoading}
                                homeStatus={homeStatus}
                                activity={activity}
                                activityLoading={activityLoading}
                            />
                        </div>
                    </TabPanel>
                    <TabPanel>
                        <div style={{ paddingTop: 16 }}>
                            <AnalyticsTab
                                projectKey={statusProjectKey}
                                setProjectKey={setStatusProjectKey}
                                availableProjects={availableProjects}
                                projectsError={projectsError}
                                onProposalsMade={loadQueue}
                            />
                        </div>
                    </TabPanel>
                    <TabPanel>
                        <div style={{ paddingTop: 16 }}>
                            <VcsTab webhookInfo={webhookInfo} rotateSecret={rotateSecret} rotating={rotating} />
                        </div>
                    </TabPanel>
                    <TabPanel>
                        <div style={{ paddingTop: 16 }}>
                            <QueueTab queue={queue} queueActionMessage={queueActionMessage} decide={decide} />
                        </div>
                    </TabPanel>
                    <TabPanel>
                        <div style={{ paddingTop: 16 }}>
                            <SettingsTab />
                        </div>
                    </TabPanel>
                    <TabPanel>
                        <div style={{ paddingTop: 16 }}>
                            <HelpTab />
                        </div>
                    </TabPanel>
                    {!isProduction && (
                        <TabPanel>
                            <div style={{ paddingTop: 16 }}>
                                <DevToolsTab
                                    issueKey={issueKey} setIssueKey={setIssueKey}
                                    echoResult={echoResult} devResult={devResult}
                                    runGraphEcho={() => invoke('graphEcho').then(setEchoResult)}
                                    runDevArtifacts={() => invoke('graphDevArtifacts', { issueKey }).then(setDevResult)}
                                    pageId={pageId} setPageId={setPageId} pageResult={pageResult}
                                    runPageSpike={() => invoke('pageSpike', { pageId }).then(setPageResult)}
                                    llmResult={llmResult}
                                    runLlmSpike={() => invoke('llmSpike').then(setLlmResult)}
                                    actionsResult={actionsResult}
                                    runActionsSpike={() => invoke('actionsSpike').then(setActionsResult)}
                                    executorResult={executorResult}
                                    runExecutorSpike={() => invoke('executorSpike').then(setExecutorResult)}
                                    runQueueSeedSpike={() => invoke('queueSeedSpike').then(() => { setQueueActionMessage('Seeded'); loadQueue(); })}
                                    meetingNotesResult={meetingNotesResult}
                                    runMeetingNotesSpike={() => invoke('meetingNotesSetupSpike').then((r) => { setMeetingNotesResult(r); loadQueue(); })}
                                />
                            </div>
                        </TabPanel>
                    )}
                </Tabs>
            </div>
            {tourActive && (
                <Tour
                    step={tourStep}
                    onNext={() => tourGoTo(Math.min(tourStep + 1, TOUR_STEPS.length - 1))}
                    onPrev={() => tourGoTo(Math.max(tourStep - 1, 0))}
                    onSkip={finishTour}
                    onDone={finishTour}
                />
            )}
        </div>
    );
}

export default App;
