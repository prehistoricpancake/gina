## Inspiration

Every team I've seen loses time to the same three leaks: a developer stops writing
code to answer "how's it going?", meeting notes turn into action items that live and
die in a doc nobody reopens, and the same incident repeats because nobody wrote down
what was learned the first time. None of that needs a human - it needs something that
actually reads the work (the issues, the pages, the pull requests) and tells the truth
about it, sourced, not guessed. That's the whole idea behind Gina: an agent that
answers from evidence, stays quiet when there's nothing to flag, and only ever acts
through the same approve/undo pipeline a person would use.

## What it does

Gina is a Forge app for Jira and Confluence that keeps project status honest without
asking a developer to produce it.

- **Turns meeting notes into tasks.** Write notes on a Confluence page the way you
  already do; Gina extracts action items and owners and proposes real Jira tasks,
  approved in one click.
- **Reacts to real pull requests automatically.** A merged GitHub PR referencing an
  issue key moves that issue forward on its own, with the PR attached as evidence -
  no chat, no polling.
- **Answers "how's this going?" with sources.** The Ask Gina chat tab runs a real
  tool-use loop over project status, delivery risk, work-sync checks, sprint health,
  and analytics, so a stakeholder gets a sourced answer instead of interrupting a
  developer. It supports speech-to-text and text-to-speech for hands-free use.
- **Flags risk early, honestly** - overdue, unowned, stalled, or blocked work, each
  with a stated reason - and stays silent on a healthy project rather than inventing
  one.
- **Forecasts, plainly.** Sprint completion and backlog-clearance projections from
  current pace, labeled as projections, never guarantees.
- **Logs and reverses every action.** The audit feed shows who approved what, and
  undo is one click, whether a human or an autonomous trigger made the change.
- **Works on any project, not a hardcoded demo.** No fixed project names or workflow
  assumptions; a first-run checklist and a self-cleaning "Try Gina" sample issue show
  real objects created through the normal Jira API within minutes of install.

## How we built it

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

## Challenges we ran into

- **A crash with no visible error.** An Atlaskit `Button` given only an icon and no
  text children blanked the entire UI - and because the Custom UI iframe is
  cross-origin to the host page, there was no console error reachable from outside it
  to explain why. Found it by bisecting changes and confirmed it live; fixed by using
  a plain native `<button>` instead.
- **A silent pagination bug.** The approval queue's count had been quietly capped at
  Forge KVS's default 10-item page size for an entire earlier phase of the build -
  it looked like a static badge, not a bug, until a cursor-following fix made the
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

## Accomplishments that we're proud of

- **A real neural voice, live-verified, not just "looks right."** Confirmed through
  an actual ~185KB ElevenLabs MP3 response in the logs, with a graceful, silent
  fallback to the browser's own voice whenever no key is configured or a request
  fails - so the feature never gates the rest of the app.
- **The full lifecycle loop, demonstrated live, not assumed.** Meeting notes became a
  proposed task, the task was approved into a real Jira issue, and a later merged
  pull request moved that same issue forward automatically with the PR attached as
  evidence - the whole loop, not a staged slice of it.
- **Honest silence, not just honest flags.** Delivery risk and sprint health were
  verified to correctly report nothing on a healthy project, not only to correctly
  flag a broken one - the harder half of "don't guess" to get right.
- **Works on a second project with zero code changes.** No fixed project names, no
  hardcoded workflow assumptions - switching the tracked project produces different,
  correct answers from the same code.
- **285 tests passing**, including real failure paths - empty transcripts, ambiguous
  owners, network errors, conflicting agent claims - not just the happy path.
- **Tradeoffs surfaced, not buried.** Keeping Claude over an open-source model, and
  trading Runs-on-Atlassian eligibility for a real neural voice, were both explicit,
  developer-confirmed decisions with the reasoning on record, not silent defaults.
- **Real documents, not just plain text.** Chat context upload now parses PDF and
  `.docx` entirely client-side (`pdfjs-dist`, `mammoth`), with zero new backend calls
  or permissions - a meeting recap arrives as a PDF or a Word doc as often as plain
  text, and now Gina reads it the same way either way.

## What we learned

The most useful discipline turned out to be a negative one: silence by default. A
risk flag, a forecast, a nudge - every one of them is only worth showing when the
evidence actually supports it, and staying quiet on a healthy project is as important
a correct answer as flagging a genuinely broken one. The second lesson was that types
and local tests are necessary but not sufficient proof on Forge - the bundler, the
cross-origin iframe, and the KVS default page size each surfaced a real bug that only
a live deploy could have caught. The third was that some tradeoffs (which LLM, which
degree of platform-native purity) are the developer's call, not an implementation
detail to decide quietly on their behalf.

## What's next for Gina

- **A scheduled, auto-updating report.** The developer chose delivery via an
  auto-updating Confluence page over a mention-comment; the trigger and renderer for
  it are designed but not yet built.
- **Confirm the remaining webhook paths against real traffic.** GitLab and Bitbucket
  Cloud parsing are code-complete and unit-tested, but only GitHub has a live,
  confirmed round trip so far.
- **A decision parser that reads actual decision text**, not just a page's `state`
  field.
- **The rest of Phase 8**: an eval set, pagination on the few remaining single-page
  list calls, a dedicated security pass, an automated release pipeline, and
  demo-site seeding for a judge's (or any new team's) first five minutes.
- **Marketplace listing, revisited without a deadline forcing it** - it requires a
  real billing and paid-app decision that deserves more than one night's notice.
