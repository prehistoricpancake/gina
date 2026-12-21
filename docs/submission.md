# Gina — Codegeist 2026 submission package

**Deadline: Tuesday, December 22, 2026, 12:00 pm Pacific — that's tomorrow.** Everything
below the "Your action needed" list is text ready to paste into the Devpost form at
codegeist2026.devpost.com. Everything grounded as "confirmed" is taken from
`docs/status.md`'s own verified-live record, not aspiration.

## Your action needed (only you can do these - not automatable)

1. **Generate the installation link** (developer console, requires your login):
   1. Go to developer.atlassian.com → profile icon → **Developer console**.
   2. Open the **gina** app → **Distribution** in the left menu.
   3. Under **Distribution controls**, select **Edit**.
   4. Choose **Sharing** (so anyone with the link, including judges outside your
      org, can install it) → fill in the app details it asks for → **Save changes**.
   5. Select both **Jira** and **Confluence** as installable products (Gina needs both).
   6. Copy the installation link that appears - this goes in the Devpost "Installation
      link" field. Production is already deployed (v2.0.0) and has no `license` field
      in the manifest, so nothing blocks this.
2. **Record and upload the demo video** using `docs/demo-video-script.md` (4:30, under
   the 5:00 limit) → upload to YouTube, set to **public** → put the link in the
   Devpost "Video" field. Re-check the script's checklist: no ElevenLabs branding,
   no other third-party trademarks or copyrighted music.
3. **Paste the sections below into the Devpost submission form**, select the Category
   and Bonus Prizes as marked, and submit. Don't wait until the last hour - the rules
   explicitly say a late/corrupted upload's only remedy is "request to resubmit," which
   depends on the Sponsor's discretion.
4. **Marketplace bonus: skipped, confirmed.** It would require publishing your
   Developer Space (billing setup, billing consent, accepting the Marketplace
   Partner Agreement - none of which I can do for you) and, since Gina requires
   both Jira and Confluence, listing it as a **paid** app (free listings aren't
   supported for that shape of app). Not worth it anyway: the rules cap each
   submission at **one** Bonus Prize regardless of how many categories it
   qualifies for, and Gina already qualifies for three (below) without any of
   that commitment.

---

## Elevator pitch / tagline

> Gina gives your team the context to ship with confidence — sourced, not guessed.

## Category

**Apps for Software Teams** — "Give dev teams the context to ship with confidence."
Gina's entire core loop (sprint health, delivery risk, meeting-notes-to-task, PR-driven
status updates) is built for developers, reviewers, and release managers.

## Text description (features and functionality)

> Gina is a Forge app for Jira and Confluence that keeps project status honest without
> asking a developer to produce it. She reads real project signals and only ever
> answers from sourced evidence - every number she states is a live, direct count,
> never a guess.
>
> **What she does, confirmed working end to end:**
> - **Turns meeting notes into tasks.** Write notes on a Confluence page the way you
>   already do; Gina's event router picks up the page, extracts action items and
>   owners, and proposes real Jira tasks - nothing is created without a one-click
>   approval.
> - **Reacts to real pull requests automatically.** No chat, no polling: a webhook
>   fires when a PR referencing an issue key is merged on GitHub, and Gina moves the
>   linked issue forward with the PR attached as evidence.
> - **Answers "how's this going?" with sources.** The Ask Gina chat tab runs a real
>   tool-use loop over the same skills her Rovo agent uses - project status, delivery
>   risk, work-sync checks, sprint health, and analytics - so a stakeholder gets a
>   sourced answer instead of interrupting a developer. Speech-to-text and
>   text-to-speech are supported for hands-free use.
> - **Flags risk early, honestly.** Sprint-health and delivery-risk checks only speak
>   up when the evidence actually supports it - overdue, unowned, stalled, or blocked
>   work, with the stated reason. A healthy project gets silence, not an invented flag.
> - **Forecasts, plainly.** Sprint completion and backlog-clearance forecasts are
>   simple, stated projections from current pace ("if this pace holds") - never framed
>   as a guarantee.
> - **Every action is logged, approved, and reversible.** The audit/activity feed shows
>   who approved what, and undo is one click - the same discipline whether a human or
>   an autonomous trigger made the change.
> - **Works on any project, not a hardcoded demo.** No fixed project names or workflow
>   assumptions; a first-run checklist and a self-cleaning "Try Gina" sample issue let
>   a judge see real objects created through the normal Jira API within minutes of
>   install, on their own, near-empty site.

## How this meets the main technology requirement

> Gina is built entirely on **Atlassian Forge** and integrates four of the six listed
> capabilities directly, not nominally:
> - **Jira and Confluence**: a Custom UI global page in each product (`jira:globalPage`,
>   `confluence:globalPage`), reading and writing real issues and pages through the
>   platform's own REST APIs.
> - **Rovo**: a `rovo:agent` module (conversational front door) plus four `action`
>   modules (`gina-get-issue-status`, `gina-check-work-sync`, `gina-get-project-status`,
>   `gina-get-delivery-risks`) wired into the agent's `actions` list, so other agents
>   can invoke them as tools too, and a `rovo:mcp` module exposing those same four
>   through the Atlassian MCP server.
> - **Teamwork Graph**: `src/context/graph.ts` calls `requestTeamworkGraph()` directly
>   to pull development-artifact context (pull requests, commits, branches) for an
>   issue, with the `read:graph:*` scopes declared in the manifest to match.
> - **Forge's own `llm` module**: all reasoning runs through Forge-hosted Claude
>   (`llm/wrapper.ts`), not an external model, keeping inference inside Atlassian's
>   platform for the parts of the app that reason over project data.
>
> **One disclosed, optional exception**: a real-time text-to-speech feature calls the
> ElevenLabs API directly (the developer's own authorized account/key), used only for
> the chat tab's "read aloud" voice option. It is never required - with no key
> configured, or if a request ever fails, Gina falls back to the browser's own built-in
> voice and every other feature works identically. This is declared in the manifest's
> `permissions.external.fetch.backend` and is the app's only non-Atlassian network
> call.

## Judge setup instructions (for the "configuration steps" field)

> 1. Open the installation link provided and choose your Jira **and** Confluence site
>    (Gina needs both - install on both when prompted).
> 2. Open Gina from either product's app list. The first-run checklist walks you
>    through the only two settings needed: pick a Jira project to track, and a
>    Confluence space for meeting notes.
> 3. Click **"Try Gina"** to create a real, labeled sample issue, so there's something
>    to see immediately on a near-empty site - one click removes it again.
> 4. Everything else works with zero further setup. The optional neural-voice feature
>    (a "Voice (neural)" dropdown in the chat tab) only appears if a key has been
>    configured server-side; without one, Gina falls back to the browser's own voice -
>    this is expected, not a bug, and nothing else is affected.
> 5. Forge trigger events (meeting-notes scans, PR reactions) can take a few minutes to
>    fire - this is a platform characteristic, not a delay in Gina.

## Bonus prize write-ups

### Best Agents - Rovo/Assignable agents
> Gina ships a `rovo:agent` module (`gina-agent`) as the conversational front door, plus
> four `action` modules - `gina-get-issue-status`, `gina-check-work-sync`,
> `gina-get-project-status`, `gina-get-delivery-risks` - wired into that agent, that are reusable tools any
> agent (not just Gina's own) can invoke, each backed by a real, tested skill function
> rather than a canned response.

### Best app with Atlassian MCP
> The same four actions are exposed through a `rovo:mcp` module (`gina-mcp`), so a
> third-party agent connected via the Atlassian MCP server can call Gina's project-
> status, work-sync, and delivery-risk tools directly - no separate integration needed.

### Best apps with Teamwork Graph integration
> `src/context/graph.ts` queries the Teamwork Graph directly via
> `api.asUser().requestTeamworkGraph()` to pull an issue's linked development artifacts
> (pull requests, commits, branches) as sourced context for triage and status answers -
> confirmed working against live data, with the corresponding `read:graph:*` scopes
> declared in the manifest.

## Story (Inspiration / How I built it / Challenges / What I learned)

### Inspiration

Every team I've seen loses time to the same three leaks: a developer stops writing
code to answer "how's it going?", meeting notes turn into action items that live and
die in a doc nobody reopens, and the same incident repeats because nobody wrote down
what was learned the first time. None of that needs a human - it needs something that
actually reads the work (the issues, the pages, the pull requests) and tells the truth
about it, sourced, not guessed. That's the whole idea behind Gina: an agent that
answers from evidence, stays quiet when there's nothing to flag, and only ever acts
through the same approve/undo pipeline a person would use.

### How I built it

Everything sits on **Atlassian Forge**, deliberately composed rather than scaffolded
from a fixed template - Custom UI instead of UI Kit, so the interface could be a real,
designed product rather than a grid of generic cards.

- **A shared context engine** (`src/context/jira.ts`, `confluence.ts`, `graph.ts`) is
  the one place every skill reads real Jira issues, Confluence pages, and Teamwork
  Graph development artifacts from - so every skill built on top of it inherits the
  same sourcing discipline for free.
- **A typed action layer**: the model never gets raw tool access. It returns a
  schema-validated `ProposedAction`, which passes through a gate (act, ask for
  approval, or escalate to a named person), an executor, and a stored inverse so every
  write is undoable. Autonomy is earned per action type, not assumed.
- **An event router** reacts to real Jira/Confluence events and a GitHub webhook -
  nobody opens Gina or prompts her for this; her output appears where the work already
  is, within the few minutes a Forge trigger actually takes to fire.
- **Rovo and MCP on top of the same skills**: a `rovo:agent` module, four `action`
  modules it shares with a `rovo:mcp` module, and a Forge-hosted Claude `llm` module
  for reasoning - so a human, Gina's own chat tab, and a third-party agent all call
  the exact same underlying functions, never three different code paths.
- **The forecasting math stays honest on purpose.** Sprint completion is a plain
  linear projection from progress so far:

$$
\text{projectedCompletion} = \frac{\text{completionPercent}}{\text{elapsedFraction}}
$$

  and a shrinking backlog gets a clearance estimate from its current 30-day rate:

$$
\text{daysToClear} = \frac{\text{openIssueCount}}{\lvert\text{netChange}\rvert / 30}
$$

  Both are left unstated rather than guessed whenever the sample is too thin or the
  trend points the wrong way - the same "evidence or silence" rule as everywhere else
  in the app.

### Challenges I ran into

- **A crash with no visible error.** An Atlaskit `Button` given only an icon and no
  text children blanked the entire UI - and because the Custom UI iframe is
  cross-origin to the host page, there was no console error reachable from outside it
  to explain why. Found it by bisecting changes and confirmed it live; fixed by using
  a plain native `<button>` instead.
- **A silent pagination bug.** The approval queue's count had been quietly capped at
  Forge KVS's default 10-item page size for an entire earlier phase of the build -
  it looked like a static badge, not a bug, until the cursor-following fix made the
  real counts (27, 35, 38...) show up live.
- **A bundler that disagreed with the type checker.** A standard discriminated union
  narrowed fine under `tsc` and `ts-jest`, but Forge's own bundler rejected the exact
  same code - `result.ok ? a : b` failed where `'error' in result` passed. `tsc` was
  not enough evidence; only a real `forge deploy` was.
- **The Runs-on-Atlassian tradeoff.** Adding a genuinely natural text-to-speech voice
  meant one real external API call (ElevenLabs), which costs the app its Runs-on-
  Atlassian eligibility - not a decision to make silently. Surfacing that trade-off
  explicitly, building the fallback so the app works identically without it, and
  getting it confirmed before writing a line of code mattered more than the
  integration itself.
- **Two credential dead ends, not code bugs.** The voice still sounded robotic after
  the first deploy - not because of a bug, but because an invalid key was silently
  (and correctly) falling back to the browser's own voice exactly as designed. The
  second attempt used the provider's Key ID instead of the actual secret, which is
  only ever shown once. Both were real diagnostic work, not implementation.

### What I learned

The most useful discipline turned out to be a negative one: silence by default. A
risk flag, a forecast, a nudge - every one of them is only worth showing when the
evidence actually supports it, and staying quiet on a healthy project is as important
a correct answer as flagging a genuinely broken one. The second lesson was that types
and local tests are necessary but not sufficient proof on Forge - the bundler, the
cross-origin iframe, and the KVS default page size each surfaced a real bug that only
a live deploy could have caught.

---

## Third-party integration disclosure (not a Devpost field, but keep handy if asked)

ElevenLabs text-to-speech: used under the developer's own ElevenLabs account and API
key, entirely optional, with no feature of the app depending on it being configured.
