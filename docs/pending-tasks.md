# Pending tasks — resume point

Written as a handoff so anyone picking this up fresh (no prior context) can continue
exactly where this left off, without re-deriving anything already settled.

**Read first, in this order:** `docs/status.md` (what's built and why), `docs/spikes.md`
(every spike's real, verified result). This file is just the "what's next" punch list —
those two are the source of truth for "why things are the way they are."

## Environment facts you'll need

- Dev site: `one-atlas-y5g8u.atlassian.net` (Jira + Confluence + Rovo). Logged in via
  `forge login` already; `forge whoami` confirms.
- App id: `19b2ebd0-969b-47fa-a1a4-4dd28438beca`, Developer Space `watchtower`
  (`23d727f4-7d42-4a5e-acf8-b58250fe3414`).
- Current deployed version: development environment, v10.4.0 (analytics forecasting +
  team-contribution additions, no manifest change, clean minor bump); also packaged to
  the **production** environment on request, v2.0.0 (production has its own separate
  version track from development) - not yet installed on any site, confirmed via
  `forge install list` (only the development environment is installed, on the existing
  dev site). Installing the production build onto a real site is a separate, not-yet-
  requested step. (Minor bumps auto-apply on deploy;
  **major version bumps need `forge deploy --approve MAJOR_VERSION_RULE` *and* a
  separate `forge install --upgrade` afterward** — a major bump silently does nothing
  visible until you run the upgrade install; this bit us once, see spike S7. Hit it
  again for real in Phase 2.1: adding `write:jira-work`/`write:page:confluence`
  scopes forced v6.0.0 and the upgrade install. A brand-new **static** web trigger,
  by contrast, is only a minor bump — confirmed in practice adding Phase 4.5's VCS
  webhook, v7.1.0 → v7.2.0, no approval flag needed. Adding frontend-only npm
  dependencies for the Phase 7 UI polish and redeploying the same files again after
  fixing the primitives/layout issue stayed at v7.3.0 then a same-version v7.4.0
  redeploy — no manifest change, no version bump concern at all for Custom UI
  frontend-only work. The first-run checklist/tutorial work (new `store/onboarding.ts`
  module, new resolvers, no new scopes/modules) was likewise just a minor bump,
  v7.4.0 → v7.5.0. The "Ask Gina" chat tab (new `skills/chat/respond.ts`, one new
  resolver, using `@forge/llm`'s tool-calling - already part of the declared `llm`
  module, no new scope) was v7.5.0 → v7.6.0, then a same-version-class v7.7.0 for
  the markdown-to-plain-prose system-prompt fix found during live verification. The
  guided-tour/visual-design pass plus the chat's new ambient-context/list_pending_
  approvals tool (frontend-only plus already-existing functions, no new scope) was
  v7.7.0 → v7.8.0. Sprint health's five new read scopes (`read:board-scope:jira-
  software`/`read:project:jira`/`read:sprint:jira-software`/`read:issue-details:jira`/
  `read:jql:jira`) forced v8.0.0 - **correction to the "only write scopes force a
  major bump" claim above: confirmed in practice that ANY scope change, read or
  write, forces a major bump and needs `forge install --upgrade` after**). Sprint
  creation's two new write/delete sprint scopes forced v8.0.0 → v9.0.0 the same way;
  the logo/advanced-analytics frontend-only follow-up then redeployed clean at
  v9.0.0 → v9.1.0 with no manifest change. The Settings tab (new resolvers only,
  no new scopes) redeployed the same way, v9.1.0 → v9.2.0. The pagination fix,
  extra analytics, easier onboarding and chat/voice UI redesign (no new scopes,
  no manifest change at all) redeployed clean again, v9.2.0 → v9.3.0. The three new
  chat tools (propose_create_sprint/propose_create_task/propose_task_update)
  redeployed the same way, v9.3.0 → v9.4.0. Found a real bug in the same round:
  `@atlaskit/button`'s Button crashes the whole Custom UI (blank page) when given
  `iconBefore` with no children - fixed with a plain native `<button>` instead,
  redeployed as v9.4.0 → v9.5.0. A natural-voice auto-pick for TTS (scores
  available speechSynthesis voices, prefers "Natural"/"Neural"/"Premium"/
  "Enhanced"/known-good names) plus a Voice dropdown redeployed the same way,
  v9.5.0 → v9.6.0. Real neural TTS (ElevenLabs, `skills/chat/tts.ts`) is this app's
  **first and only external (non-Atlassian) egress** - one new
  `permissions.external.fetch.backend` entry (`api.elevenlabs.io`), a developer-
  confirmed tradeoff (same pattern as the earlier email/calendar decision - see
  docs/status.md). Forced a MAJOR bump on the egress-modification rule, v9.6.0 →
  v10.0.0, plus `forge install --upgrade`; two key-rotation redeploys (the first
  key was invalid, the second was a Key ID, not the secret value) and a ts-loader
  narrowing-quirk fix took it to v10.3.0.
- `forge eligibility --environment development --non-interactive` now reports
  **NOT** eligible for Runs on Atlassian as of v10.3.0 - "App is egressing data" -
  this is the one deliberate exception to this app's otherwise-maintained
  eligibility, confirmed and accepted by the developer for real neural TTS.
  Re-check after any further manifest change, the same way every prior phase did.
- **`@atlaskit/spotlight` and the deprecated `@atlaskit/onboarding` were evaluated
  and deliberately NOT used** for the guided tour - both depend on
  `@atlaskit/primitives` internally for their own dialog layout, the same
  Emotion-based package already confirmed broken inside this Custom UI iframe (see
  below). The tour is hand-built instead with plain fixed-position divs. Don't
  reach for either package for a future floating/positioned UI element without
  re-checking whether this still applies (a future Atlaskit release might migrate
  them off primitives).
- **`forge deploy` does not rebuild the Custom UI frontend.** It packages whatever is
  already in `static/main-custom-ui/build/`. After editing any `.jsx` file under
  `static/main-custom-ui/src/`, run `npm run build` inside `static/main-custom-ui/`
  *before* `forge deploy`, or the deployed UI silently stays stale (confirmed by
  hitting exactly this in Phase 2.1).
- Test fixtures already on the site: Jira issue `MOBL-58` ("Gina S5 spike test issue",
  Mobile Dev project), Jira issue `MOBL-19` ("Add Button for Click-through", also
  Mobile Dev), Jira issue `MOBL-59` ("Gina Phase 3.1 work-sync spike test issue" -
  has exactly one real, merged GitHub PR linked and nothing else; this is the issue
  that proved the Graph null-edge bug (see S2/S11 in docs/spikes.md) isn't caused by
  mixed synthetic+real links, so don't "clean up" its PR link thinking it'll fix
  anything), Confluence page id `3309573` ("2026-12-20 Meeting notes", 2 action
  items + 1 decision, in Joyce's personal space).
- Throwaway GitHub repo `prehistoricpancake/gina-graph-spike-test` (private, 4 merged
  PRs: 2 referencing MOBL-19 from spike S2, 1 referencing MOBL-59 from S11, 1
  referencing MOBL-58 from S12) — used via the "GitHub for Atlassian" Marketplace
  app. **Its PRs reliably sync into Jira's Development panel but the Teamwork
  Graph's `jiraWorkItemDevelopmentArtifacts` query always returns a
  `NullValueInNonNullableField` error for them** - a confirmed site/connector-level
  bug, not fixable by cleaner test data (see S2/S11). Don't spend time trying to
  "fix" this by creating yet another clean issue/PR; it won't help without a
  different VCS connector or an Atlassian support ticket. The site's real Bitbucket
  Cloud workspace is also connected to Jira (DVCS accounts) but is IP-allowlisted,
  so can't be browsed from this environment directly. **This repo also has a real,
  live webhook registered** (GitHub hook id `727708520`, pointed at the deployed
  `gina-vcs-webhook` trigger URL, subscribed to `pull_request` events) - this is
  spike S12's genuine, working, event-driven connection; don't delete it thinking
  it's stray config. GitLab/Bitbucket Cloud have no equivalent live test fixture yet
  - that's the main follow-up S12 leaves open.
- A throwaway draft agent ("Untitled Agent") exists in Rovo Studio from spike S9
  testing — harmless, unpublished, safe to ignore or delete.
- Local test runner: `npm test` (Jest + ts-jest, dev-only, not bundled by
  `forge deploy`).

## Current repo state (src/)

```
src/
  index.ts                      # template placeholder, unused
  gina-home.ts                  # Jira global page resolver — still has S1/S2/S4/S7 spike
                                 #   test endpoints (graphEcho, graphDevArtifacts,
                                 #   pageSpike, llmSpike), now demoted to the UI's
                                 #   "Developer tools" tab (Phase 7 UI polish) rather
                                 #   than removed - final removal is still pending,
                                 #   once the real UI no longer needs them for testing.
  gina-home-confluence.ts       # Confluence global page resolver (barely touched yet)
  events/router.ts              # Phase 1.1 event router: dedup, self-filter, re-fetch
  context/jira.ts               # Tier A as-app REST: getIssue(), listJiraProjects()
  context/confluence.ts         # Tier A as-app REST: getPage(), listConfluenceSpaces()
  store/kvsScan.ts               # scanByPrefix(): follows kvs's cursor to the end - every key-prefix scan goes through this now
  store/dedup.ts                # KVS-backed de-dup by (kind, id, version)
  store/settings.ts             # Phase 1.2: per-project settings (notes space, action levels, protected scope)
  store/actionLog.ts            # Phase 1.2: append-only action history, keyed by actionId
  store/snapshots.ts            # Phase 1.2: cached Graph results with a fetchedAt timestamp
  llm/wrapper.ts                # Phase 1.3 LLM wrapper: callLlm<T>(), retry + hard cap
  llm/types.ts                  # Phase 1.4: Finding/Source types, dropUnsourced()
  skills/meetingNotes/parse.ts  # Phase 4.3 seed: parseTasks/parseMentions/parseDecisions
  agents/actions.ts             # getIssueStatus(), runWorkSync() + extractAccountId()/extractCloudId() context helpers
  context/graph.ts              # Phase 3.1: Tier B as-user Graph helper, getDevelopmentArtifacts()
  skills/workSync/check.ts      # Phase 3.1: checkWorkSync() - evidence -> propose() through the real pipeline
  skills/status/projectStatus.ts # Phase 3.2: getProjectStatus() - Jira-only project status, sourced
  skills/deliveryRisk/check.ts   # Phase 3.3: getDeliveryRisks() - overdue/no-owner/stalled/blocked
  actions/types.ts              # Phase 2.1: the ActionType union
  actions/adf.ts                # Phase 2.1: toAdfDoc() for comment/description bodies
  actions/transitionIssue.ts    # Phase 2.1: execute()/invert() - transition issue
  actions/comment.ts            # Phase 2.1: execute()/invert() - add/delete comment
  actions/createIssue.ts        # Phase 2.1: execute()/invert() - create/delete issue
  actions/assign.ts             # Phase 2.1: execute()/invert() - assignee
  actions/setDueDate.ts         # Phase 2.1: execute()/invert() - due date
  actions/linkIssues.ts         # Phase 2.1: execute()/invert() - issue link
  actions/editPageSection.ts    # Phase 2.1: execute()/invert() - confluence page body
  actions/index.ts              # Phase 2.1/2.3: StoredAction/ProposedAction unions + executeAction()/invertAction() dispatch
  actions/executor.ts           # Phase 2.3: propose()/approve()/reject()/undo()/listPending() - the one write path
  gate/types.ts                  # Phase 2.2: GateOutcome (canonical), GateDecision, GateInput
  gate/signals.ts                # Phase 2.2: reversibilityOf()/blastRadiusOf()/evidenceStrengthOf()
  gate/outcome.ts                # Phase 2.2: decide() - the gate itself
  skills/meetingNotes/propose.ts # Phase 4.4: proposeMeetingNotesTasks() - notes -> createIssue/comment proposals
  skills/workSync/transitions.ts # Phase 4.5: DONE_STATUS_NAMES/findTransitionTo(), shared by check.ts and vcsWebhook.ts
  skills/workSync/webhookParse.ts # Phase 4.5: provider detection + GitHub/GitLab/Bitbucket payload normalization + issue-key extraction
  store/vcsWebhook.ts            # Phase 4.5: webhook shared-secret get-or-create/rotate (kvs.getSecret/setSecret)
  events/vcsWebhook.ts           # Phase 4.5: the static-webtrigger handler itself (gina-vcs-webhook-fn)
  store/onboarding.ts            # Phase 7.1/7.2: tracked projects, per-account tutorial-seen flag, per-account live sample-issue state
  skills/onboarding/tryGina.ts   # Phase 7.1: createSampleIssue()/cleanupSampleIssue() - direct actions/createIssue.ts calls, bypassing propose()/gate on purpose
  skills/chat/respond.ts         # Phase 7 (Ask Gina): the tool-use loop over @forge/llm's chat(), reusing agents/actions.ts's four functions as tools
  skills/chat/proposeFromContext.ts  # propose_create_sprint/propose_create_task/propose_task_update - uploaded/pasted context -> real propose()/gate pipeline
  skills/chat/tts.ts             # Real neural TTS via ElevenLabs - this app's one and only external (non-Atlassian) egress
  skills/analytics/sprint.ts     # Sprint health via the Jira Software Agile REST API - completion %, days remaining, plain at-risk rule
  skills/followUp/nudge.ts       # Follow-up nudges: @mention comment on overdue/stalled issues, through the real propose()/gate pipeline
  actions/createSprint.ts        # New action type: create a future sprint via the Jira Software Agile REST API; invert() only while still "future"
  skills/meetingNotes/proposeSprint.ts  # Literal "Sprint: <name>" task trigger -> propose creating that sprint, through the real propose()/gate pipeline
  # Phase 7.3: executor.ts now computes matchedProtectedScope + shadowMode itself; gina-home.ts gained
  # getProjectSettings/updateProjectSettings/exportAuditLog; actionLog.ts gained toAuditCsv()
```

`test/` now has 32 suites, 285 passing tests (sprint-forecast cases in `sprintHealth.test.ts`
and backlog-forecast/contributionByAssignee cases in `analyticsCompute.test.ts` are the newest;
`tts.test.ts` - mocks global `fetch`, the first test
in this repo to do so - before that; `proposeFromContext.test.ts` and propose_create_
sprint/propose_create_task/propose_task_update cases in `chatRespond.test.ts` just before that;
`kvsScan.test.ts`, `confluenceContext.test.ts`, listJiraProjects cases in `jiraContext.test.ts`,
and backlog/risk/type-breakdown cases in `analyticsCompute.test.ts` before that; added since
the chat tab shipped: analytics/
`sprintHealth.test.ts`, `followUpNudge.test.ts`, `proposeSprint.test.ts`, `auditCsv.test.ts`, plus
comment/chat additions for mentions, `chatRespond.test.ts` for ambient tracked-projects context
and `list_pending_approvals`, createSprint/dispatch cases in `actions.test.ts`, opened-PR cases in
`webhookParse.test.ts`/`vcsWebhook.test.ts`, progress-analytics cases in `analyticsCompute.test.ts`,
and protected-scope/shadow-mode cases in `executor.test.ts`).
Phase 1, Phase 2 (2.1-2.5), Phase 3 (3.1-3.4), Phase 4 (meeting notes), Phase 4.5 (VCS webhooks,
pulled forward), and Phase 7/7.1/7.2 (UI polish, first-run checklist, built-in tutorial, the
"Ask Gina" chat tab with STT/TTS/document upload, a hand-built guided tour, a consistent visual
identity, and proactive ambient-context answers, all pulled forward - see docs/status.md) are
all code-complete and deployed (v10.3.0) - **Runs-on-Atlassian-eligible, except for the one
deliberate ElevenLabs TTS egress** (see above). `skills/chat/
proposeFromContext.ts` adds propose_create_sprint/propose_create_task/propose_task_update as
chat tools, reusing the real propose()/gate pipeline with a new 'document' Source kind
(llm/types.ts) for uploaded/pasted context. `skills/chat/tts.ts` adds real neural TTS via
ElevenLabs, falling back to the browser's own voices if it's not configured or a request fails
(tried ElevenLabs-only for one pass, reverted back to this fallback - see docs/status.md's
"browser-voice fallback is back" entry).
`store/settings.ts`'s
`ActionLevel` is re-exported from `gate/types.ts`'s `GateOutcome` (one canonical definition
instead of two copies of the same union).

**Teamwork Graph is as-user only - confirmed, not assumed.** `requestTeamworkGraph`
has no as-app access at all, and a `scheduledTrigger` runs with no user context, so
there is no way to check Graph-based code status from an unattended background job
on this platform. Any future skill that needs Graph evidence must be triggered by a
live user action (Rovo chat, an MCP tool call, a Gina-home button) - see S11 in
docs/spikes.md and `src/context/graph.ts`.

**A real Graph platform bug blocks the work-sync success path on this dev site.**
`jiraWorkItemDevelopmentArtifacts` returns `NullValueInNonNullableField` for every PR
synced via this site's "GitHub for Atlassian" connection, even on MOBL-59, an issue
created specifically to rule out mixed link types as the cause (it has only one real
PR and nothing else). `src/context/graph.ts` and `src/skills/workSync/check.ts`
already handle this correctly (report "no code data connected" rather than "no PR"),
and that handling is what's verified live - not the merged-PR-found success branch.
Don't burn time trying to fix this with more test issues/PRs; it needs a different
VCS connector or an Atlassian support ticket. See S2's updated decision in
docs/spikes.md for the full history.

Important design note if you touch `src/actions/*.ts`: every module now does two
kinds of staleness check, not just the Phase 2.1 "read before write for the inverse."
**Forward** (optional, caller-supplied `expected...` field on the input) refuses the
write if current state no longer matches what the proposal assumed.  **Backward**
(always performed) refuses undo if current state no longer matches what the forward
write actually set. See `docs/status.md`'s Phase 2.3 section for the exact field on
each module before changing any of them - it's easy to accidentally drop one of
these checks while "simplifying" what looks like redundant reads.

Temporary debug buttons in `gina-home.ts`/`App.jsx` (all removed together in Phase 7):
"Action pipeline smoke test (Phase 2.1)", "Executor smoke test (Phase 2.3)", "Queue
seed smoke test (Phase 2.4)". The real (non-debug, keep past Phase 7) additions are
the "Status" and "Activity" sections (Phase 3.4: `getGinaHomeStatus`/`getActivity`),
the "Approval queue" section (Phase 2.4: `getPendingActions`/`approveQueuedAction`/
`rejectQueuedAction`/`undoExecutedAction`).

## Immediate next steps (developer's explicit order, as of 2026-12-20)

The developer gave a series of explicit, ordered instructions after Phase 3's demo
checkpoint, overriding work.md's own phase order for now:

1. **Done**: real GitHub/GitLab/Bitbucket VCS connections (Phase 4.5, pulled
   forward - see docs/status.md and spike S12). GitHub is live-verified end to end
   (a real merge autonomously proposed a status correction, zero chat). GitLab and
   Bitbucket Cloud parsing is code-complete and unit-tested but **not yet verified
   against a real webhook from either** - the next person touching this area should
   register a GitLab/Bitbucket Cloud test repo's webhook at the same URL
   (`getVcsWebhookInfo` in Gina home) and repeat the GitHub verification (push a
   commit/merge an MR or PR referencing a real issue key, confirm via `forge logs`
   and the Activity feed) before relying on either for a demo.
2. **Done**: UI polish (Phase 7's visual design, pulled forward - see docs/status.md).
   `static/main-custom-ui/src/gina-home/App.jsx` now uses real Atlaskit components
   (`@atlaskit/tabs`/`lozenge`/`badge`/`section-message`/`empty-state`/`spinner`/
   `textfield`/`button`/`heading`) across tabs, with `view.theme.enable()` wired so
   it matches the host's light/dark theme. **Important finding for any future UI
   work here**: `@atlaskit/primitives` (`Box`/`Inline`/`Stack`/`Text`) is
   Emotion-based and its runtime `css` prop silently fails to apply inside Forge's
   Custom UI iframe (no console error) - confirmed live, not assumed. Don't use it
   for layout; use plain `div`/`span` elements with inline `style` objects instead
   (`token()` calls inside a plain `style` object work fine - only the
   Emotion-driven primitives package is broken). See docs/status.md's "Phase 7
   (pulled forward)" section for the full detail of how this was diagnosed.
3. **Done**: the Claude-vs-Hugging-Face decision is recorded (kept Claude) - see
   the "Decision: Claude stays the LLM" section in docs/status.md. Don't revisit
   this without the developer raising it again.
4. **Done**: first-run checklist and built-in tutorial (work.md Phase 7.1/7.2,
   pulled forward - see docs/status.md's "Phase 7.1/7.2 (pulled forward)"
   section). A new, default-selected "Get started" tab has a dismissible/
   replayable tutorial (four cards explaining the Overview/VCS-connections/
   Approval-queue tabs, plus copyable sample Ask Rovo chat questions - the "reset
   button" from work.md 7.2 is the "Replay tutorial" link) and the checklist
   itself (track a project, choose a notes space, confirm permissions - always
   shown done, since Forge gates scopes at install time and there's nothing
   further to confirm at this layer - and "Try Gina," a real self-cleaning sample
   issue). Verified live end to end, including confirming via a direct
   `/browse/<key>` navigation that a created sample issue was genuinely deleted
   after "Clean up," not just hidden in the UI. Also addressed in the same pass:
   "the developer tools section is not complete" (visual-consistency gap, not a
   functional one - every spike section there now uses the same bordered-card
   styling and a shared `preStyle()` for result blocks as the rest of the app) and
   "remember this is an agent" (the landing header, shown above every tab, now
   leads with four concrete bullet points on what Gina actually does
   autonomously, not a plain dashboard title).
   - **Still open from this pass**: `@atlaskit/onboarding` (spotlight/tooltip
     components anchored to specific UI elements) was considered but not used -
     the built tutorial is a plain card grid instead, which was faster to get
     right given the primitives/Emotion issue found during the UI-polish pass
     (no appetite to risk a second unverified Atlaskit package the same session).
     A future pass could evaluate `@atlaskit/onboarding` for a more guided,
     spotlight-style walkthrough if the card-grid approach proves insufficient.
   - **Still open**: no real design review of spacing/density/responsiveness at
     narrow widths across any of the tabs - everything so far is a first
     reasonable pass with Atlaskit components, not a polished final design.
5. **Done**: an in-page "Ask Gina" chat tab, now the default-selected first tab, with
   speech-to-text, text-to-speech and plain-text/Markdown document upload (see
   docs/status.md's "Ask Gina" section). Built on a real tool-use loop over
   `@forge/llm`'s `chat()` (already used by `llm/wrapper.ts`, tool-calling just
   not previously exercised), reusing the exact same four functions already
   exposed to the Rovo agent (`agents/actions.ts`) as tools - this is a second
   front door onto the same capability, not a new write surface. Verified live:
   asked real project-status and delivery-risk questions and got real, detailed,
   correct answers matching what Phase 3.2/3.3 already verified through Ask Rovo.
   - **Still open**: a real microphone-in/audio-out round trip for STT/TTS
     hasn't been exercised (not something browser automation can confirm) -
     only that the controls render and the underlying Web APIs are
     feature-detected correctly. Document upload now also parses PDF
     (`pdfjs-dist`) and `.docx` (`mammoth`) client-side, via the new
     `documentParse.js` - see docs/status.md's "Richer document upload"
     entry - but, same as STT/TTS, a real file-picker round trip for either
     format hasn't been independently exercised yet (cross-origin iframe
     blocks browser automation from driving the native picker). Conversation
     history is kept in React state only - it does not persist across a page
     reload.
   - **Explicitly considered and rejected**: routing chat through
     `@forge/bridge`'s `rovo.open()` to reuse the Rovo sidebar agent directly.
     Would have been far less code, but control leaves the app once called -
     no way to read the response back, which rules out both TTS and document
     context. Keep this in mind if a future "why not just reuse Rovo" question
     comes up - it was tried in reasoning, not silently skipped.
6. **Done**: visual design pass, a guided onboarding tour, and more autonomous
   (ambient-context) chat answers - see docs/status.md's "Phase 7 (pulled forward,
   again)" section. Installed and used Anthropic's `frontend-design` skill
   (`npx skills add https://github.com/anthropics/skills --skill frontend-design`,
   now at `.agents/skills/frontend-design/`) to plan a deliberate design pass:
   one consistent teal `GinaMark` identity accent, and replacing the uniform
   "everything is an identical bordered card" pattern with layouts that match
   the content's real structure (a connected stat strip, divided lists,
   divided diagnostic sections - bordered cards kept only for genuinely
   distinct, actionable items like checklist steps and queue entries). The
   static tutorial card grid was replaced with a hand-built, anchored guided
   tour that drives the real tab selection as it advances - the answer to "what's
   the best way to show how an app works once downloaded": in context, one real
   tab at a time, auto-launched on first open, replayable via "Take the tour."
   `skills/chat/respond.ts` now injects the tracked-projects list as ambient
   system-prompt context and is told to proactively check delivery risks and
   pending approvals for an open-ended question - verified live: an unprompted
   "How's the MOBL project going?" got back status, risks, *and* the real
   pending-approval count unasked.
   - **Still open**: no real microphone-in/audio-out round trip independently
     verified in this session (text-to-speech has been confirmed working by
     the developer directly); conversation history still doesn't persist
     across a reload; document upload is still plain-text/Markdown only.

**3.5 (screen capture for the demo video) was not attempted** - work.md 8.6 calls for
a video under 5 minutes, which needs a human's judgment about framing, narration and
editing. The hero story itself is ready to show: project status, delivery risks, the
work-sync propose/gate/queue/undo flow, meeting notes to tasks, and now a live,
autonomous GitHub-merge reaction all work live on this dev site (see docs/status.md's
Phase 3/4/4.5 sections for exactly what to click through). Flag this to the
developer rather than attempting it autonomously.

## Next: Phase 5 onward — control plane, depth skills, remaining first-run/release items

- **Phase 5 — control plane for agents**: 5.1 is already ~70% done (`gina-mcp`
  exposes four tools now, not the five work.md names -
  `get_work_context`/`get_project_status`/`claim_work`/`report_progress`/
  `propose_update`/`request_human` - map our existing actions onto that exact
  vocabulary or add the missing ones, e.g. `request_human` could just be "propose
  with escalate forced"). 5.2 outcome reporting is already implicit in `propose()`'s
  return shape (`applied`≈executed, `queued`≈propose/escalate, `refused`≈refuse) -
  may just need renaming/wrapping to match work.md's exact vocabulary. 5.3 flagging
  unreviewed agent edits and 5.4 earned autonomy are both fully unbuilt.
- **Phase 6 — depth skills**: done-with-evidence, requirements traceability, triage/
  preflight/post-incident, commitments ledger/people risk/forecast ranges, in that
  priority order, "stop when time ends" per work.md's own instruction.
- **Phase 7 — first-run, tutorial, settings**: 7.1 (first-run checklist) and 7.2
  (built-in tutorial) are now done, pulled forward - see the "Immediate next
  steps" item 4 above and docs/status.md. The UI's visual design (also originally
  scoped here) is done too. What's left: removing the spike debug buttons in
  `gina-home.ts`/`App.jsx` entirely once the real UI no longer needs them for
  testing (they're demoted to a "Developer tools" tab, not deleted yet); 7.3's
  settings UI - protected scope and action-level settings (the data model already
  exists in `store/settings.ts`, no UI to edit it yet), shadow mode, audit export;
  7.4's admin pages (permissions explained in plain words, uninstall/data-deletion
  behaviour documented).
- **Scheduled analytics report (new, not yet built)**: developer asked whether Gina
  sends an automatic report on a timeframe - answer was no, only the hourly
  meeting-notes scan exists today. Developer chose delivery via an auto-updated
  Confluence page (not a mention-comment) when asked. Needs: a new scheduled
  trigger (or reuse of the existing hourly one, gated to a longer interval), a
  resolver that renders `getProjectAnalytics()`/`getSprintHealth()` into a
  Confluence page body via `requestConfluence`, and a decision on cadence
  (weekly was implied but not confirmed) and which page gets updated (new page
  per run vs. one page updated in place - updating in place is almost certainly
  right, same page every time, so judges/stakeholders bookmark one link).
- **Phase 8 — quality and release**: 8.1 eval set, 8.2 limits/batching (both
  `listPendingActions()`/`listRecentActivity()`/`searchIssues()` are single-page only
  right now - flagged inline at each), 8.3 security pass, 8.4 automated release
  pipeline, 8.5 demo site seeding, 8.6 submission pack (video, judge instructions,
  Marketplace listing). A first draft of 8.6's video script now exists
  (`docs/demo-video-script.md`, timed at 4:30, grounded in docs/status.md's
  confirmed-working list) - not yet recorded. The full submission package (text
  description, tech-requirement explanation, judge instructions, bonus write-ups,
  and the developer's own remaining action items) is drafted in
  `docs/submission.md`, against the real `rules.md` (submission deadline
  Dec 22, 2026 12:00pm Pacific). **8.4's production deploy and 8.6's public Marketplace
  listing are the kind of hard-to-reverse, externally-visible actions that need the
  developer's explicit go-ahead before doing, not something to do autonomously even
  if asked to "complete the project."**

## Known open items / platform quirks to remember

- Graph's `jiraWorkItemDevelopmentArtifacts` query can return null edges when an issue
  mixes real VCS links with legacy synthetic ones — always code defensively against
  partial/null Graph data (see spike S2).
- A **Forge-native** Bitbucket `trigger` module can't be used in this app (Forge
  rejects mixing Bitbucket workspace scopes with Jira/Confluence site scopes - see
  spike S6). This is now worked around, not a dead end: Phase 4.5 / spike S12 added
  a generic `webtrigger` that Bitbucket Cloud's own repo webhook settings can point
  at directly, using zero Forge Bitbucket scopes - same mechanism GitHub/GitLab use,
  confirmed live for GitHub, not yet for Bitbucket Cloud specifically (see above).
- `/rest/dev-status/1.0/` is unusable from a Forge resolver (permanent consent loop,
  see spike S10/S2).
- Most manifest changes that add a brand-new module type are a major version bump
  and need the `forge install --upgrade` step (see above and spike S7) - confirmed
  exception: a brand-new **static** `webtrigger` is only a minor bump (see spike
  S12, confirmed in practice at v7.1.0 → v7.2.0, no `--approve` flag needed).
