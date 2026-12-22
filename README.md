<p align="center">
  <img src="docs/assets/gina-logo.png" alt="Gina" width="480" />
</p>

<p align="center">
  <strong>An Atlassian Forge agent that keeps Jira work honest, sourced, and reversible.</strong>
</p>

<p align="center">
  Built for <a href="https://codegeist2026.devpost.com">Codegeist 2026</a> — Apps for Software Teams
</p>

---

Gina sits inside Jira and Confluence and answers "how's this going?" with evidence, not
guesses. She turns meeting notes into proposed tasks, reacts to real pull requests across
GitHub, GitLab, and Bitbucket Cloud, flags delivery risk only when the evidence actually
supports it, and keeps every write behind a human approval gate with a full undo.

## What she does

- **Turns meeting notes into tasks.** Write notes on a Confluence page the way you already
  do; Gina proposes real Jira tasks with owners attached - nothing is created without a
  one-click approval.
- **Reacts to real pull requests automatically.** A merged PR referencing an issue key moves
  that issue forward on its own, across GitHub, GitLab, or Bitbucket Cloud - no chat, no
  polling. A PR that matches nothing real auto-proposes a new task instead of being silently
  dropped.
- **Answers questions with sources.** The Ask Gina chat tab runs a real tool-use loop over
  project status, delivery risk, sprint health, analytics, and Confluence search - every
  answer traces back to a real read, never an invented summary. Supports voice input/output
  and document upload (`.txt`, `.md`, `.pdf`, `.docx`).
- **Flags risk honestly.** Delivery risk and sprint-health checks only speak up when the
  evidence actually supports it - a healthy project gets silence, not an invented flag.
- **Forecasts, plainly.** Sprint-completion and backlog-clearance projections from current
  pace, labeled as projections from "if this pace holds," never a guarantee.
- **Every action is logged, approved, and reversible.** The activity feed shows who approved
  what, with a direct link to the real issue or sprint, and undo is one click.
- **Works on any project.** No fixed project names or workflow assumptions - a first-run
  checklist and a self-cleaning "Try Gina" sample issue prove it on a near-empty site within
  minutes.

## How it's built

![Gina architecture diagram](docs/assets/architecture-diagram.png)

- **Atlassian Forge**, Custom UI (React) frontend, TypeScript backend.
- A shared context engine (`src/context/`) reading Jira, Confluence, and the Teamwork Graph,
  feeding every skill the same sourced data.
- A typed action/gate layer (`src/actions/`, `src/gate/`) - every write is proposed,
  auto-executed, or escalated, logged, and reversible via a stored inverse.
- A `rovo:agent` module plus four `action` modules shared with a `rovo:mcp` module, so a
  human, Gina's own chat, and a third-party agent all call the exact same underlying
  functions.
- Reasoning runs on Forge's own `llm` module (Claude), keeping inference inside Atlassian's
  platform.
- One disclosed, optional exception: real neural text-to-speech via ElevenLabs for the chat
  tab's "read aloud" - the only non-Atlassian network call this app makes, with a graceful
  fallback to the browser's own voice when it isn't configured.

## Using Gina

See [`docs/user-guide.md`](docs/user-guide.md) for a full walkthrough of every tab and
feature, plus a troubleshooting section for common snags.

## Getting started

```bash
npm install
cd static/main-custom-ui && npm install && cd ../..

forge login
forge deploy
forge install
```

See [`manifest.yml`](./manifest.yml) for the full list of modules and scopes this app
requests.

## Testing

```bash
npm test
```

300+ Jest tests cover the action/gate layer, the context engine, analytics and forecasting,
chat tool-dispatch, and VCS webhook parsing for all three providers.

## Project structure

```
src/
  actions/     Typed, reversible writes - comment, assign, transitionIssue, createIssue, createSprint, ...
  agents/      Rovo action/MCP entry points
  context/     Jira, Confluence, and Teamwork Graph reads
  events/      The event router and the VCS webhook handler
  gate/        The propose / auto / escalate / refuse decision
  llm/         The Forge LLM wrapper
  skills/      Analytics, delivery risk, meeting notes, chat, work sync, follow-ups
  store/       KVS-backed settings, onboarding state, and the action log
static/main-custom-ui/   The Custom UI frontend (React)
test/          Jest test suites
```
