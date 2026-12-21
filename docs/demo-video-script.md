# Gina — demo video script

Target runtime: **4:30**, under the 5:00 competition limit. Every beat below is
something confirmed working in `docs/status.md` as of this draft — nothing here
is aspirational. Record from the same build judges install (production, v2.0.0+).

**Do not show:** the ElevenLabs name, logo, or dashboard. The in-app voice
picker only ever displays "Voice (neural)" and plain voice names (Sarah,
George, Daniel) — that's the only screen that should appear if the voice
feature is shown at all. Keep narration to "minutes, not seconds" language for
anything trigger-driven (Forge trigger events can take up to 3 minutes to
fire) — never imply an instant response.

---

## 0:00–0:20 — The problem

**On screen:** a quiet slide or a real, slightly-stale Jira board — a few
stale issues, an unassigned bug, a sprint with low completion.

**VO:**
> "Status updates eat a developer's day, meeting notes die in a doc nobody
> re-opens, and the same incidents repeat because nobody wrote down what was
> learned last time. Gina is a Forge app that sits inside Jira and Confluence
> and closes that loop — she turns notes into tasks, reacts to real pull
> requests, and answers 'how's this going?' with sourced evidence instead of
> a Slack message to a developer."

---

## 0:20–1:00 — Install and first run (40s)

**On screen:** fresh/near-empty Jira site → open Gina's global page → the
guided tour auto-launches → the first-run checklist (track a project, set a
notes space) → click "Try Gina" to create the self-cleaning sample issue →
show the "Gina sample" label → click the one-click removal.

**VO:**
> "On a brand-new site, Gina's first-run checklist walks you through the only
> two things she needs — a project to track, and a Confluence space for notes.
> 'Try Gina' creates a real sample issue, labeled so it's obvious, and one
> click removes it again. Nothing here is mocked — it's the same Jira API
> calls the rest of the app uses."

---

## 1:00–3:00 — The lifecycle story (~2 min)

### a) Meeting notes → tasks (≈30s)
**On screen:** a real Confluence meeting-notes page with action items and
owners → Gina's event router picks it up → the approval queue shows proposed
tasks with owners and due dates → approve one in a click.

**VO:**
> "Write meeting notes the way you already do. Gina reads the page, proposes
> tasks with owners attached, and waits in the approval queue — nothing is
> created without a yes."

### b) A real pull request moves the task (≈30s)
**On screen:** merge a real GitHub PR that references an issue key → cut to
Gina's activity feed a few minutes later → the linked issue has moved
status automatically, with the PR shown as the evidence.

**VO:**
> "No chat, no polling. Gina reacts to a real, merged pull request through her
> own webhook, and moves the linked task forward with the pull request
> attached as proof. Forge trigger events land within a few minutes — this
> clip is cut for time, not sped up."

### c) Ask Gina, sourced answers (≈30s)
**On screen:** the Ask Gina chat tab → type "how's this project going?" → the
answer streams in citing real delivery-risk counts and analytics, not a
canned summary.

**VO:**
> "Anyone can ask Gina how a project is doing and get a sourced answer — pulled
> live from the same delivery-risk checks and analytics, not a guess. No
> developer gets interrupted to produce it."

### d) An honest risk flag (≈30s)
**On screen:** Analytics tab → the sprint health panel shows a sprint flagged
at risk, with the plain-language reason ("33% done with 1 day left") and —
new — the projected-completion forecast next to it.

**VO:**
> "When a sprint is genuinely at risk, Gina says so with a stated reason and a
> simple forecast of where it's headed — not a vague red flag."

---

## 3:00–3:45 — Proof of generality (45s)

**On screen:** switch to a second, differently-configured project → show the
backlog-clearance forecast and the new team-contribution view (issues closed
per person, last 30 days) → then show one case where Gina correctly stays
silent — a project with no due dates, no risk flags, because there's nothing
to honestly flag.

**VO:**
> "Nothing here is hard-coded to one project. A second project with different
> norms gets the same honest treatment — including a backlog forecast and a
> throughput view of who's actually shipping, not just who's holding open
> work. And when a project genuinely has nothing wrong, Gina stays quiet
> instead of inventing a problem."

---

## 3:45–4:30 — Close (45s)

**On screen:** the activity/audit feed, showing every action Gina took with
who approved it → click undo on one entry to show it's reversible → end on
one real, measured number (e.g., "N tasks created from meeting notes this
week" or "N issues auto-updated from merged PRs") pulled from the feed, not
a slide.

**VO:**
> "Every action Gina takes is logged, attributable, and reversible — undo is
> one click, same as approval. [N] tasks created from meeting notes, [N]
> issues moved automatically from real pull requests, zero surprises. That's
> Gina."

---

## Pre-recording checklist

- [ ] Record from the production deploy judges will actually install (confirm
      version in `forge install list` matches what you share).
- [ ] Reset or pick a project where the sprint-at-risk and backlog-forecast
      shots will actually show real, non-trivial numbers — don't fake data.
- [ ] Have a real GitHub PR ready to merge live, referencing a real issue key,
      so the webhook reaction is genuine.
- [ ] Confirm the "Try Gina" sample issue is removed before and after the
      recording, so the site is left clean.
- [ ] Mute/skip the voice feature entirely, or if shown, confirm only the
      generic "Voice (neural)" label and plain voice names are on screen —
      never the provider name or its site.
- [ ] No third-party trademarks, logos, or copyrighted music anywhere in the
      final cut.
- [ ] Final runtime under 5:00.
