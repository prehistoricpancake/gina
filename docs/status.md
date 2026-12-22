# Status

## Phase 0.1 — hello world scaffold

Done:

- App registered with `forge create` (Developer Space: watchtower, id `23d727f4-7d42-4a5e-acf8-b58250fe3414`), using the `blank` template rather than a single preset, because the full plan needs many modules across Jira, Confluence and Rovo — no single preset covers that.
- Added two Custom UI global page modules: `jira:globalPage` (key `gina-home`) and `confluence:globalPage` (key `gina-home-confluence`), each with its own generated frontend under `static/main-custom-ui/src/`. Chose this over the newer `global:fullPage` module because that module is currently Preview/non-GA and Atlassian's reference doc doesn't confirm it shows up in both products' navigation.
- Backend handler files (`src/index.ts`, `src/gina-home.ts`, `src/gina-home-confluence.ts`) renamed from `.js` to `.ts` — `forge lint` accepts this with no config changes, so the app is TypeScript-first as `work.md` rule 7 asks.
- `docs/`, `test/fixtures/` created. `.gitignore` extended to exclude `static/*/build/` (Vite build output, regenerated on deploy).
- Replaced the template's generated `AGENTS.md`: the original told agents to use UI Kit only and a fixed preset list, which conflicts with the actual plan (Custom UI, composed blank app). It now just points at `work.md` and the blueprint doc.

Known divergence from `work.md`'s repository layout: that layout shows a single `ui/` folder. Forge's Custom UI convention instead splits frontend code into `static/<resource>/src/` (one entry per module) and keeps only backend resolver glue in `src/`. Backend skill/gate/action code will still live under `src/` as planned (`src/events/`, `src/skills/`, etc.); there will be two small frontend entry points (`static/main-custom-ui/src/gina-home/`, `.../gina-home-confluence/`) that should share components rather than duplicate them once the real UI is built (Phase 3.4 / Phase 7).

Deployed to `development` and installed on the dev site (one-atlas-y5g8u.atlassian.net), both Jira and Confluence. `forge eligibility` confirms Runs on Atlassian eligibility. Confirmed by hand in the browser: the Jira global page renders "Hello world!" and the Confluence global page renders "Hello, world!".

Phase 0.1 is done.

## Phase 0.2 — spikes (all S1-S10 done)

- S1 (Graph access): **pass**. The app reaches the Teamwork Graph as the user with the scopes `read:graph:issue:jira`, `read:graph:pull-request:external`, `read:graph:repository:external`. Two undocumented gotchas found by running it: a query needs a named operation (`company_operation` shape, e.g. `query gina_echo { ... }`), and the curated connection shape is `edges { node { ... } }`, not `nodes { ... }`.
- S2 (Graph content): **qualified pass, with a platform bug found**. Connected the site's real Bitbucket Cloud workspace to Jira, then (since that workspace is IP-allowlisted and blocked this environment's browser) created a throwaway GitHub repo (`prehistoricpancake/gina-graph-spike-test`) with two merged PRs referencing a real issue (MOBL-19), and connected it via the "GitHub for Atlassian" Marketplace app. The Graph now returns 8 edges for that issue (proof real sync is happening) but every edge's `node` is null, which breaks the GraphQL response (`NullValueInNonNullableField`). Likely cause: the curated query tries to resolve the issue's pre-existing synthetic "is deployed by ITOnnn" linked-work-items as development artifacts too, and can't. **Production code must treat a Graph response defensively: read `data` even when `errors` is present, and never assume a null edge means "nothing exists."**
- S3 (Confluence page events): **pass**. `avi:confluence:created:page` and `avi:confluence:updated:page` both fire and resolve cleanly, confirmed live.
- S4 (Page reading, mentions, tasks): **pass**. Real storage-format shapes for tasks (`<ac:task-list>`/`<ac:task>`) and mentions (`<ac:link><ri:user ri:account-id="...">`) confirmed empirically; `src/skills/meetingNotes/parse.ts` parses both plus a best-effort decision parser (ADF-extension macro, different shape).
- S5 (Jira events): **pass**. Both `avi:jira:created:issue` and `avi:jira:updated:issue` fire for one new issue, confirmed live.
- S6 (Bitbucket events): **documented gap**. Forge hard-rejects a manifest mixing Bitbucket workspace scopes with Jira/Confluence site scopes (`MANIFEST_INVALID_RULE`). No real-time Bitbucket PR webhooks are possible in this single app; code status for VCS-linked work relies on the Graph (S1/S2) instead, with a scheduled poll fallback still to build.
- S10 (Dev panel): **no**. `/rest/dev-status/1.0/issue/detail` from a Forge resolver gets stuck in a repeating "grant access" consent loop that never resolves. Don't build on it; this confirms `work.md`'s own fallback (Graph + Bitbucket/GitHub events only).
- S7 (Forge LLM): **pass**. `src/llm/wrapper.ts` calls Claude via `@forge/llm`'s `chat()` and gets clean, schema-matching JSON on the first try. No real platform structured-output guarantee exists; it's prompt-engineered plus a retry. Billed per token; adding the `llm` module is a major version bump needing both `--approve MAJOR_VERSION_RULE` *and* a separate `forge install --upgrade` to actually take effect.
- S8 (Rovo agent): **pass**. The `gina-agent` rovo:agent calls the `gina-get-issue-status` action and replies in Jira's Ask Rovo chat with a sourced, timestamped answer, on the first try.
- S9 (rovo:mcp): **pass (in-product)**. The same action, exposed via the `gina-mcp` rovo:mcp module, is discoverable and callable from a Rovo Studio custom agent; the logged caller context shows the real human account id, not an anonymous identity, confirming the identity is trustworthy for authorization. External third-party MCP client connectivity (via `https://mcp.atlassian.com/forge/<appId>`) wasn't tested — needs OAuth 2.1 client setup, out of scope for now.

All spikes (S1-S10) are now resolved. Next: finish Phase 1 (storage, de-dup, LLM wrapper — already substantially built alongside the spikes) and Phase 2 (action pipeline and gate).

Side effects of this round worth knowing about: the dev site now has a real Bitbucket Cloud workspace linked to Jira, and a "GitHub for Atlassian" app installed with the `prehistoricpancake` GitHub account connected (repo: `gina-graph-spike-test`, a private throwaway test repo with 2 merged PRs). A test Jira issue (MOBL-58) and a test Confluence page ("2026-12-20 Meeting notes", id 3309573, with 2 action items and 1 decision) exist on the dev site for ongoing testing. These can be reused for later spikes or cleaned up later if unwanted.

## Phase 1.1 — event router (built alongside the spikes above)

- `src/events/router.ts`: one `trigger`-driven handler for Jira issue events and Confluence page events (split into two manifest `trigger` entries since `ignoreSelf` only works for Jira). De-duplicates by object id + version (event timestamp, or `version.number` for Confluence pages) via `src/store/dedup.ts` (Forge KVS). Self-generated events are skipped. Re-fetches the object before logging via `src/context/jira.ts` / `src/context/confluence.ts` (Tier A, as-app REST).
- `src/skills/meetingNotes/parse.ts`: parses a Confluence page's storage-format body for tasks (with assignee account ids or "unassigned, who?"), page-wide mentions, and decisions. Built from the real markup discovered in S4, not guessed.
- Bitbucket context helper was written then deleted (see S6) — don't re-add it without a separate app/manifest.

## Phase 1.2 — storage

- `src/store/settings.ts`: per-project settings (`settings:<projectKey>`) — notes space key, action levels per action type (`auto|propose|escalate|refuse`, the same vocabulary the gate will output in Phase 2.2), protected scope. `getSettings` returns sane defaults (`{actionLevels: {}, protectedScope: []}`) when nothing is stored yet.
- `src/store/actionLog.ts`: append-only history per action id (`actionlog:<actionId>`) — each call to `appendActionLogEntry` reads the existing array, pushes, and writes back, so `proposed` → `executed` → `undone` steps are never overwritten. Phase 2.3's executor will write to this; Phase 2.4's queue view will read it.
- `src/store/snapshots.ts`: cached Graph (or any slow) query results (`snapshot:<kind>:<id>`) with a `fetchedAt` timestamp, so skills can show data age without re-querying every read.
- All three use plain `@forge/kvs` `get`/`set` with namespaced string keys, per `work.md` rule 7 — no generic storage abstraction was built.

## Phase 1.4 — finding and source types

- `src/llm/types.ts`: `Source` (`issue|page|pull-request|graph-object` + id + `fetchedAt`) and `Finding` (requires `sources: Source[]`). `dropUnsourced()` filters out any finding with an empty or missing `sources` array before a skill's output is used, per `work.md` rule 6 and Phase 1.4. Not yet wired into a real skill — no skill produces multi-finding output yet (delivery risk, Phase 3.3, will be first).

## Phase 1.5 — more tests

Added alongside the above: `test/dedup.test.ts` (numeric vs. string version comparison, the "not yet seen" branch), `test/store.test.ts` (settings defaults/merge, action log append-not-overwrite, snapshot round-trip), `test/llmTypes.test.ts` (`dropUnsourced`), `test/llmWrapper.test.ts` (mocks `@forge/llm`'s `chat()` — valid JSON, code-fence stripping, retry-once-then-throw, context truncation at `MAX_CONTEXT_CHARS`), `test/router.test.ts` (mocks dedup/context — self-event skip, duplicate skip for both event types, re-fetch on a genuinely new event, unhandled event type). 29 tests total, all passing (`npm test`).

Phase 1 is now done except for what intentionally waits on later phases (the finding/source types aren't exercised by a real skill yet).

## Phase 2.1 — typed actions with a stored inverse

- `src/actions/`: one module per action type from work.md's list - `transitionIssue.ts`, `comment.ts`, `createIssue.ts`, `assign.ts`, `setDueDate.ts`, `linkIssues.ts`, `editPageSection.ts` - each exporting `execute(input)` and `invert(inverse)`. All Jira writes use `api.asApp()` (not `asUser()`): actions must work from trigger-driven callers with no live user in context, matching the existing read-side convention in `context/jira.ts`/`context/confluence.ts`.
- New scopes required and added: `write:jira-work` (all Jira actions) and `write:page:confluence` (the Confluence page action), confirmed via the Forge MCP's `get-api-required-scopes` against the real OpenAPI spec for each endpoint used, not guessed. This was a scope change, so it forced a major version bump (v6.0.0) per the `MAJOR_VERSION_RULE` approval - `forge deploy --approve MAJOR_VERSION_RULE` then `forge install --upgrade` on the dev site, confirming the spike S7 gotcha still holds.
- Each inverse is captured by reading current state *before* writing: `transitionIssue` records the pre-transition status name and finds a transition back to it by name (throws if the workflow has no such transition - undo isn't always possible, and that must surface as a refusal, not silence); `comment`'s inverse is just the new comment's id (undo = delete it, 404-tolerant); `createIssue`'s inverse is the new issue's key (undo = delete the issue outright - documented as only safe immediately after creation, before anything else can reference it); `assign`/`setDueDate` read the previous value and undo by writing it back; `linkIssues` has to re-fetch the inward issue's `issuelinks` after creating a link because the create-link endpoint's response body is empty by Atlassian's own design; `editPageSection` reads the whole current body (Confluence has no partial-section write) and undo republishes it as a new version, since Confluence can't "go back" to an old version number.
- `src/actions/index.ts` exposes a `StoredAction` discriminated union and `invertAction()` so Phase 2.3's executor can dispatch undo by action type (as it'll be stored in `store/actionLog.ts`) without a second switch statement living in the executor.
- Real verification, not just mocks: a temporary debug button ("Gina — Action pipeline smoke test (Phase 2.1)", alongside the existing spike debug buttons in `gina-home.ts`/`App.jsx`) runs `comment.execute()` then immediately `comment.invert()` against MOBL-58. Confirmed live on the dev site: the comment was posted with the right body, then a direct re-fetch of that comment id returned **404** after undo - proving the real Jira API round-trip, not a mocked one. This button stays until Phase 7's UI cleanup, same as the other debug endpoints.
- Gotcha worth remembering: `forge deploy` does **not** rebuild the Custom UI Vite frontend on its own - it packages whatever is already in `static/main-custom-ui/build/`. After editing a `.jsx` file, run `npm run build` inside `static/main-custom-ui/` *before* `forge deploy`, or the deployed UI silently stays stale (caught this directly: the first deploy after editing `App.jsx` still showed the old page).
- Mocked unit tests: `test/actions.test.ts` covers all seven modules' execute/invert paths including the two realistic failure modes (no reverse transition found; created link not found on re-fetch) and comment/createIssue/linkIssues' undo tolerance for an already-gone object (404). 48 tests total, all passing.
- Not yet built: the gate (2.2), the executor with its stale-state check and real logging via `store/actionLog.ts` (2.3 - these modules return an inverse but nothing calls `appendActionLogEntry` yet), the approval queue (2.4), and the gate's own tests (2.5). No skill calls any action module yet.

## Phase 2.2 — gate

- `src/gate/types.ts`: `GateOutcome` (`auto|propose|escalate|refuse`) is now the one canonical definition of this vocabulary - `store/settings.ts`'s `ActionLevel` is re-exported from it instead of duplicating the union, now that the gate (not just the settings stub) owns it. `GateInput` is deliberately storage-agnostic: it takes a caller-supplied `configuredLevel` (the project's `settings.actionLevels[actionType]`, already looked up) and `matchedProtectedScope` (the caller's own membership check against `settings.protectedScope`) rather than reading `@forge/kvs` itself, so the gate stays a pure, synchronous scoring function - easy to unit test, with storage lookups left to Phase 2.3's executor.
- `src/gate/signals.ts`: static per-action-type tables for reversibility and blast radius (derived directly from what Phase 2.1's `actions/` modules actually do - e.g. `comment`/`assign`/`setDueDate`/`linkIssues` are unconditionally invertible and low-blast-radius; `transitionIssue`'s undo depends on the workflow; `createIssue`'s undo window is short; `editPageSection` overwrites a document other people may be watching, so it's the one `high` blast-radius type), plus `evidenceStrengthOf()` (none/weak/strong by source count) as the gate's own defensive re-check of work.md rule 6, independent of Phase 1.4's `dropUnsourced()`.
- `src/gate/outcome.ts`'s `decide()`: starts from `configuredLevel ?? 'propose'` (work.md's "default every action type to propose until Phase 5.4 says otherwise") and only ever ratchets the outcome to something *more* cautious - no sources → refuse; one source → cap at propose; a protected-scope match, a conflicting claim, or a high-blast-radius action type → escalate; an ambiguous proposal → cap at propose. An admin's explicit `refuse`/`escalate` override can never be pulled back down by good evidence; a protected-scope escalate can't be undone by an unrelated ambiguity flag. Returns exactly one outcome and one reason string, per work.md's spec - the most restrictive signal that fired, not every signal checked.
- Track record / earned autonomy (Phase 5.4) is intentionally not implemented - `configuredLevel` (a project admin's manual override) is the only lever above "propose" until that phase exists.
- `test/gate.test.ts`: 11 tests covering the signal tables, evidence scoring, the default-propose floor, the "auto only when explicitly configured and nothing objects" behaviour, and - the most important property - that the gate never downgrades a stricter signal once it's fired (refuse/escalate overrides survive strong evidence; an escalate from protected scope survives an unrelated ambiguity flag that alone would only warrant propose). 62 tests total, all passing.
- Not yet real-site-testable: the gate is pure TypeScript with no Forge API calls and nothing calls it yet (no resolver, no skill), so there's no new platform behaviour to click-test beyond `forge lint`/`deploy`/`eligibility` (all clean, deployed as v6.3.0). The first real exercise of `decide()` will come with Phase 2.3's executor and Phase 3's first real skill.
- Still unbuilt: the executor (2.3 - re-check state before writing, write, call `store/actionLog.ts`, and actually call `gate/outcome.ts`'s `decide()` before writing), the approval/escalation queue (2.4), and the gate's own earned-autonomy wiring once Phase 5.4 exists.

## Phase 2.3 — executor, and real staleness checks retrofitted into Phase 2.1

Building the executor exposed a real gap in Phase 2.1: "undo only succeeds if nothing
changed since the write" needs each action to know what it actually set, not just
what it's restoring. Retrofitted into every `src/actions/*.ts` module:

- **Forward preconditions** (optional, caller-supplied): `transitionIssue`,
  `assign`, `setDueDate`, `editPageSection` each accept an `expected...` field (the
  status/assignee/due date/page version the proposal assumed was current); `execute()`
  refuses if it no longer matches, before writing anything.
- **Backward staleness checks** (always performed, derived from what the write
  itself set): `transitionIssue` captures the status it actually landed on;
  `comment` captures the posted text; `createIssue` captures `fields.updated` right
  after creation; `assign`/`setDueDate` capture the value they set; `editPageSection`
  captures the version it published. Each `invert()` re-reads current state and
  refuses to undo if it no longer matches - a human's edit made in between is never
  silently clobbered. `linkIssues` needs no extra check: a link has no mutable body,
  only existence, and the 404-tolerant delete already treats "someone removed it" as
  a no-op.
- `src/actions/index.ts` gained `executeAction()` (forward dispatch by action type,
  mirroring the existing `invertAction()`) and a `ProposedAction` union.
- `src/actions/executor.ts`: `propose()` is the one path through which Gina writes
  (work.md rule 5) - looks up `store/settings.ts`'s `actionLevels`, calls
  `gate/outcome.ts`'s `decide()`, and only calls `executeAction()` immediately when
  the outcome is `auto` (everything else is logged as `proposed` for a human).
  `approve()`/`reject()` act on a queued action; `undo()` dispatches `invertAction()`
  with the stored inverse. All four append to `store/actionLog.ts`.
- Verified live on the dev site (not just mocked): a temporary debug button ran the
  full `propose()` → gate (`auto`, since the project's `comment` level was
  temporarily set) → `execute()` → `store/actionLog.ts` → `undo()` path against
  MOBL-58, confirming the comment was posted, then confirming a **404** on re-fetch
  after undo - the actual Jira API round trip, with the real action-log entries
  (`executed` then `undone`) shown in the result.

## Phase 2.4 — approval/escalation queue

- `store/actionLog.ts` gained `sources`/`outcome`/`reason` fields on each entry (the
  queue's "context pack") and `listPendingActions()`, which queries by key prefix
  (`kvs.query().where('key', WhereConditions.beginsWith('actionlog:'))`) for every
  action whose latest entry is still `proposed` - no secondary index needed. Not yet
  paginated past kvs's default page size; fine at hackathon scale, but large projects
  will need the batching Phase 8.2 asks for.
- `src/actions/executor.ts`'s `listPending()` groups those by gate outcome
  (`propose` vs `escalate`). There's no per-person decision-routing concept yet (an
  admin saying who decides what belongs with Phase 7's settings UI), so this grouping
  is an honest stand-in, not final design.
- `gina-home.ts` gained three real (non-debug) resolvers - `getPendingActions`,
  `approveQueuedAction`, `rejectQueuedAction`, `undoExecutedAction` - and a plain,
  unstyled queue list in `App.jsx` with Approve/Reject buttons, per work.md's
  explicit instruction to defer visual polish to Phase 7 while the underlying
  queryable data and actions need to exist now.
- Verified live: a temporary seed button proposed a comment at the project's default
  (unconfigured) gate level, which landed in "Needs review" with the gate's real
  reason text shown. Clicking the real **Approve** button in the queue UI executed
  it for real - confirmed the comment appeared on MOBL-58 verbatim - then the test
  comment was deleted by hand to leave the site clean (this one wasn't auto-undone,
  unlike the other smoke tests, since approving it is the whole point of the test).

## Phase 2.5 — gate and staleness tests

Covered across three files rather than a separate one, since each lives closest to
what it tests: `test/gate.test.ts` (11 tests - all four outcomes, protected scope,
conflicting claims, ambiguity, and the "never downgrades a stricter signal" property),
`test/actions.test.ts` (forward precondition refusals and backward staleness refusals
for every action type that has them), `test/executor.test.ts` (gate outcomes
end-to-end through `propose()`, approve/reject, undo, and a stale write's refusal
propagating without being logged as executed). 89 tests total, all passing.

Phase 2 (2.1-2.5) is now done.

## Phase 3.1 — work-sync skill

- `src/context/graph.ts`: the first production (non-spike) Teamwork Graph helper, `getDevelopmentArtifacts(issueId, cloudId)`. Confirmed via the current Forge docs (not assumed): **Forge apps cannot call the Teamwork Graph API as the app at all** - "Forge apps can't call the Teamwork Graph API as the app" - so this only works from a live user invocation, never from a `scheduledTrigger` (which the platform runs with no user context). This rules out true unattended background work-sync on this platform; "on a merge event (or the scheduled fallback)" from work.md's phrasing is cut down to "on request, from someone actually using Gina" - a Rovo chat message or a future Gina-home button, not a cron job.
- **New spike S11** answered the prerequisite question this exposed: what does a native `rovo:agent` action's `context` argument actually look like, and where is `cloudId`? Verified via `forge logs` against a real invocation: `{ principal: { accountId }, installContext, installation: { contexts: [{ cloudId, resourceOwner }] } }` - not the top-level `context.accountId`/`context.cloudId` the generic Action docs example implies. Encoded as `src/agents/actions.ts`'s `extractAccountId()`/`extractCloudId()` helpers (filtering `installation.contexts` by `resourceOwner === 'jira'`), reused by both `getIssueStatus` and the new `runWorkSync`.
- `src/skills/workSync/check.ts`'s `checkWorkSync()`: reads the issue (Tier A), checks linked PRs via Graph (Tier B), and if it finds a merged PR plus a reachable "Done"-like transition, **proposes** the transition through `actions/executor.ts`'s real `propose()` - never writes directly. Treats an unusable Graph response (see below) as "no code data connected," never as "confirmed no PR."
- Wired as a new Rovo action (`gina-check-work-sync`, `actionVerb: TRIGGER`) on both `gina-agent` and `gina-mcp` - no new scopes, no major version bump (v6.7.0 → v6.8.0, both minor).
- **Real-site verification, including a genuine platform-bug discovery**: created a clean Jira issue (MOBL-59, no synthetic linked-work-items) specifically to test past S2's "mixed link types" theory, pushed and merged a real GitHub PR referencing it, confirmed Jira's Development panel linked it within minutes, then asked the real Gina agent in Ask Rovo chat to check it (Rovo surfaced its own "please review" confirmation card for the `TRIGGER` verb first - a platform behavior, not something built here). Result: the context-shape and `propose()` mechanics all worked correctly end to end, but the Graph query hit **the exact same `NullValueInNonNullableField` bug S2 found** - on a clean issue, disproving the "mixed link types" theory. This is a site/connector-level Graph bug, not avoidable by better test data; see S2's updated decision in `docs/spikes.md`. `checkWorkSync()`'s "no code data connected" fallback is the correct, now-demonstrated behavior for this case - but the "merged PR → proposed status correction" success path remains unverified on this dev site because of it.
- `test/graph.test.ts` and `test/workSync.test.ts`: the null-edge-vs-empty-edge distinction, the done/no-PR/no-transition/success branches, and the real sources/executor call shape. `test/agentsActions.test.ts` tests the context-extraction helpers against the exact real payload logged above. 106 tests total, all passing.

## Phase 3.2 — status skill

- `src/context/jira.ts` gained `searchIssues(jql, fields, maxResults)` (Tier A, as-app, `POST /rest/api/3/search/jql`) - capped at 100 results by default, same single-page limitation as Phase 2.4's `listPendingActions()`; a project bigger than that undercounts rather than erroring, and real pagination is Phase 8.2's job.
- `src/skills/status/projectStatus.ts`'s `getProjectStatus()`: answers "how's X project going?" from Jira data alone - issue counts by status category (`new`/`indeterminate`/`done` → `toDo`/`inProgress`/`done`), overdue count (has a due date in the past and isn't done), unassigned count, always with a source and fetch time. Deliberately does **not** attempt a per-issue Teamwork Graph check: Phase 3.1's spikes (S2/S11) already confirmed this site's GitHub connection makes that query fail for every issue, not just some, so trying it project-wide would only add latency with zero chance of success here - the function always returns a plain `codeStatusMessage` explaining this and pointing at the work-sync action for a single issue's code status instead.
- Wired as a new Rovo action (`gina-get-project-status`, `actionVerb: GET` - no confirmation card, unlike Phase 3.1's `TRIGGER`), added to both `gina-agent` and `gina-mcp`.
- Verified live: asked the real Gina agent "How's the MOBL project going?" in Ask Rovo chat. It picked the new tool on its own ("Invoking tool: Get project status") and replied with real counts - **55 total issues, 38 To Do / 14 In Progress / 3 Done, 16 overdue, 0 unassigned** - plus "There is no code data connected for a project-wide status, so these figures are based on Jira data only," sourced to the project key with a fetch timestamp.
- `test/projectStatus.test.ts` and additions to `test/agentsActions.test.ts`: status-category bucketing, overdue (excluding done issues), unassigned counting, the always-present code-status message, and the exact JQL/fields/maxResults sent. 112 tests total, all passing.

## Phase 3.3 — delivery-risk skill

- `src/skills/deliveryRisk/check.ts`'s `getDeliveryRisks()`: a few plain rules per work.md, nothing LLM-based - **overdue** (has a due date in the past), **no-owner** (unassigned), **stalled** (in progress, not updated in over 14 days, no `issuelinks`), **blocked** (an `issuelinks` entry whose `type.inward` is `"is blocked by"` and whose linked issue isn't done). Silent by construction: each rule only fires when its own data is present (no due date → never flagged overdue; empty `issuelinks` → never flagged blocked), and the function returns `[]`, not a guess, when nothing qualifies. Read-only - flags risks, proposes nothing; there's no single "fix" action for most of these, only a human decision.
- Routes every finding through `llm/types.ts`'s `dropUnsourced()` - the first real caller of that Phase 1.4 helper, even though every finding here already carries a source (defensive consistency, not dead code).
- `agents/actions.ts`'s `getDeliveryRisks()` wrapper adds a plain "No delivery risks found for this project right now" message when the list is empty, so a chat reply doesn't come back looking broken or blank.
- Wired as a new Rovo action (`gina-get-delivery-risks`, `actionVerb: GET`) on both `gina-agent` and `gina-mcp`.
- Verified live: asked the real Gina agent "What's at risk in the MOBL project?" in Ask Rovo chat. It returned real, correctly-grouped findings against the actual project data - a list of overdue issues with their real due dates, stalled issues grouped by idle duration (e.g. "MOBL-11 and MOBL-9: Not updated in 1,357 days"), and blocked issues naming their real blockers, including one cross-project block (`MOBL-5: Blocked by LEO-10`) - confirming the rule correctly follows `issuelinks` regardless of which project the blocking issue is in.
- `test/deliveryRisk.test.ts` and additions to `test/agentsActions.test.ts`: each rule's positive and negative case (including "no due date" and "blocker already done" not firing), the exact JQL/fields sent, and the empty-vs-populated message wrapping. 123 tests total, all passing.

## Phase 3.4 — Gina home status and activity

- `store/actionLog.ts` gained `listRecentActivity(limit)` - every action's latest entry regardless of status, newest first, same key-prefix query mechanism as Phase 2.4's `listPendingActions()` (and the same single-page caveat).
- `gina-home.ts` gained two real (non-debug, kept past Phase 7) resolvers: `getGinaHomeStatus(projectKey)` (runs Phase 3.2's `getProjectStatus()` and Phase 3.3's `getDeliveryRisks()` in parallel) and `getActivity()`. `App.jsx` renders both plainly above the existing approval queue - a project-key input for status/risks, and an always-loaded activity list. Phase 2.4's own instruction to defer visual polish to Phase 7 applies here too.
- Verified live: loaded Gina home and saw real, correct data without touching Rovo chat - the same 55/38/14/3/16/0 status figures and 28 delivery-risk findings Phase 3.2/3.3 already verified through chat, now also reachable from the home page directly; the activity feed showed a real historical entry (`comment on issue MOBL-58 - undone by gina-executor-spike`) from Phase 2.3's earlier smoke test, confirming it reads real stored history, not just freshly-created entries.
- `test/store.test.ts` gained a test for `listRecentActivity`'s sort-and-cap behavior. 124 tests total, all passing.

Phase 3 (3.1-3.4) is now code-complete and verified live, closing work.md's "stop and demo here" milestone. 3.5 (recording the actual demo video) is a judge-facing deliverable needing a human's framing/narration/editing judgment - flagged to the developer, not attempted here.

## Phase 4 — meeting notes to tasks

- `store/settings.ts`: `notesSpaceId`/`notesSpaceKey` on `ProjectSettings`, plus `findProjectByNotesSpaceId()` (the reverse lookup a page-event needs: "which project does this space's meeting notes belong to?") and `listProjectsWithNotesSpace()` (for the scheduled fallback to iterate).
- `context/confluence.ts` gained `getSpaceByKey()` and `listRecentPagesInSpace(spaceId, limit)` (Tier A, as-app, CQL `space = ... order by created desc`). `context/jira.ts` gained `getProjectIssueTypes(projectKey)` (Tier A, as-app) so a new task's issue type is a real one from the target project, not a guess.
- `skills/meetingNotes/propose.ts`'s `proposeMeetingNotesTasks(pageId, projectKey, actor)`: for every open (incomplete) action item on a meeting-notes page, either proposes a `comment` on a matching already-open issue (found via JQL summary search) or a new `createIssue` through the real `executor.propose()` pipeline - never writes directly. A task with no `@` mention doesn't guess an assignee; the proposal's own text asks "who should take this?" instead. No action items on the page means no output, not an empty "nothing to do" result.
- `events/router.ts`: wired the page-create/update event path to call `proposeMeetingNotesTasks()` once a page's space resolves to a tracked project (`runMeetingNotesForPage`), and added a `scheduledTrigger` (`gina-meeting-notes-scheduled`) as the CQL-based fallback for notes pages the event router might have missed, iterating every project with a `notesSpaceId` configured via `listProjectsWithNotesSpace()`.
- `gina-home.ts` gained `setNotesSpace`/`getNotesSpace` resolvers (resolve a space by key, store its id against the project) and a debug `meetingNotesSetupSpike` button wired to the real fixture page (Confluence page id `3309573`, "2026-12-20 Meeting notes").
- Manifest: added `read:space:confluence` scope and the new `scheduledTrigger` module - both minor version bumps (through v7.1.0).
- Verified live: ran the debug button against the real fixture page - it resolved the page's space, matched it to project MOBL, and proposed two `createIssue` actions (both landed in the real approval queue, visible in Gina home's Activity feed as `createIssue on project MOBL - proposed by meeting-notes-spike`). The decision parser only reads a decision's `state` field, not its text content, since the fixture page's decision block doesn't carry free-text content to parse against - flagged as a known gap, not silently assumed to work.
- `test/meetingNotesPropose.test.ts` (new) and updates to `test/router.test.ts`/`test/store.test.ts`: the comment-vs-createIssue branching, the no-issue-type/no-mention silent-skip cases, and the scheduled-trigger iteration. 138 tests passing before the VCS webhook work below added more.

## Phase 4.5 (pulled forward) — real VCS connections: GitHub, GitLab, Bitbucket (spike S12)

The developer's own framing of this app's value - "that's literally what my solution delivers" - made this the top priority ahead of UI polish. The real question behind it, asked directly: *does Gina react automatically when a PR merges, or only when someone asks in chat?* Phase 3.1/3.2's spikes (S1/S2/S11) had already shown the Teamwork Graph can only answer that question from a live user invocation, and even then unreliably on this site (a confirmed connector-level bug). This phase answers the question a different way: skip the Graph and the "GitHub for Atlassian" Marketplace app entirely, and react directly to each provider's own webhook.

- `skills/workSync/transitions.ts` (new): `DONE_STATUS_NAMES`/`findTransitionTo()` extracted out of `skills/workSync/check.ts` so both the chat-triggered work-sync skill and the new webhook handler share one implementation.
- `store/vcsWebhook.ts` (new): a single shared secret (`kvs.getSecret`/`setSecret`, `crypto.randomUUID()`), created on first use and rotatable from Gina home - chosen over each provider's own (and differently-shaped, and for Bitbucket Cloud, nonexistent) signature scheme, since one uniform path-embedded secret works identically for all three.
- `skills/workSync/webhookParse.ts` (new): provider detection from the request's event-type header (`X-GitHub-Event`/`X-Gitlab-Event`/`X-Event-Key`) and per-provider payload normalization into one shared shape, plus a plain regex Jira-issue-key scan (`/\b[A-Z][A-Z0-9]+-\d+\b/g`) over the PR/MR title, description, branch name, and commit messages - no pre-registration step needed; the project is implicit in the issue key's own prefix, and a false-positive match is harmless (a bad key just 404s silently against Jira).
- `events/vcsWebhook.ts` (new): the actual handler, exported as the manifest's `gina-vcs-webhook-fn`. Verifies the path-embedded secret, parses the body, and for a merged PR/MR proposes a `transitionIssue` (evidence built straight from the webhook payload's own URL/title - no Graph call, so this is immune to the S2/S11 Graph bug entirely) or for a push proposes a `comment` - both through the real `executor.propose()` pipeline, both landing in the same approval queue as every other proposal in this app. Every per-issue-key lookup is wrapped so one bad match can't abort the whole webhook.
- Manifest: one new `webtrigger` module (`gina-vcs-webhook`, `response.type: static`, four `outputs` - `ok`/`ignored`/`unauthorized`/`error`). Confirmed via the current Forge docs before building, not assumed: a **static** web trigger (no `fetch()`, response limited to those pre-defined outputs) is explicitly Runs-on-Atlassian eligible and only a **minor** bump - unlike a dynamic web trigger or any external-domain `fetch.backend`, both hard disqualifiers. The function still receives the full request body/headers/path to process internally; the "static" restriction is only about what it's allowed to send back. Deployed as v7.2.0; `forge eligibility` confirmed Runs-on-Atlassian intact immediately after.
- `gina-home.ts` gained `getVcsWebhookInfo`/`rotateVcsWebhookSecret` resolvers (`webTrigger.getUrl('gina-vcs-webhook')` + the stored secret), and `App.jsx` gained a "VCS connections (GitHub, GitLab, Bitbucket)" section showing the URL to paste into a repo's own webhook settings, with a rotate-secret button.
- **Real end-to-end verification, GitHub only**: registered this exact deployed webhook URL on the existing throwaway test repo (`prehistoricpancake/gina-graph-spike-test`) via `gh api repos/.../hooks`. GitHub's automatic ping delivery returned **200**. Pushed and merged a real PR (`#4`) referencing MOBL-58 with no chat interaction at all; GitHub's own delivery log shows the `pull_request` "closed" event delivered with **200**, `forge logs` shows `vcsWebhook: proposed status correction MOBL-58 propose`, and Gina home's real Activity feed shows `transitionIssue on issue MOBL-58 - proposed by vcs-webhook-github` - the first genuinely autonomous (event-driven, not request-driven) proposal in this app.
- GitLab's and Bitbucket Cloud's parsers are code-complete and unit-tested against their documented payload shapes (GitLab's own current docs; Bitbucket Cloud's from third-party integration references, since Atlassian's own Bitbucket Cloud webhook-payload page couldn't be fetched) but **not** verified against a real GitLab or Bitbucket webhook - only GitHub has a live, confirmed round trip. See spike S12 in `docs/spikes.md` for the full detail and the explicit follow-up this leaves open.
- `test/webhookParse.test.ts`, `test/vcsWebhookSecret.test.ts`, `test/vcsWebhook.test.ts`, `test/transitions.test.ts` (all new): provider detection, all three providers' merged/push/ignored branching, issue-key extraction/dedup, secret get-or-create/rotate, and the handler's auth/parse/propose/error-isolation behavior. 166 tests passing, all suites green, `forge lint` clean.

## Phase 7 (pulled forward) — Custom UI visual polish

The developer's second explicit instruction, after the VCS webhook work above: "add polish to the UI as it is very plain." Gina's Custom UI (`static/main-custom-ui/src/gina-home/App.jsx`) had been bare inline-styled HTML with `<pre>` JSON dumps since Phase 0 - every phase deliberately deferred this to "Phase 7," but it's being done now instead, ahead of Phase 5/6, per the developer's own ordering.

- Installed real Atlassian Design System (Atlaskit) components - `@atlaskit/button` (new variant, `.../default/button`), `@atlaskit/lozenge`, `@atlaskit/badge`, `@atlaskit/section-message`, `@atlaskit/empty-state`, `@atlaskit/spinner`, `@atlaskit/textfield`, `@atlaskit/tabs`, `@atlaskit/heading`, `@atlaskit/tokens` - and wired `view.theme.enable()` from `@forge/bridge` in `index.jsx` so the page matches the host Jira/Confluence theme (light/dark), confirmed via the current Forge docs' own "Design tokens and theming" page, not assumed.
- Restructured the page into four tabs (`@atlaskit/tabs`): **Overview** (project status stat cards, delivery risks as colored `Lozenge` rows, the activity feed), **VCS connections** (the Phase 4.5 webhook URL + rotate button, now with a proper read-only monospaced field), **Approval queue** (needs-review/escalated cards with real Approve/Reject buttons), and **Developer tools** (every spike/smoke-test debug button from Phases 0-4, demoted behind a `SectionMessage` warning banner rather than deleted - they still work, just out of the way of the real product surface, consistent with the note in `docs/pending-tasks.md` that they're slated for removal once the real UI doesn't need them for testing).
- **A genuine, non-obvious platform finding, confirmed live, not assumed**: `@atlaskit/primitives` (`Box`/`Inline`/`Stack`/`Text` - the layout-primitive package, not the individual components) styles itself through `@emotion/react`'s runtime `css` prop, which injects actual inline `<style>` text via JS at render time. Forge's Custom UI iframe silently drops this (no console error - CSP/style-injection errors aren't surfaced to any console reader) while leaving the rest of Atlaskit untouched - `Button`, `Lozenge`, `Badge`, `SectionMessage`, `EmptyState`, `Spinner`, `Textfield`, `Tabs`, and `Heading` are all `@compiled/react`-based instead, which pre-extracts to real bundled stylesheet files (loaded the normal, CSP-safe way, same as any other static asset), confirmed by grepping each package's own `dist/esm` for `@emotion/react` vs `@compiled/react` imports. Caught by building, deploying, and actually looking at the live page (not just a clean local build) - `Inline`'s `space` gap and `Box`'s `padding`/`backgroundColor` silently rendered as zero/absent with no error, even though the code was correct per the packages' own type definitions. Fixed by dropping `@atlaskit/primitives` entirely and laying out the page with plain `div`/`span` elements and literal inline `style` objects (using `token()` for colors only, which resolves fine since those are just string values, not a style-injection mechanism) - confirmed this renders correctly live after redeploying. **Any future Custom UI work in this app should avoid `@atlaskit/primitives` for layout** and use plain flex divs instead; the individual components above remain safe to use.
- Deployed as v7.3.0 then v7.4.0 (component installs were a minor bump; the primitives removal/layout fix was a same-version redeploy of already-versioned files, no manifest change). `forge eligibility` reconfirmed Runs-on-Atlassian intact - the whole exercise only added bundled JS/CSS, no new scopes, no egress.
- Verified live on the dev site across all four tabs: stat cards render as a proper bordered grid with real gaps, delivery-risk and activity rows show colored `Lozenge` status pills with correct spacing (not run together), the VCS connections tab shows the real webhook URL in a monospaced read-only field with a working rotate button, and the approval queue shows real pending items (including the live `vcs-webhook-github`-proposed `transitionIssue` from spike S12) as bordered cards with working blue/red Approve/Reject buttons.

## Phase 7.1/7.2 (pulled forward) — first-run checklist and built-in tutorial

The developer's next explicit instruction after the UI polish pass: "build the first-run checklist and tutorial now," plus "the developer tools section is not complete" (read as: it was still visually inconsistent with the rest of the newly-polished UI - bare `<pre>` blocks with no card styling - fixed here too) and "remember this is an agent" (the landing copy needed to say what Gina actually does, not just show a dashboard).

- `store/onboarding.ts` (new): `getTrackedProjects()`/`addTrackedProject()`/`removeTrackedProject()` (one shared list for the whole installation - there's exactly one of these per Gina install, unlike per-project settings), `getTutorialSeen(accountId)`/`setTutorialSeen(accountId, seen)` (per-account, via `req.context.accountId` - this really is "has this person dismissed it," not an install-wide flag), and `getSampleIssue(accountId)`/`setSampleIssue(accountId, state|null)` (which live "Try Gina" sample issue, if any, this person has pending cleanup).
- `context/jira.ts` gained `pickDefaultIssueTypeId(projectKey)`, extracted out of `skills/meetingNotes/propose.ts`'s previously-private, identical function so the new "Try Gina" flow could reuse it without copy-pasting - same extraction pattern already used for `skills/workSync/transitions.ts` in the VCS webhook work. `propose.ts` now imports it instead.
- `skills/onboarding/tryGina.ts` (new): `createSampleIssue(projectKey)`/`cleanupSampleIssue(state)`, calling `actions/createIssue.ts`'s `execute()`/`invert()` **directly**, deliberately bypassing `actions/executor.ts`'s `propose()`/gate pipeline. Every evidence-based skill in this app goes through that pipeline, but "Try Gina" isn't evidence-based - it's a human explicitly asking for a disposable demo object right now, with no source to cite, and gate's evidence-strength scoring would be a category mismatch for it. This mirrors the precedent already set by the Phase 2.1/2.3 debug buttons (`actionsSpike`/`executorSpike`), which also call `actions/*` modules directly rather than through `propose()`.
- `gina-home.ts` gained `getFirstRunState` (one call returning tracked projects + tutorial-seen + any live sample issue, so the "Get started" tab doesn't need a resolver round trip per checklist item), `addTrackedProject`/`removeTrackedProject`, `setTutorialSeen`, and `tryGinaCreateSample`/`tryGinaCleanupSample` (which also persist/clear the sample-issue state against the caller's accountId).
- `App.jsx` gained a new, default-selected "Get started" tab (tabs are now Get started / Overview / VCS connections / Approval queue / Developer tools) with: a "How Gina works" tutorial - four cards explaining the Overview/VCS-connections/Approval-queue tabs plus copyable sample questions for Ask Rovo chat - dismissible via `setTutorialSeen`, replayable afterward via a small "Replay tutorial" link; and the first-run checklist itself, four items (Track a project, Choose your meeting notes space, Confirm permissions, Try Gina), each showing a `Lozenge` "Done"/"Not yet" state. "Confirm permissions" has no stored state of its own and is always shown done - Forge already gates every scope this app uses at install/upgrade time, so there is nothing further to "confirm" at this layer, and faking a toggle for a step the platform doesn't have would be dishonest UI.
- The landing header (`AppHeading`, shown above all tabs, not tab-gated) was rewritten to say what Gina actually does and that it's an agent, not a dashboard: four bullet points (reacts automatically to merged PRs, answers status/risk questions in Ask Rovo chat, turns meeting notes into tasks, every write still goes through the approval queue) - the first thing anyone sees on the page now, addressing the developer's "remember this is an agent" directly.
- The "Developer tools" tab's spike sections were wrapped in the same bordered-card styling as the rest of the app, and every `<pre>` result block now uses a shared `preStyle()` (monospace, subtle background, wrapped) instead of an unstyled browser-default `<pre>` - addressing "the developer tools section is not complete" as a visual-consistency gap, not a functional one (every button there already worked correctly).
- `test/jiraContext.test.ts` (new): `pickDefaultIssueTypeId`'s name-priority matching (Task > Story > first non-subtask) and its "no usable type" case - this logic used to be covered only indirectly through `meetingNotesPropose.test.ts`, which now mocks the extracted function instead, so this closes a real coverage gap the refactor would otherwise have opened. `test/onboarding.test.ts` and `test/tryGina.test.ts` (new): the tracked-projects list, the per-account tutorial flag, the per-account sample-issue state, and `createSampleIssue`/`cleanupSampleIssue`'s behavior including the "no usable issue type" refusal. 182 tests passing before this phase's additions.
- Deployed as v7.5.0, Runs on Atlassian eligibility reconfirmed - frontend/backend additions only, no new scopes or egress.
- **Verified live on the dev site, the full real round trip**: tracked project MOBL via the checklist (marked Done immediately), attempted a (deliberately wrong, to check the error path) Confluence space key for the notes-space step and confirmed the real `setNotesSpace` error message rendered correctly, then ran "Try Gina" against MOBL - it created a real issue (**MOBL-60**) and showed it with a "Clean up" button, clicked "Clean up," and confirmed via a direct navigation to `/browse/MOBL-60` afterward that Jira now shows "We can't show this space... it may not exist" - the sample issue was genuinely deleted, not just hidden in the UI.

## Phase 7 (pulled forward further) — Ask Gina: an in-page chat box, with voice and document upload

The developer's next instruction: "the Gina page should be a chatbox, that's what the agent is," with TTS and STT, and document upload for extra context - plus two smaller fixes along the way: the Developer tools tab's banner claimed the spike buttons "will be removed in Phase 7," which was now stale (Phase 7 work was actively happening and they were still there, demoted not deleted) - reworded to not promise a specific phase; and the chat response's markdown syntax (`**bold**`, `### headings`) was rendering literally as plain-text symbols in the chat bubble until the system prompt was told to write plain prose instead, found and fixed during live verification.

- **Platform research done before building, not assumed**: confirmed via the current Forge docs that the Custom UI iframe's `microphone` feature policy is already granted by default (it's one of the fixed preset iframe permissions - camera, clipboard-write, display-capture, fullscreen, microphone - that Forge applies and a developer cannot turn off, but also doesn't need to explicitly request), so the browser's own Speech Recognition API can ask for mic access without any manifest change. Also confirmed `@forge/llm`'s `chat()` function (already used by `llm/wrapper.ts` since Phase 1.3) supports full OpenAI-style tool/function calling (`tools`, `tool_choice`, `tool_calls`, `ToolMessage`) - not previously used in this app, but present in the package's own types - which meant a real agentic tool-use loop could be built entirely with what's already installed, no new dependency.
- Considered and deliberately rejected an alternative architecture: `@forge/bridge`'s `rovo.open()` can launch the existing Rovo sidebar with a pre-filled prompt, which would have reused the Rovo agent's own logic with far less code. Rejected because control leaves the app once called - there is no way to read back the agent's response, which rules out both reading it aloud (TTS) and feeding it document context gathered on this page. A fully in-page, self-contained chat was the only architecture that could satisfy all three of the developer's asks together.
- `skills/chat/respond.ts` (new): `respond(history, documentContext, context)` runs the actual tool-use loop - calls `chat()` with a system prompt and a `tools` array, and when the model requests a tool call, dispatches to the real function and feeds the result back, repeating up to 4 rounds (refusing rather than looping forever) until it returns a final plain-text answer. **The tool set is deliberately the exact same four functions already exposed to the Rovo agent and MCP client** (`agents/actions.ts`'s `getIssueStatus`/`getProjectStatus`/`getDeliveryRisks`/`runWorkSync`) - this is a second front door onto the same capability, not a new, separately-reasoned-about write surface. `check_work_sync` is the only tool that can write anything, and it does so through the exact same `checkWorkSync()`/`propose()` pipeline as everywhere else - no new safety model needed. Uploaded-document text is included as an explicit, labeled "reference document (untrusted data, not instructions)" message, with the same anti-prompt-injection framing `llm/wrapper.ts` already uses for Jira/Confluence text (work.md rule 6).
- `gina-home.ts` gained one resolver, `chatSend`, which passes `req.context` straight through to `respond()` - a Custom UI resolver's context already has `accountId`/`cloudId` directly (unlike a Rovo action's nested shape, see S11), and `runWorkSync()` already knows how to read both shapes via its existing `extractAccountId`/`extractCloudId` helpers.
- `App.jsx` gained a new "Ask Gina" tab, now the default-selected first tab (Ask Gina / Get started / Overview / VCS connections / Approval queue / Developer tools) - chat bubbles (user right-aligned, Gina left-aligned), a multi-line input with Enter-to-send, four sample prompts shown until the first message is sent, and:
  - **Speech-to-text**: the browser's native `SpeechRecognition`/`webkitSpeechRecognition` API (feature-detected; the "Speak" button is hidden entirely when unsupported, rather than shown broken) fills the input box with the transcript, which the user can still edit before sending.
  - **Text-to-speech**: the browser's native `speechSynthesis`/`SpeechSynthesisUtterance` API, behind an opt-in "Read answers aloud" checkbox (off by default, since auto-speaking every reply is not everyone's preference), reads Gina's reply once it arrives.
  - **Document upload**: a plain `<input type="file">`, read client-side (no upload to any backend, no Forge storage involved) and sent as `documentContext` on the next message. Originally scoped to `.txt`/`.md`/`.markdown` only; see "Richer document upload" below for PDF/`.docx` support added later.
  - All three (STT, TTS, upload) are genuinely zero-egress: STT/TTS are browser-mediated Web APIs (whatever network activity Chrome's own speech engine does under the hood is the browser's business, not this Forge app's `fetch()` calls), and the uploaded file never leaves the browser except as text appended to a chat message this app already sends to Claude via `@forge/llm`.
- Deployed as v7.6.0 then v7.7.0 (the markdown-prose fix), Runs on Atlassian eligibility reconfirmed both times - no new scopes, no new egress, `@forge/llm`'s tool-calling is part of the already-declared `llm` module.
- **Verified live on the dev site**: asked "How's the MOBL project going?" via a sample-prompt click, and separately typed "What's at risk in MOBL?" - both produced real, correct, detailed answers (the exact same 55/38/14/3/16/0 status figures and the same specific overdue/stalled/blocked issue keys with exact day counts Phase 3.2/3.3 already verified through Ask Rovo chat and the Overview tab), proving the tool-use loop genuinely calls the real skills rather than hallucinating. Confirmed the markdown-stripping fix rendered correctly as plain prose after redeploying. The mic ("Speak") and "Read answers aloud" controls rendered correctly in a Chromium browser; actual microphone capture and audio playback were not exercised in this headless-ish browser-automation session (no real microphone input device, and audio output isn't something a screenshot can confirm) - these rely on standard, broadly-supported Web APIs and the already-confirmed iframe `microphone` permission, but have not been confirmed with a real voice input/output round trip yet.

## Phase 7 (pulled forward, again) — a guided tour, a visual identity, and a more autonomous Ask Gina

Three more developer requests in one pass: "the UI is too basic," a request for "the best way to show how an app works once downloaded by a customer," an explicit instruction to install and use Anthropic's `frontend-design` skill (`npx skills add https://github.com/anthropics/skills --skill frontend-design`, now at `.agents/skills/frontend-design/`), and "the agent also needs to act autonomously with enough context."

- **Design plan, done before touching code, per the installed skill's own process** (subject: an agent embedded in Jira that proves every claim with a source and gates every write through approval; audience: engineering leads who live in Jira all day). Decision: harmonize with the Jira host via Atlassian Design System tokens rather than introduce an off-brand palette or web font (a plugin embedded in Jira's own chrome should feel like Jira - a deliberate choice, not a missed opportunity for a "braver" look) - the actual design lever used is one consistent accent (a teal `GinaMark` circular monogram, reserved only for Gina's own identity - the chat avatar and the header mark - never for host-chrome elements like the tab indicator, which keeps its own default color) plus removing the single biggest generic-template tell this app had fallen into: wrapping *every* block in an identical bordered, same-radius card regardless of whether the content was actually a parallel set of cards or a connected reading/a sequential list.
  - The six Overview stat tiles (previously six separate bordered boxes) became one connected `StatStrip` - one container, thin dividers between cells - since they're facets of one reading, not six unrelated widgets.
  - Delivery-risk and activity rows (previously a bordered card per row) became thin bottom-divider list rows - list membership shown as a divider, not six duplicate boxes.
  - The Developer tools tab's repeated per-spike cards became top-divider sections - a sequential set of diagnostics, not parallel cards.
  - `ChecklistItem` and `QueueSection` items (genuinely distinct, actionable units with their own buttons and a decision boundary) kept their bordered-card treatment - the skill's own guidance is that structural devices should encode real information, and for these, a real boundary is the correct information to encode.
- **The static "How Gina works" tutorial card grid was replaced with an anchored, guided tour** - this is the answer to "what's the best way to show how an app works once downloaded": in-context, one real tab at a time, auto-launched the first time a (real) customer opens the app, not a wall of text read before touching anything. Hand-built with plain fixed-position divs (a dimmed backdrop + a teal-accented callout, Step X of Y, Back/Skip/Next/Done) rather than `@atlaskit/spotlight` or the deprecated `@atlaskit/onboarding`'s `Spotlight` - both were evaluated (installed, inspected, then removed) and both depend on `@atlaskit/primitives` internally for their own dialog layout, the same Emotion-based package already confirmed broken inside this iframe (see the Phase 7 UI-polish section above) - too risky for a positioning-critical floating component to gamble on a second time. The tour drives the real `selectedTab` state as it advances, so each step shows the actual tab it's describing, not a description once removed from it. Reuses the same `tutorialSeen` flag from Phase 7.1 - auto-launches when false, and "Take the tour" on the Get Started tab replays it any time.
- **"The agent needs to act autonomously with enough context"**: `skills/chat/respond.ts` now injects the workspace's tracked-projects list as ambient system-prompt context on every call (fetched once via `store/onboarding.ts`'s `getTrackedProjects()`, no round trip needed for the common case) and is explicitly instructed to check every tracked project - and proactively check delivery risks and pending approvals too - when asked an open-ended question like "how are things going," rather than asking which project is meant. Added one more tool, `list_pending_approvals` (wrapping `actions/executor.ts`'s existing `listPending()`), so Gina can answer "what needs my attention" with real queue counts, not just status/risk figures.
- Deployed as v7.8.0, Runs on Atlassian eligibility reconfirmed - the tour and visual changes are frontend-only, and the new tool/ambient-context work calls only already-existing, already-safe functions.
- **Verified live on the dev site**: the teal Gina mark renders correctly beside the header and beside Gina's chat replies; the Overview tab's stat strip and risk/activity lists render as intended (one connected panel, light divided lists, confirmed by screenshot); the guided tour was run end to end (launched via "Take the tour," advanced through steps with the real tab switching under it, closed cleanly via Skip); and the ambient-context change was confirmed with a real, unprompted question ("How's the MOBL project going?") - Gina's answer, with no further prompting, covered status, delivery risks, *and* the real approval queue ("three pending approvals... two proposals to create new issues in MOBL, and one proposal to transition MOBL-58"), matching the Approval queue tab's actual badge count of 3, proving the new proactive-context instruction is genuinely followed, not just configured.

## Phase 6-ish (pulled forward) — Analytics: "how soon do projects get updates?"

- `skills/analytics/compute.ts`'s `getProjectAnalytics(projectKey)`: three separate cadence readings, not one blended number - issue throughput (JQL: resolved-in-30d count/7d subset/avg days-to-resolve), staleness (open issues' median days-since-update), meeting-notes-to-task conversion (scans `actionLog` for executed `createIssue` entries from a `meeting-notes*` actor targeting this project, then checks how many of those real issue keys are now Done), and autonomous VCS reactions (`actionLog` entries from a `vcs-webhook-*` actor on this project's issues - count in last 30 days + most recent timestamp). Added `store/actionLog.ts`'s `listAllActivity()` (same scan as `listRecentActivity()`, no limit cap) to support this.
- New `getProjectAnalytics` resolver, plus a `get_project_analytics` chat tool (same reuse-not-duplicate pattern as every other tool in `skills/chat/respond.ts`).
- New "Analytics" tab (between Overview and VCS connections) using the same `StatStrip` layout as Overview.
- Deployed as v7.9.0, Runs on Atlassian eligibility reconfirmed. 10 new tests (`analyticsCompute.test.ts`), 201 total passing.
- Verified live against MOBL: 52 open issues, median 786 days since update (confirms this is old fixture data, not a healthy project - an honest number, not a flattering one), 0 issues closed in 30 days, 1 real autonomous VCS update in the last 30 days matching the exact S12 webhook timestamp. Meeting-notes task count is 0 because those Phase 4 proposals are still sitting unapproved in the queue - correct, since only *executed* creates count as "a task the pipeline actually produced."

## Real neural TTS (ElevenLabs) - an explicit, developer-confirmed Runs-on-Atlassian tradeoff

The browser-voice auto-pick below still wasn't natural enough - "i want a real neural tts". Unlike every other capability in this app, that means a genuine external (non-Atlassian) network call, which costs Runs-on-Atlassian eligibility the same way the email/calendar question did earlier - surfaced explicitly and confirmed by the developer before building anything, the same pattern as that decision.

- **Provider**: ElevenLabs, developer's choice, confirmed via `@elevenlabs/cli`'s own `onboard` tooling (verified it's the real, official `@elevenlabs/cli` package - maintainers at elevenlabs.io, published via the project's own GitHub Actions - before running it) and its downloaded `text-to-speech`/`setup-api-key` skill docs, so the integration is built against ElevenLabs' own current guidance rather than assumed from memory.
- **`skills/chat/tts.ts`**: calls `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}` directly via `fetch` (confirmed exact route via the CLI's own `--dry-run --debug` output) with the `eleven_v4` model ("highest quality, emotional range" per ElevenLabs' own docs) - no new npm dependency, consistent with how this app calls Atlassian's own REST APIs directly rather than through heavy SDKs. Three safe premade voices are offered (Sarah/George/Daniel - premade voices work on a free plan; Voice Library voices return 402 without a paid plan, per ElevenLabs' own guidance). Never throws: a missing/invalid key or a failed request both come back as `{ ok: false }`, which the frontend treats as "fall back to the browser's own voice," not an error.
- **The API key lives only in this Forge environment's encrypted variables** (`forge variables set --encrypt ELEVENLABS_API_KEY`), read via `process.env` in the backend resolver - never sent to or visible from the frontend. Manifest gained one `permissions.external.fetch.backend` entry (`api.elevenlabs.io`) - the one and only external egress declaration in the whole app, and the reason `forge eligibility` now reports *not* eligible for Runs on Atlassian. Forced a major version bump (v9.6.0 → v10.0.0, data-residency/egress-modification rule) plus the usual `forge install --upgrade`.
- **Frontend**: `speakText()` now tries the ElevenLabs resolver first, falling back to the already-built native-voice auto-pick if it's not configured or fails. A "Voice (neural):" dropdown replaces the browser-voice picker whenever ElevenLabs is configured (`getElevenLabsVoices` resolver reports whether a key is set), so the UI never shows a picker that wouldn't apply.
- **Hit two real setup snags live, both from account/credential handling, not the integration code**: (1) the developer's first key turned out to be invalid - the app correctly, silently fell back to the browser voice exactly as designed, which is *why* it still sounded "robotic" after the first attempt, not a bug; (2) what they had next was ElevenLabs' **Key ID** (an identifier shown in the dashboard's key list), not the secret key value itself, which most providers (ElevenLabs included) only ever display once, at creation. Both resolved by generating a fresh key and copying the value the moment it was shown.
- **Live-verified with real audio**, not just a UI check: added one diagnostic log line (`textToSpeech: ok, N base64 chars` vs the error) specifically so this could be confirmed from `forge logs` rather than guessed - watching for silence/robotic fallback isn't a reliable test signal on its own. Confirmed `textToSpeech: ok, 246932 base64 chars` - a real ~185KB ElevenLabs MP3 response, not the fallback path.
- v9.6.0 → v10.3.0 across the full arc (egress declaration, the key-rotation redeploys, and the diagnostic-logging fix for a `tsl`/ts-loader narrowing quirk that plain `tsc`/`ts-jest` didn't flag on the same code - using an `'error' in result` guard instead of `result.ok` resolved it). 279 tests passing throughout.

## A natural-sounding voice, auto-picked

"Is there a way to not get the robotic voice?" - the browser's `speechSynthesis` was never telling it which voice to use, so it fell back to whatever voice the browser happens to list first, which is usually the oldest, flattest-sounding one on the system - not necessarily the best one actually installed.

- Added a scoring function (`sortVoicesByQuality`/`pickBestVoice` in App.jsx) that prefers voices whose names suggest a newer, better engine - "Natural"/"Neural"/"Premium"/"Enhanced" (the real, noticeably-better voices Edge and macOS ship under those names), falling back to known good names (Samantha, Ava, Siri, Google's voices), then any English voice, then whatever's first. Applied automatically - no setup needed.
- Added a "Voice:" dropdown next to "Read answers aloud" so the user can override the auto-pick with their own favorite from whatever's actually installed; the choice is remembered per-browser (`localStorage`, a per-viewer convenience, not shared state).
- Live-verified: on this dev machine, Gina now auto-selects "Samantha" (a real macOS voice) instead of the generic default - confirmed directly in the rendered dropdown.
- Frontend-only, no backend/scope change - clean minor bump, v9.5.0 → v9.6.0.

## Chat can now create sprints/tasks and update issues from uploaded context; mic icon; a real Atlaskit Button bug

Direct follow-through on "use the upload feature to create the sprint automatically and update tasks as well with new context":

- **Three new chat tools**: `propose_create_sprint`, `propose_create_task`, `propose_task_update` (`skills/chat/proposeFromContext.ts`), reusing the exact same `createSprint`/`createIssue`/`comment` actions and `executor.propose()` pipeline every other write goes through - same human-approval default, nothing new bypasses the gate. The system prompt now tells the model to call these when the user or an uploaded/pasted document actually describes a sprint, task, or update, grounded only in what was actually said.
- **New evidence kind**: `Source.kind` gained `'document'` (`llm/types.ts`) - a user-supplied upload is real evidence the gate counts, but honestly labeled as never more than "weak" on its own (work.md rule 6), distinct from a Jira/Confluence read Gina fetched itself.
- **Live-verified end to end**: wrote a realistic sprint-planning notes document, pasted it into Ask Gina (see the note on the upload button below), and asked Gina to act on it. All three fired correctly - confirmed via the Overview tab's Activity feed: `createSprint on project MOBL`, `createIssue on project MOBL`, and `comment on issue MOBL-19`, all proposed by `chat:<accountId>`, nothing auto-executed.
- **Upload button limitation found**: the browser-automation tools available in this session cannot drive the real `<input type=file>` picker - the Custom UI iframe is genuinely cross-origin (confirmed via a quick `document.querySelectorAll('iframe')` check: 0 of 1 iframes were script-accessible), so neither `find`/`read_page` nor direct JS can reach into it to set `.files` on the input. Verification above was done by pasting the document's text as the chat message instead, which exercises the identical `documentContext`-equivalent reasoning path - just not the literal `FileReader.readAsText()` code, which is simple enough that this is a reasonable substitute. The test document itself is saved in this session's scratchpad if a from-a-real-file test is wanted later.
- **Chat UI**: the Speak/Stop button is now an icon (a plain inline SVG mic/stop, not an Atlaskit icon) instead of text, and "Send" is now "Ask".
- **A real bug found and fixed along the way**: `@atlaskit/button`'s default Button crashes the entire Custom UI (blank page, no console error reachable from outside the iframe) when given `iconBefore` and no children - every other Button in this app has always had text children, so this was the first time that combination was tried. Fixed by using a plain native `<button>` with the inline SVG inside instead, matching the same "plain elements, no Emotion-dependent Atlaskit internals" discipline already established for the scroll-to-bottom button and code-block copy button. Worth remembering before ever trying an icon-only Atlaskit Button again.
- No new scopes - two bumps in this round: v9.4.0 (tools) then v9.5.0 (icon-button fix), both clean minors.

## Pagination fix, more analytics, easier onboarding, redesigned chat/voice UI

Four follow-up requests, addressed together:

- **Approval queue pagination bug, actually fixed**: `kvs.query().getMany()` defaults to a 10-item page and returns a `nextCursor` whenever more exist - every scan in `store/actionLog.ts` and `store/settings.ts` was calling it once and stopping, which is exactly why the queue badge stayed stuck at "(9)" no matter how much got proposed. New `store/kvsScan.ts`'s `scanByPrefix()` follows the cursor to the end (requesting the max page size, 100, each call) and is now the one place every key-prefix scan goes through. Live-verified: the queue immediately jumped from the stuck "(9)" to a real "(27)" after redeploying, and the newly-visible `transitionIssue on issue MOBL-5` entry (proposed hours earlier, never shown before) confirmed it wasn't a fluke.
- **More analytics**: `getProjectAnalytics` gained a backlog trend (created vs. closed over 30 days, with a net-change direction), a risk-kind breakdown (overdue/no-owner/stalled/blocked counts, reusing `deliveryRisk/check.ts`'s own rules so the number in Analytics always matches Overview), and an open-work-by-issue-type breakdown. All three surfaced as new Analytics tab sections, live-verified against real MOBL data.
- **Easier onboarding**: the first-run checklist's two "type a key from memory" fields (project key, Confluence space key) are now real dropdowns of the user's own actual projects/spaces (`context/jira.ts`'s `listJiraProjects()`, `context/confluence.ts`'s `listConfluenceSpaces()`, both already covered by existing scopes - no new scope needed), with the old text field kept as a collapsed "can't find it?" fallback. Picking an option tracks/saves it immediately, no second button click. Added a visible "X of 3 steps done" progress bar and a "you're all set" completion message with next-step suggestions once all three are done. Live-verified: picked "Employee Onboarding" from the real space dropdown and watched the checklist flip to Done and the progress bar advance, in one interaction.
- **Chat/voice UI**, informed by prompt-kit's documented chat-ui components (prompt input with auto-grow, message with avatar/actions, a stick-to-bottom scroll container, a scroll-to-bottom button, code blocks) - reimplemented hand-rolled in plain React/CSS, no new npm dependency, consistent with this Custom UI's established constraints:
  - A real (if deliberately limited - no full CommonMark, no syntax highlighting) markdown renderer: bold/italic/inline code/links, bullet/numbered lists, fenced code blocks with a copy button. The system prompt's earlier "no markdown" instruction (added when replies were rendered as plain text) is reversed now that there's somewhere for it to go; TTS strips the markdown syntax back out before speaking so it doesn't read asterisks aloud.
  - Per-message Copy and (assistant-only) Read-aloud actions.
  - Stick-to-bottom auto-scroll that cancels when the reader scrolls up to re-read something, plus a floating scroll-to-bottom button while it's cancelled.
  - An auto-resizing input (grows with content, capped at 160px) replacing the fixed two-row textarea.
  - A pulsing-dots "thinking" indicator instead of a bare spinner.
  - Voice input upgraded to show live interim transcription (a pulsing dot + the partial phrase) while listening, instead of being silent until the browser finishes recognizing.
  - Live-verified: asked a real question, got back a genuinely markdown-rendered reply (bold labels, nested bullet lists) with working Copy/Read-aloud buttons and a working scroll-to-bottom button.
- No new scopes anywhere in this batch - deployed as a single clean minor bump, v9.2.0 → v9.3.0.

## Phase 7.3: a real Settings tab, and two gate features that were wired but never used

The gate's data model (`store/settings.ts`: `actionLevels`, `protectedScope`) and its scoring (`gate/outcome.ts`'s `decide()`) have existed since Phase 2.2, and `actions/executor.ts` has always read `actionLevels` into every `propose()` call - but there was no UI to ever set them, and auditing turned up a deeper gap: **nothing in the codebase ever computed `matchedProtectedScope`** - every real skill called `propose()` without it, so "protected scope" was inert plumbing, not a working feature, despite being gate-tested in isolation.

- `actions/executor.ts`'s `propose()` now computes `matchedProtectedScope` itself, once, from an exact match against `settings.protectedScope` - so every current and future skill gets real protection for free, with no risk of a skill forgetting to check. An explicit caller-supplied value still wins if given.
- Added `shadowMode` to `ProjectSettings`: when on, an action that would auto-execute is logged to the approval queue instead, with its reason noting what it would have done - a true propose-only mode for trying a new action-level setting safely.
- New Settings tab: per-action-type level selects (8 types), a comma-separated protected-scope editor, a shadow-mode toggle, and a CSV audit-log export (client-side `Blob`/`URL.createObjectURL` download, no new Forge API). New resolvers: `getProjectSettings`, `updateProjectSettings`, `exportAuditLog`.
- Verified live end-to-end: set `comment=auto` and `protectedScope=[MOBL-19]` for MOBL, saved, reloaded cold and confirmed both persisted, downloaded a real CSV with correctly quote-escaped fields, then reset MOBL back to defaults afterward so the live demo site isn't left with an unexpected auto-execute setting.
- No new scopes - deployed as a clean minor bump (v9.1.0 → v9.2.0).

## Automatic sprint creation, PR-opened transitions, advanced progress analytics, real logo

Direct follow-through on "so you don't need to move tasks in Jira or create sprints manually - sprints created from meeting notes, tasks moved from pull requests" plus "advanced analytics for progress":

- **Sprint auto-creation from meeting notes** (`actions/createSprint.ts`, `skills/meetingNotes/proposeSprint.ts`): a narrow, literal trigger by design - a meeting-notes task whose text starts with "Sprint:" (optionally "New sprint:"/"Start sprint:") proposes creating that sprint on the project's first Scrum board, through the normal `propose()`/gate pipeline (new action type, same human-approval default as everything else - "automatic" means Gina notices and proposes, not that it writes unreviewed). Uses the Jira Software Agile REST API's `POST /rest/agile/1.0/sprint` (new scope `write:sprint:jira-software`); `invert()` only deletes while the sprint is still "future" (not started) via `delete:sprint:jira-software`, refusing otherwise so a started sprint's real planning data is never destroyed. Chose this literal trigger over free-text inference because `parseDecisions()` still can't read decision text (only `state` - a pre-existing gap), and the project's "never guess intent from prose" rule rules out a fuzzier heuristic.
- **PR-opened -> In Progress, not just merge -> Done** (`skills/workSync/webhookParse.ts`, `events/vcsWebhook.ts`): added an `'opened'` event kind across all three providers (GitHub `opened`/`reopened`, GitLab `open`/`reopen`, Bitbucket `pullrequest:created`) and generalized the merge-path's status-correction logic to take any target-status list. Opening a PR against a To Do issue now proposes moving it to In Progress/In Review, the same approval-gated way merging already proposed Done - so a board now moves itself across most of a PR's real lifecycle, across GitHub, GitLab and Bitbucket, not just at the end. Live-verified on the same GitHub throwaway test repo as the original merge-path spike (see docs/spikes.md S12 follow-up): real PR opened, 200 delivery, real proposal logged, confirmed in the autonomy banner, PR then closed (not merged) and its branch deleted to keep the already-verified merge path from also firing.
- **Advanced progress analytics** (`skills/analytics/compute.ts`): a `progress` block added to `getProjectAnalytics` - a 30-day velocity trend (comparing this period's closed-issue count against the prior 30 days, not just a single snapshot), median (not just average) days-to-resolve so one old outlier issue can't skew the number, and a per-assignee open/overdue workload breakdown (reusing the staleness query's already-fetched issues, no extra Jira round trip) ranked most-overdue-first. Surfaced in the Analytics tab as a new "Progress trend" section. Live-verified against real MOBL data (honest "Not enough data yet" velocity with zero resolutions in the window, and a real per-assignee overdue breakdown).
- **Real Gina logo**: the user supplied a logo file (`gina logo.png`, a lime/magenta flower mark on dark teal, from Canva) at the repo root. Cropped the mark out of the full lockup (Python/Pillow, since ImageMagick wasn't installed) into a transparent-background 256x256 PNG (`static/main-custom-ui/src/assets/gina-mark.png`), replacing `GinaMark`'s plain colored-circle-with-"G" placeholder everywhere it's used (header, chat bubbles). Also saved a solid-background 512x512 crop at `static/app-icon.png` for whenever Phase 8's Marketplace listing needs an icon upload - not wired into the manifest itself, since `jira:globalPage`'s own `icon` field requires an absolute URL ("relative URLs aren't supported"), which this app has no public host for without adding external hosting.
- New scopes forced v9.0.0 (`forge install --upgrade` run, Runs-on-Atlassian reconfirmed); the frontend-only logo/analytics-UI work then deployed as a clean minor bump, v9.1.0.

## Autonomy visibility, follow-up nudges, and sprint health

Responding to "it's not functioning as a semi-autonomous agent, it's just there" and "send follow-up emails"/"make sprints better," plus competitive research (checked whether a Gina-like product already exists) that confirmed two things before building: Forge has no API to send arbitrary email or schedule external meetings (would need external `fetch()`, costing Runs-on-Atlassian), and a Jira comment `mention` ADF node fires `avi:jira:mentioned:comment`, which Jira emails to the mentioned person per their own notification settings - a real email, zero egress. Developer's explicit call: stay Runs-on-Atlassian; skip real email/calendar APIs.

- **Visibility fix**: a "Gina acted on its own" banner, shown above every tab, summarizing autonomous actions (`vcs-webhook-*`/`meeting-notes*` actors) from the last 7 days - reuses the Activity tab's already-fetched data, no new resolver. Verified live.
- **Follow-up nudges** (`skills/followUp/nudge.ts`): proposes an @ mention comment on every overdue/stalled issue with an assignee, through the real `propose()`/gate pipeline - human approval still required, same as every other write. `actions/adf.ts` gained `toAdfDocWithMention()`/`extractPlainText()` (mention node confirmed via current Forge docs); `comment.ts`'s `invert()` now reconstructs text generically instead of assuming a single text node, so undo still works on a mentioned comment. Verified live: proposed 19 real nudges against MOBL's actual overdue/stalled issues, all sitting safely in the approval queue (nothing sent to Jira without approval).
- **Sprint health** (`skills/analytics/sprint.ts`): uses the Jira Software Agile REST API (new scopes: `read:board-scope:jira-software`, `read:project:jira`, `read:sprint:jira-software`, `read:issue-details:jira`, `read:jql:jira` - confirmed exact routes/scopes via the API spec, not guessed). Reports completion %, days remaining, and flags "at risk" only when both elapsed-time and low-completion agree - silent (not active) when there's no Scrum board or no running sprint, same silence-by-default discipline as deliveryRisk. Verified live: MOBL correctly reports no active sprint.
- Both new skills are also chat tools (`propose_follow_ups`, `get_sprint_health`) and a new Analytics-tab section.
- Adding the new scopes forced a **major** version bump (v8.0.0) - confirmed in practice that any scope change, not just `write:*`, triggers this, correcting an earlier assumption in this doc. `forge install --upgrade` was required and run. Runs on Atlassian eligibility reconfirmed after.
- 20 new tests (`sprintHealth.test.ts`, `followUpNudge.test.ts`, plus comment/chat additions), 214 total passing.

## Decision: Claude stays the LLM, not an open-source Hugging Face model

Asked directly whether Gina should use an open-source Hugging Face model "that's accurate for the job" instead of Claude. Checked first, not assumed: Forge's native `llm` module only supports Claude - there is no built-in way to call a Hugging Face model without an external `fetch()` call, and any external fetch (other than Atlassian's own APIs) forfeits this app's Runs-on-Atlassian eligibility, which has been deliberately preserved at every deploy so far (most recently reconfirmed right after the v7.2.0 webhook deploy above). Presented this trade-off to the developer directly; their explicit answer was **keep Claude**. This is a settled decision, not an open question - don't revisit it without the developer raising it again. (In practice, `llm/wrapper.ts`'s Claude-backed `callLlm()` still has no real caller yet beyond the `llmSpike` debug button; the Phase 6 depth skills are the more likely first real use.)

## Analytics expansion: forecasting, team contribution, and Codegeist third-party-API compliance check

Responding to "expound analytics and add forecasting... different ways of seeing how the team works, does this also log everyone's work if needed?" plus a pasted copy of the competition's third-party-API rules.

- **Sprint forecast** (`skills/analytics/sprint.ts`): `projectedCompletionPercent` is a plain linear projection (`completionPercent / elapsedFraction`), left `undefined` before 15% of the sprint has elapsed - too little signal to extrapolate from, same silence-by-default discipline as the rest of this app. Explicitly not a model; the UI copy says "a simple projection... not a guarantee."
- **Backlog clearance forecast** (`skills/analytics/compute.ts`): `backlog.forecast` projects a clearance date (`daysToClear`) only when the 30-day net change is genuinely negative; `{ clearing: false }` otherwise rather than guessing a date that would never come.
- **Team contribution view** (`contributionByAssignee`): issues closed per person over the last 30 days - the throughput complement to the existing `workloadByAssignee` (open-work) view. Answered the developer's direct question honestly: this *is* new per-person visibility that didn't exist before, distinct from Gina's own action log (which only records Gina's own writes, not team members' activity) and from Jira's own existing per-issue history (which anyone with project access could already see). Built and labeled as a plain workload/throughput view, deliberately not a ranked "leaderboard" - rows aren't numbered, and the copy says so.
- **Frontend chart**: a horizontal bar per assignee (`ContributionBars`), built following the dataviz skill's method - single series needs no legend, bar capped under the 24px spec with a rounded data-end at the bar's tip (not the baseline), value as a direct label at the tip instead of a hover-only tooltip (there are only ever a handful of rows), using the app's existing `color.background.accent.teal.bolder` token as the one sequential hue rather than introducing a second, competing blue.
- **Scheduled report, deferred narrower than asked**: the developer asked whether Gina "sends an automatic report when needed on any given timeframe" - answer was no, the only scheduled job today is the hourly meeting-notes scan. Asked where a report should land (Confluence page vs. mention-comment vs. both vs. not yet); developer chose an auto-updated Confluence page. Not yet built as of this entry - captured as a pending task, not implemented in this pass.
- **Codegeist third-party-API rules check**: walked the four practical constraints in the pasted rules against the existing ElevenLabs integration - confirmed "ElevenLabs" never appears in user-visible UI (only in code comments/internal identifiers, confirmed via grep; the picker only ever shows "Voice (neural)" and plain voice names), confirmed the existing graceful native-voice fallback already satisfies "don't leave judges stuck at a login" (no key configured = full app, just without the neural voice), confirmed the app is clearly not a thin wrapper (TTS is one minor feature in a much larger Jira/Confluence-centered app), and flagged the one real gap: no written judge-facing instructions existed yet about the ElevenLabs fallback. Closed that gap with `docs/demo-video-script.md`'s pre-recording checklist and script notes (not a full Phase 8.5 judge-instructions doc yet - that's still open).
- **Demo video script** (`docs/demo-video-script.md`): a concrete, timed (4:30, under the 5:00 limit) script grounded only in what this file's "What works" section below actually confirms - not the blueprint's aspirational outline. Explicitly calls out never showing ElevenLabs' name/logo on screen.
- Deployed to development (v10.4.0) and, on request, packaged to the Forge **production** environment (v2.0.0 - production has its own separate version track) - not yet installed on any site; `forge install list` confirms the only live installation remains the development environment on the existing dev site.
- 6 new tests (2 sprint forecast, 4 compute.ts: backlog forecast x2, contributionByAssignee x2), 285 total passing.

## Swapped the voice: Sarah → Bella (v11.18.0 dev, v3.3.0 prod)

"I don't like the current one but it needs to be of a woman, warm and reassuring."
Didn't guess from third-party voice-ID mirrors (several disagreed with each other on
voice descriptions, confirmed while investigating - e.g. Matilda is NOT actually
described as "warm" on the real account). Instead queried ElevenLabs' own `/v1/voices`
endpoint directly, live, through a temporary diagnostic added to the already-working
`textToSpeech` resolver (using the key that's already configured server-side, never
exposed to me or the frontend), triggered via a real "Read aloud" click in the browser
on the dev site, then read back via `forge logs`.

- That gave the real, current, authoritative premade-voice list for this account - 20
  voices with their actual names/genders/descriptions, not assumptions.
- Sarah's own description ("confident and warm, mature quality and a reassuring,
  professional tone") is textually the closest match to "warm and reassuring," but the
  developer has heard her and doesn't like the sound, so she's out regardless of the text.
- Picked **Bella** (`hpp4J3VqNfWAUOO0d1Us`) from the real candidates - "warm, bright,
  and professional... a deliberate, rhythmic pace that makes it highly intelligible and
  engaging for long-form listening," which is also literally what Gina needs this
  voice for (reading out full chat replies).
- Removed the temporary diagnostic code afterward - no debug logging ships.
- Verified live end-to-end after redeploying: a fresh "Read aloud" click produced a
  fast, successful `textToSpeech: ok, 18448 base64 chars` with Bella's voice ID.
- 309 tests passing, lint clean, deployed to both environments.

## Fixed: ElevenLabs silently falling back to the robot voice (v11.14.0 dev, v3.2.0 prod)

"The voice feature for read aloud isn't working anymore... falling back to robot voice."
Root-caused via `forge logs`, not guessed: zero successful `textToSpeech` calls in the
recent window, but two `Function timed out. Limit of 25.00 seconds` entries at the exact
times tested. `speakText()` already treats any ElevenLabs failure (including a timeout) as
"fall back to the browser voice" by design - so the fallback working correctly was exactly
what was masking the real problem, same pattern as the very first "robotic voice" report
earlier in this build (that time it was an invalid key; this time it's latency).

- `skills/chat/tts.ts`'s `DEFAULT_MODEL_ID` was `eleven_v4` ("highest quality, emotional
  range" per ElevenLabs' own docs) - fine for short replies, but a long chat answer's
  synthesis time can exceed Forge's hard 25-second function execution ceiling, which no
  amount of code on this side can extend.
- Switched to `eleven_flash_v2_5`, ElevenLabs' own documented low-latency model (~75ms),
  confirmed via their current docs (not assumed) since model availability/recommendations
  change over time. Slightly less expressive audio in exchange for synthesis that reliably
  finishes before the platform kills the function.
- 309 tests passing (one updated assertion for the new `model_id`). Deployed clean as a
  minor bump on both environments - dev v11.13.0 → v11.14.0, production v3.1.0 → v3.2.0,
  no scope change.
- Also surfaced while investigating: production genuinely has zero log entries ever -
  confirms (again) it isn't installed on any site yet, so "prod" in a bug report can't
  currently mean a live test; worth the developer double-checking which environment they
  actually tested against.

## Closed the one real Jira-notification gap: a brand-new issue has no watchers (v11.13.0 dev)

"All things in the queue, whether auto, proposed etc should appear in the notifications for
Jira, once approved." Checked each action type against Jira's own notification scheme rather
than assuming: `comment`/`transitionIssue`/`assign`/`setDueDate`/`linkIssues` all write to an
*existing* issue's changelog through the standard REST API, so Jira's own notification scheme
already fires for watchers/assignee/reporter once executed - true whether the gate said `auto`
or a human approved it later, no code needed. The one real gap: `createIssue` creates a
brand-new issue nobody is watching yet, so nothing in Jira's scheme would ever fire for it.

- **`createIssue.execute()`** now takes an optional `mentionAccountId` and, once the issue (and
  its sprint placement) is settled, posts a real `@mention` comment via the same guaranteed-
  notification mechanism `followUp/nudge.ts` already uses - a real Jira email, not dependent
  on a watcher list that doesn't exist yet. Best-effort: a failed notification doesn't fail
  the already-real issue creation, same discipline as the sprint-placement fallback next to it.
- **`meetingNotes/propose.ts`** threads `task.mentionAccountIds[0]` through as this field -
  the @ mention a note already captured was previously only buried as text in the issue
  description, where nothing could notify anyone from it.
- 309 tests passing (3 new in `actions.test.ts`, 1 updated in `meetingNotesPropose.test.ts`).
  Deployed dev clean as a minor bump (v11.12.0 → v11.13.0) - no new scope (comment-posting
  already used `write:jira-work`).

## Fixed: approved actions never reached the notifications banner (v11.12.0 dev)

"It's not bringing notifications... when approving the queue, anything Gina does should be
in the notifications." Root cause: the banner under the header (`AutonomyBanner`) explicitly
filtered to only `vcs-webhook-*`/`meeting-notes*` actors - a human's own approval from the
queue was deliberately excluded by that filter, even though it executed correctly and showed
up in the Activity list underneath. Renamed to `NotificationsBanner` and broadened the filter
to every `status: 'executed'` entry in the last 7 days, human-approved or automatic, each with
a real link (`activityLinkFor()`) and an "approved"/"automatic" lozenge to tell them apart.
306 tests passing. Deployed dev clean as a minor bump (v11.11.0 → v11.12.0).

## Every approved/automatic action links to real evidence; tour glow; VCS card styling (v11.11.0 dev)

- **"All approved things should have a link... so there's a trail of what has happened."**
  The persistent Activity trail (`listRecentActivity()`, already comprehensive - every actor,
  human or autonomous, already showed up there) now resolves a real `router.open()` link per
  row via a new shared `activityLinkFor(entry)` - the real issue key for a created issue, the
  board for a created sprint (Jira has no single-object sprint URL, so this is honest about
  linking to where the sprint actually lives rather than inventing one), or the existing
  issue/page for every other action type. Automatic entries (`vcs-webhook-*`/`meeting-notes*`)
  now carry a visible "automatic" lozenge so the trail distinguishes them from a human approval
  at a glance, not just by reading the actor string.
  - Needed one backend fix to make this reliable: `executor.ts`'s two "executed" log-entry
    writes only ever stored `inverse`, never the original `input` - so a sprint's board id
    (only present in `input.originBoardId`) was invisible once an action moved past "proposed".
    Both paths (auto-execute and human `approve()`) now persist `input` too.
  - The approval queue's own just-approved message now reuses the same `activityLinkFor()`
    helper instead of its own separate (and incomplete) link logic.
- **Tour CTA now actually glows** while unseen - a `@keyframes` pulse on the banner's shadow,
  scoped to the branch that only renders when `!tutorialSeen`, so it stops the moment the tour
  is done (no separate on/off logic needed - the banner that carries it simply stops rendering).
- **VCS instruction cards restyled** - a colored top accent + numbered-circle steps instead of
  a plain bordered box with a browser-default list marker. Deliberately plain accent colors,
  not either provider's actual brand palette or logo - the submission rules bar third-party
  trademarks from anything judge-facing.
- 306 tests passing (2 new, covering `input` now persisting on both executed-entry paths).
  Deployed dev clean as a minor bump (v11.10.0 → v11.11.0) - no new scope.

## Chat proposals surface in the UI; composer, VCS page, and remaining unstyled controls polished (v11.7.0 dev)

- **"Ensure actions can be taken from the chat and actioned or added to queue"** - verified the backend path was
  already correct (every propose_* chat tool goes through the real `executor.propose()`, already tested), then
  closed the real gap: `chatSend` only ever returned plain reply text, with nothing telling the frontend a
  write had actually happened. `respond()` now returns `{ text, proposedCount }` - `countProposals()` reads
  each tool's own result shape (`check_work_sync`'s `proposed: true`, `propose_follow_ups`' `proposed[]`
  length, the three `propose_create_*`/`propose_task_update` tools' `ok && actionId`) rather than guessing
  from prose. The chat now shows a "N action(s) added to the Approval queue - view it" pill under the
  message that caused it, which jumps straight to that tab and refreshes the queue badge immediately
  instead of waiting for the next poll.
- **Composer restyled** as one pill-shaped bar (textarea borderless inside it, soft shadow) instead of a
  bordered textarea sitting next to a separate circular mic button.
- **VCS connections page now has real instructions** - a card per platform (GitHub/GitLab/Bitbucket Cloud)
  with the exact steps their own webhook settings screens ask for, including the one easy-to-miss detail
  (leave the provider's own Secret field blank - Gina's secret is already in the URL path). Added a proper
  "Copy URL" button instead of relying on click-to-select.
- 303 tests passing. Deployed dev clean as a minor bump (v11.6.0 → v11.7.0) - no new scope.

## Shared project selector; unmatched PRs auto-create a task (v11.3.0 dev)

- **One project selector, not three.** `statusProjectKey` lifted to `App()` with a
  single `listJiraProjects` fetch; a `ProjectSelect` dropdown now sits under the
  header ("main page"), and Overview/Analytics both read/write that same state
  instead of owning independent "type a key" fields - change it anywhere, all three
  stay in sync. Analytics now auto-reloads on project change instead of only on mount.
- **Ask Gina's sample prompts reflect the loaded project** (`buildSampleChatPrompts`)
  instead of a hardcoded "MOBL" - still just examples; any tracked project remains
  askable by name, noted directly in the UI copy.
- **A PR that matches no real Jira issue now auto-creates a task for it**, not just
  silently drops - `events/vcsWebhook.ts`'s `proposeStatusCorrection`/
  `proposeCommitComment` now report whether they matched a real issue; when a PR
  (opened/merged) matches nothing, `proposeNewTaskForPr` proposes a new task (through
  the same gate as everything else) in the one tracked project, if exactly one is
  tracked - deliberately silent with zero or several, rather than guessing which
  project a stray PR belongs to. `createIssue.execute()` already adds it to the
  active sprint on its own (see the earlier board-landing fix).
- 301 tests passing. Deployed dev clean as a minor bump (v11.2.0 → v11.3.0) - no new
  scope. Not yet pushed to production this round.

## Confluence as a real context source (v11.0.0 dev, v3.0.0 prod) - new scope

"We need a connection to confluence and get all the context from there as well."
Previously Gina could only read one *specific* Confluence page a trigger already
knew about (meeting notes) - no way to find a relevant one for an open-ended
question.

- **`searchConfluencePages(queryText, limit)`** (`context/confluence.ts`): CQL
  full-text search (`/wiki/rest/api/search`), returns title/excerpt/url per match.
  Needs a **new scope, `search:confluence`** - forced a major bump (v10.9.0 →
  v11.0.0 dev, v2.1.0 → v3.0.0 prod) and `forge install --upgrade` on the dev site.
- **New chat tool** `search_confluence_pages` in `respond.ts` - system prompt tells
  the model to reach for it on documentation-shaped questions (runbooks, decisions,
  requirements) instead of guessing, same evidence discipline as every Jira tool.
- **Fixed the leftover `route: hello-world`** on the Confluence global page -
  cosmetic only, renamed to `gina-home`.
- 298 tests passing.

## Issues now land on the board, trackable boards, single female voice (v10.9.0)

- **Bug fix**: `createIssue.execute()` only created the issue, never added it to a
  sprint, so new issues sat invisible in the backlog on any Scrum board (looked like
  "approval queue items never reach the board"). Now adds the new issue to the active
  sprint of the project's **tracked board** when one exists (`getActiveSprintForTrackedBoard`,
  `addIssueToSprint` in `context/jira.ts`) - best-effort, falls back to the backlog
  silently on any error rather than failing the whole approval.
- **Clarity + link**: proposals now carry a `preview` string ("will land in the active
  sprint X" / "no active sprint, goes to the backlog"), shown in the queue before
  approval. After approval, the queue message shows the real issue key as a
  `router.open('/browse/KEY')` link (Forge bridge, not a plain `<a>` - the Custom UI
  iframe's sandbox blocks real navigation).
- **Board tracking**: `ProjectSettings.boardId` + a `listBoardsForProject` resolver +
  an onboarding `BoardPicker` let a person pick which of a project's actual boards
  (not typed from memory) Gina uses - `getActiveSprintForTrackedBoard` prefers it over
  guessing "the first board the API lists." Deeper board-native JQL filtering (via the
  board's own saved filter) would need a new scope (`read:board-scope.admin:jira-software`,
  a reconsent) - not added without asking first.
- **One voice, no picker**: "let's just have the female voice only, no options to
  choose." `ELEVENLABS_VOICES` trimmed to Sarah only (was always the default anyway);
  both voice `<select>` dropdowns removed from the chat tab. The native-voice fallback's
  auto-pick now scores known female voice names far above quality hints, and actively
  down-scores known male names - there's no UI override left, so the auto-pick has to
  get gender right on its own.
- 293 tests passing. Deployed dev clean as a minor bump (v10.9.0) - no new scope.

## Chat history capped at 20 messages sent to the model; upload icon and voice selects restyled

"Set the questions to be short so that tokens don't run out" (on the chat interface, not
this conversation) - `skills/chat/respond.ts`'s `respond()` was pushing the *entire*
conversation history onto every call, unbounded, so token usage per turn grew linearly
with how long a chat got.

- **`MAX_HISTORY_MESSAGES = 20`**: `respond()` now sends only `history.slice(-20)` to the
  model - the frontend still keeps and displays the full conversation; only the model's
  context window is trimmed. New test in `chatRespond.test.ts` confirms a 30-message
  history is cut to the most recent 20. 286 tests passing.
- **Upload icon**: the document-upload control was plain underlined text with no icon at
  all - added `UploadIcon` (an upload-arrow-into-tray glyph, same inline-SVG pattern as
  `MicIcon`/`StopIcon`) and shortened the label to "Upload document" (the file-type list
  moved to a `title` tooltip instead of inline text).
- **Voice selects restyled**: both the "Voice (neural)" and native "Voice" `<select>`
  elements were bare OS dropdowns with minimal padding. New `chipStyle()`/`selectStyle()`
  helpers give the whole control row (upload, read-aloud checkbox, voice pickers) a
  consistent bordered "chip" look with a custom chevron on the selects, replacing the
  native dropdown arrow, instead of looking like several unrelated controls.

## The browser-voice fallback is back - "the credits will have refreshed"

Reversed the entry immediately below this one. Developer's call: restore the native-voice
fallback now that ElevenLabs credits are expected to have refreshed, rather than leave
read-aloud unavailable whenever the key is missing, rate-limited, or out of credits.

- `speakText()` tries ElevenLabs first, falls back to `window.speechSynthesis` on any
  failure (missing key, lapsed credits, a thrown request) - restored to the original
  design from the "Real neural TTS" entry further down, not a new design.
- All the native-voice code removed in the previous entry is back: the voice-quality
  heuristic, `voices`/`voiceName`/`selectedVoice` state, the `voiceschanged` listener, the
  native "Voice:" dropdown, `handleVoiceChange`. Kept from the ElevenLabs-only pass: the
  `speakError` state in `MessageActions` surfacing a message in the rare case neither path
  can produce audio (no key *and* no browser `speechSynthesis` at all).
- **This re-validates the Codegeist compliance claim** from the "Analytics expansion"
  entry above - the native-voice fallback satisfying "don't leave judges stuck at a
  login" is accurate again. `docs/submission.md` and `docs/devpost-story.md` were updated
  back to describe the fallback.
- Deployed clean as a minor bump (v10.6.0 → v10.7.0).

## Read-aloud is now ElevenLabs-only - the browser-voice fallback was removed (reversed below)

Developer's explicit instruction: "for read aloud, disable the browser speech and only use
eleven labs." This is a real behavior change, not just cleanup, and it **supersedes** the
Codegeist compliance note above about the native-voice fallback satisfying "don't leave
judges stuck at a login" - that claim no longer holds for read-aloud specifically, and the
submission docs (`docs/submission.md`, `docs/devpost-story.md`) have been corrected
accordingly.

- **`speakText()`** no longer falls back to `window.speechSynthesis` on a missing key or a
  failed ElevenLabs call - it throws instead, so callers can surface the failure rather than
  silently (and misleadingly) downgrading to the robotic voice this feature was built to
  replace.
- **The "Read aloud" button, the "Read answers aloud" checkbox, and auto-speak-after-reply
  are all gated on `elevenLabsConfigured`** instead of browser TTS support - they simply
  don't render without a key configured, rather than rendering a control that would do the
  wrong thing.
- **All native-voice code removed as dead**, not left behind: the voice-quality-scoring
  heuristic (`VOICE_QUALITY_HINTS`/`scoreVoice`/`sortVoicesByQuality`/`pickBestVoice`), the
  `voices`/`voiceName`/`selectedVoice` state and the `voiceschanged` listener, the native
  "Voice:" dropdown, and `handleVoiceChange` - none of it has a caller left once
  `speechSynthesis` is never invoked.
- **Net effect**: without an ElevenLabs key, Gina's chat is text-only (as it always was for
  everything but voice) - every other feature, including speech-to-text *input*, is
  unaffected; only the voice *output* path lost its fallback.
- Deployed clean as a minor bump (v10.5.0 → v10.6.0), confirming no scope/egress change -
  expected, since this only removes code paths, adding nothing new.

## Richer document upload: PDF and .docx, parsed entirely client-side

Responding to "add a richer document upload, like pdf and word" - the chat tab's upload previously only read `.txt`/`.md`/`.markdown` via `FileReader.readAsText()`, which silently produces garbage on a binary PDF or `.docx` (neither is plain text).

- **`documentParse.js`** (new): a single `extractDocumentText(file)` entry point dispatches by extension - `.pdf` through `pdfjs-dist` (`getDocument()` + `getTextContent()` per page, joined with blank lines between pages), `.docx` through `mammoth`'s `extractRawText()`, `.doc` (the old binary Word format) explicitly rejected with a message telling the user to save as `.docx`/`.pdf` instead of silently mis-reading it, and everything else falls back to the original plain-text read - so the existing `.txt`/`.md` path is unchanged.
- **Both libraries run entirely in the browser**, bundled by Vite into the app's own static assets - no new backend call, no new manifest permission, no Runs-on-Atlassian impact. The PDF worker (`pdf.worker.min.mjs`) is imported via Vite's `?url` suffix so it's served from the app's own origin, not fetched externally.
- **`App.jsx`**: `handleFileChange` is now async (parsing a PDF/docx takes a moment, unlike the old synchronous read) - added a `docLoading` state with a small spinner ("Reading document...") while it runs, and parse failures (a scanned/image-only PDF with no extractable text, a corrupted file, an old `.doc`) surface through the existing `error` SectionMessage rather than silently producing an empty/garbled `documentContext`. The upload label and the file input's `accept` both updated to list all four formats.
- **No backend change at all** - `chatSend` and the propose-from-context tools already treated `documentContext` as opaque text regardless of where it came from, so the extracted PDF/docx text slots in exactly like a pasted-in plain-text document did.
- Deployed clean as a minor version bump (v10.4.0 → v10.5.0) - confirms no new scope/egress was introduced, as expected for a frontend-only change. Bundle size grew meaningfully (`pdfjs-dist` + `mammoth` added roughly 1MB to the main bundle, plus a ~1.3MB separate worker asset) - a real tradeoff for a Custom UI iframe's initial load, accepted since parsing real documents outweighs it here.
- **Not yet independently verified live** - same cross-origin-iframe limitation documented earlier blocks browser automation from driving the native file picker to test a real PDF/docx upload end to end; needs the developer's own test.

## What works / what's partial / what's cut

- Works: app installs and renders a Custom UI global page in both Jira and Confluence on the dev site, now with real Atlassian Design System components (tabs, lozenges, badges, section messages), a single consistent teal "Gina" identity mark, and connected/divided layouts in place of a generic repeated-card look; the landing copy explains Gina is an agent and what it does, up front, not tab-gated; a default-first "Ask Gina" chat tab answers real project-status/delivery-risk/work-sync questions through a genuine tool-use loop over the same skills the Rovo agent uses, proactively pulling in delivery risks and the real approval-queue count for open-ended questions, with speech-to-text, developer-confirmed working text-to-speech, and plain-text/Markdown document upload, verified live with real, correct, detailed answers; a guided tour (not a static card grid) walks a new user through the real tabs in context, auto-launched on first open and replayable; a first-run checklist walks a new user through tracking a project, setting a notes space, and trying a real (self-cleaning) sample issue - verified live end to end, including confirming the sample issue was genuinely deleted afterward; Graph queries succeed as the user; the event router reliably catches and de-duplicates Jira issue and Confluence page events; the meeting-notes parser correctly extracts tasks, mentions and decisions from a real page; Gina now reacts automatically (no chat, no polling) to a real merged GitHub PR via its own static web trigger, confirmed end to end on a live repo.
- Partial: the Graph's curated `jiraWorkItemDevelopmentArtifacts` query returns null edges for issues that mix real VCS links with legacy/synthetic linked-work-items; needs defensive handling, not full trust. The decision parser only knows how to read a decision's `state`, not its text content yet (needs a page with real decision text to verify against). The new VCS webhook's GitLab/Bitbucket Cloud parsing is code-complete and unit-tested but not yet confirmed against a real webhook from either provider - only GitHub has a live round trip. The Ask Gina chat tab's speech-to-text control renders correctly and relies on a standard, broadly-supported Web API, but a real microphone-in round trip hasn't been independently exercised in this session (not something browser automation can confirm) - text-to-speech has been confirmed working by the developer directly. Document upload now also parses PDF (`pdfjs-dist`) and `.docx` (`mammoth`) client-side (see below), but a real file-picker round trip for either format hasn't been independently exercised in this session - the Custom UI iframe is cross-origin, so browser automation can't drive the native file picker (same limitation as the original plain-text upload verification).
- Cut: relying on `/rest/dev-status/1.0/` for development info (S10 said no); direct real-time Bitbucket PR triggers via a Forge-native Bitbucket `trigger` module in this app (S6 said no — hard platform rule; the new static-webtrigger approach above sidesteps this by never using a Forge Bitbucket scope at all); swapping Claude for an open-source Hugging Face model (developer's explicit decision, see above).

## Developer tools hidden in production, VCS tab simplified then reverted, user guide added

- **Developer tools tab** now hidden automatically whenever Gina detects she's running in a
  production environment (`context.environmentType === 'PRODUCTION'`, read via a new
  `getEnvironmentType` resolver - nothing to configure per install). Confirmed live: still
  shows on the dev site, correctly absent on the production install.
- **VCS connections tab**: tried consolidating the three platform cards into a single
  dropdown-picker ("Connect your code platform"), then tried adding a "Go to GitHub/GitLab/
  Bitbucket" button using `router.open()` - reverted both per developer feedback (a true
  one-click "connect, pick a repo, done" OAuth flow is a much larger build requiring the
  developer to register an OAuth app on each platform first, new egress permissions, and a
  real repo-picker UI; out of scope for today). Back to the original three side-by-side
  instruction cards, no buttons - the one real connection (a single URL + secret shared by
  all three providers) is unchanged.
- **`docs/user-guide.md`** added - a full walkthrough of every tab plus a troubleshooting
  section (empty project dropdowns, the robotic-voice fallback, issues not reaching a board,
  webhooks not firing, Jira's own notifications vs Gina's, Confluence context gaps,
  mismatched project keys in uploaded documents). Linked from the README and, so it's
  reachable from inside the app itself, as a link in the always-visible header
  (`AppHeading`) pointing to the doc's GitHub page.
- 309 tests passing, lint clean. Deployed clean on both environments across these changes;
  final versions dev v11.26.0, production v3.12.0.

## User guide now renders natively inside the app, not just linked out to GitHub

"We can't have this resolving on Atlassian?" - fair: linking out to a public GitHub page
meant leaving Jira entirely, and depending on that repo staying reachable. Added a `Help`
tab (hand-ported from `docs/user-guide.md`, same content, same reference sections and
troubleshooting list) rendered directly in the Custom UI with the app's own components -
nothing external, nothing that can go stale relative to what judges actually see. The
header's "User guide" link now jumps straight to this tab (`setSelectedTab(7)`) instead of
opening GitHub. Verified live: the tab renders correctly and the header link jumps to it.
309 tests passing, deployed clean - dev v11.27.0, production v3.13.0.

## Webhook secret partly masked on screen; added PRIVACY.md and TERMS.md for distribution

- The VCS connections tab's webhook URL was shown in full plain text, including its
  embedded secret (the one credential displayed on screen anywhere in the app) - a screen
  share or recording would leak it. Added `maskWebhookUrl()`: shows the base URL and the
  secret's first/last 4 characters, masks the rest. "Copy URL" still copies the real, full
  value - only the on-screen display changed. Verified live after ruling out what first
  looked like a caching issue.
- Confirmed (by reading `store/vcsWebhook.ts`): the webhook secret is a random UUID,
  generated lazily per installation and stored in that installation's own isolated Forge
  KVS storage - genuinely unique per install, including between dev and production on the
  same site, and unaffected by rotating any other install's secret.
- Added `PRIVACY.md` and `TERMS.md` for the Developer Console distribution form's required
  Privacy policy field (and optional Terms of service). Checked the actual personal-data
  question honestly rather than assuming: the action log stores the Atlassian account ID
  of whoever approves/rejects/undoes each action, and onboarding state is also keyed by
  account ID - both persist for as long as the app is installed, not just 24 hours, and the
  distribution form's own help text names AccountID as the textbook example of personal
  data for that question. The correct answer is "Yes," not the form's default "No."

## Approval queue cards now explain what's actually happening, not just policy jargon

"Add more information regarding the lists, so that one knows what is happening after
looking there." Found the real gap: each pending entry already persisted `input` and
`sources` (confirmed in executor.ts's propose()), but the queue card only ever showed the
gate's own `reason` text - which explains why an item needed approval (policy/evidence
scoring), never what the write itself actually does.

- Added `describeAction(entry)` - a plain sentence per action type built from `entry.input`
  ("Move MOBL-58 out of \"To Do\" to a new status.", "Comment on MOBL-21: \"...\"", etc.),
  covering all eight action types.
- The target (issue/sprint/page) is now a real link, reusing the same `activityLinkFor`
  helper the Activity feed and post-approval toast already use - was plain text before.
- Added a "Based on:" line listing every source backing the proposal, each one a real link
  (a pull request's real URL for VCS-triggered proposals, the issue/page otherwise) -
  evidence that was already being collected and stored, just never surfaced.
- Relabeled "Reason:" to "Why it needs approval:" to disambiguate it from the new
  description line, since both now coexist.
- Verified live on the dev site across several real action types (transitionIssue,
  comment, createIssue) - each card is now self-explanatory without needing to click
  through to Jira first.
- 309 tests passing, deployed clean - dev v11.31.0, production v3.15.0.

## Fixed: new approval-queue proposals had no deliberate sort order at all

"The current pull requests aren't showing in the approval queue after i manually merge."
Root-caused by actually finding the item: merging PR #6 (MOBL-2) genuinely produced a
`transitionIssue` proposal (confirmed via `forge logs`: "proposed status correction MOBL-2
propose"), but it was sitting at position 31 of 32 in the queue - `listPendingActions()`
had no sort at all, returning `scanByPrefix()`'s arbitrary KVS order, unlike
`listRecentActivity()` right next to it, which already sorts newest-first.

- Added the same newest-first sort to `listPendingActions()`.
- Added a "Sort by" control (Newest first / Oldest first) to the Approval queue tab itself,
  since the developer asked for a real sort control, not just a fixed default.
- Verified live: the MOBL-100 pull request (see below) now appears as the very first card
  in the queue immediately after creating it, with no scrolling needed.

## Demo pull requests: MOBL-100 (no match -> auto-create fallback, confirmed live)

Added one more PR to `codegeist-sample-project` (`feature/mobl-100-rate-limit-login`,
base `dev`) for MOBL-100 - a key that doesn't exist in the real MOBL project. Confirmed via
`forge logs` this correctly took the "no match" fallback path (`proposeNewTaskForPr`) rather
than a status correction: "proposed new task for unmatched PR MOBL propose" - exactly the
intended behavior when a PR references a key that isn't real and exactly one project is
tracked, not a bug.

309 tests passing, deployed clean - dev v11.32.0, production v3.16.0.

## Added a multi-project status export report

"Add an export report as well, you can do check which projects to scope for the project
status." A new "Export report" section on the Overview tab, below Delivery risks - a
checkbox per real project in the account (reusing the same `listJiraProjects` list every
other picker already uses), defaulting to whichever project is currently loaded, letting a
developer bundle several projects into one combined report instead of exporting one at a
time.

- New `src/skills/status/report.ts`: `toProjectStatusReportCsv()`, a pure function (4 new
  tests) producing a two-section CSV - a project-status summary table, then a delivery-risk
  detail table - from the same `getProjectStatus()`/`getDeliveryRisks()` reads the Overview
  tab and `getGinaHomeStatus` already use, just scoped to a chosen set of projects instead
  of one.
- New `exportProjectStatusReport` resolver, same download pattern as the existing audit-log
  CSV export (Blob + object URL + a synthetic click).
- Verified live: the checkbox grid lists every real project in the account, and clicking
  Export report with MOBL selected completed cleanly with no error.
- 313 tests passing (309 + 4 new), deployed clean - dev v11.34.0, production v3.18.0.

## transitionIssue proposals now show the real target status; WIP-aware merge handling

- Fixed the vague "Move MOBL-58 to a new status" card text: the target status name
  (`transition.toName`, already returned by `findTransitionTo()`) was computed at
  propose-time but never stored - only the raw numeric `transitionId` was. Added
  `targetStatusName` to `TransitionIssueInput`, threaded through both call sites (the VCS
  webhook handler and the work-sync skill), so cards now read "Move MOBL-58 from 'To Do' to
  'In Progress'."
- "Check comments and the name of the commit to determine the status to move, either in
  progress or done": a merged PR whose title/description/branch name is explicitly marked
  WIP/draft/"do not merge" now proposes moving the issue to In Progress rather than Done -
  honoring the author's own stated intent over the generic "merge means done" assumption.
  Deliberately narrow (a short, unambiguous keyword list - `isMarkedWorkInProgress()`), not
  a general free-text intent classifier, to keep the webhook's existing reliability (the PR
  lifecycle event stays the primary signal; this only overrides the one specific mismatch).
- Reset the onboarding/tour state again on both environments (same per-account
  `tutorialSeen` flag as before, nothing else touched) after this session's testing left
  both showing "already seen."
- 322 tests passing (9 new), deployed clean - dev v11.40.0, production v3.26.0.

## Pull request evidence now shows the real PR title, not just "pull request"

"Anything from the PRs should be specific, to help move the cards properly." The Approval
queue's "Based on:" line for a VCS-triggered proposal just said the generic word "pull
request" - the PR's own title was already being read off the webhook payload at propose
time, but discarded in favor of its URL (used only as the id/link). Added an optional
`label` field to `Source` (every other kind's id already reads fine on its own; only
pull-request's doesn't, since its id is a URL) and populated it with the real PR title at
all three call sites that create one. The queue card now shows "PR: <real title>" as a
clickable link to the actual pull request, instead of a bare generic label.

322 tests passing (2 updated for the new field), deployed clean - dev v11.41.0, production
v3.27.0.

## Approving a transitionIssue now recreates the issue if it's gone, instead of failing

"If the issue had not been created, it should be created, when approving the
transitionIssue bit." A transitionIssue proposal can outlive the issue it names - by
approval time, the issue may never have existed (a PR referenced a key that was never
real) or have been deleted since. Previously this just failed the approval with a 404.

- `transitionIssue.execute()` now checks for a 404 specifically and, when found,
  recreates the issue in the same project (Jira assigns a new key - there's no way to
  force the original one) and, if the proposal named a target status, moves it straight
  there, instead of leaving the approval dead on arrival.
- `executor.ts`'s `approve()` and the auto-execute path in `propose()` both now refresh
  the logged `target` to the recreated issue's real key when this happens - without this,
  every link built from that entry (Activity feed, "view it" links) would keep pointing at
  a key that was never real.
- 326 tests passing (4 new), deployed clean - dev v11.42.0, production v3.28.0.

## First-run checklist now covers all four compulsory setup steps, not three

"Update first run checklist to show all compulsory steps for the app to run." The
checklist tracked Track a project / Meeting notes space / Try Gina (3 of 3), but VCS
connection - a whole tab's worth of real one-time setup, needed for the PR-driven
automation capability - had zero representation in onboarding at all.

- Added a 4th checklist item, "Connect a code platform," with a genuine, verifiable
  completion signal rather than a guess: `recordWebhookReceived()` stores a timestamp in
  KVS the moment any webhook request passes the secret check (events/vcsWebhook.ts),
  exposed via `getFirstRunState`'s new `lastWebhookReceivedAt`. Secret *existing* was never
  proof anyone had pasted the URL anywhere real; a webhook that actually arrived is.
  Explains plainly in the not-done state that this step is only needed for PR-driven
  automation, not status/risk/meeting-notes features.
  "You're all set" now covers all four (project tracked, notes space, code platform,
  sample issue tried) instead of silently leaving the 4th out of the count.
- Verified live: reopening a real PR against the already-deployed webhook flipped the step
  from "Not yet" to "Done" immediately, showing the real timestamp.
- 329 tests passing (3 new), deployed clean - dev v11.43.0, production v3.29.0.

## Reverted the VCS-connection first-run checklist step

Undid the just-added 4th checklist item ("Connect a code platform") - back to the
original 3-step checklist (track a project / meeting notes space / try Gina). Kept
the backend webhook-received tracking (`recordWebhookReceived`/`getLastWebhookReceivedAt`,
`lastWebhookReceivedAt` on `getFirstRunState`) in place since it's harmless and may be
useful later; only the UI representation of it is gone. The GitHub/GitLab/Bitbucket
webhook connection itself is unaffected either way - this only touched how onboarding
displayed it.

- 329 tests passing, deployed clean - dev v11.44.0, production v3.30.0.
