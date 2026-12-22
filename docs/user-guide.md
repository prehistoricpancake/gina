# Using Gina

A practical walkthrough of every tab and feature, plus what to check if something doesn't
behave the way you expect. For what Gina is and why it's built this way, see the main
[README](../README.md).

## Before you start

Gina needs to be installed on both **Jira** and **Confluence** on the same site (she reads
Confluence content for context and tracks meeting notes there). If only one is installed,
anything that depends on the other will quietly fail or come back empty - check
`forge install list` or the Developer Console if you're not sure both are present.

## Get started tab

This is where you tell Gina what to watch. It auto-opens a two-minute guided tour the first
time anyone opens the app (replayable any time via **Replay the tour**), and shows a
first-run checklist with three steps:

- **Track a project** - pick a Jira project from the dropdown. This is the one thing every
  other feature needs; nothing else works until a project is tracked.
- **Choose your meeting notes space** - pick (or type) the Confluence space key where your
  team's meeting notes live. Gina scans pages here for action items to turn into tasks.
- **Try Gina** - creates one real, clearly-labeled sample issue in your tracked project,
  walks it through Gina's flow, then cleans itself up automatically. Use this to see the
  whole loop (propose → approve → done) without touching real work.

You can also pick which **board** to track for a project here, if it has more than one -
this is the board new issues land on when Gina creates them.

## Ask Gina (chat)

A tool-use chat, not a canned FAQ - every answer comes from a real read of Jira, Confluence,
or your connected repositories, never an invented summary. Sample questions above the
composer are generated for whichever project is currently selected.

What you can ask it to do:
- **Status and risk** - "How's the MOBL project going?", "What's at risk in MOBL?"
- **Sprint health and forecasts** - completion pace, backlog clearance projections (always
  phrased as "if this pace holds," never a guarantee).
- **Search Confluence** - ask about anything written down in a tracked space.
- **Take action** - ask it to create a task, comment, reassign, or transition an issue.
  Nothing writes directly: it proposes the action and adds it to the Approval queue, with a
  "N action(s) added to the Approval queue - view it" pill that jumps straight there.
- **Attach a document** - the paperclip icon in the composer accepts `.txt`, `.md`, `.pdf`,
  and `.docx` (meeting notes, a spec, anything written down) as extra context for that one
  question.
- **Voice** - the mic button for input, and "Read aloud" under any reply for output (real
  neural speech via ElevenLabs when configured, falling back to the browser's own voice
  otherwise - see Troubleshooting below if it sounds robotic).

If you switch projects mid-conversation, just say which project you mean in your next
message - Gina will use that one for that question.

## Overview tab

A sourced snapshot of whichever project is selected: status counts, delivery risks, and
recent activity, every figure traceable to when it was actually fetched (not cached). The
**Activity** section here shows the last 7 days of everything Gina has done or proposed,
each row linking straight to the real issue, sprint, or page it touched.

## Analytics tab

Throughput and pace for the selected project - how fast issues move, how stale open work
is, and how often meeting notes or merged PRs actually drive a real change. Same project
selector as Overview and Ask Gina; all three stay in sync.

## VCS connections tab

One URL and one secret, shown at the top - this single connection works for **GitHub,
GitLab, and Bitbucket Cloud alike**. Gina figures out which platform sent a webhook from
its payload shape, so there's nothing to configure per-provider on her side.

To connect a repository:
1. Copy the URL shown at the top of the tab.
2. Open that repo's own webhook settings (GitHub: Repo → Settings → Webhooks; GitLab:
   Project → Settings → Webhooks; Bitbucket: Repo → Repository settings → Webhooks) - exact
   steps for each are on the cards below the URL.
3. Paste the URL in, leave the provider's own secret field blank (Gina's secret already
   lives in the URL path itself), and enable pull/merge-request and push events.

Once connected: opening a PR that references an issue key proposes moving that issue from
To Do to In Progress; merging it proposes moving it to Done. Both still need approval. A PR
that doesn't match any real issue, when exactly one project is tracked, proposes a brand-new
task instead of being silently dropped.

**Rotating the secret** invalidates every URL already pasted into a repo's webhook settings
- you'll need to update each one with the new URL afterward. Only do this if you suspect the
URL has leaked.

## Approval queue tab

Every write Gina wants to make - from chat, from a meeting note, from a webhook, or
auto-escalated - waits here first, split into **Needs review** and **Escalated**. Each item
shows what it is, why it was proposed, and a preview of the change. Approve or reject each
one individually; approving executes it immediately (with a link to where it landed) and
logs it to the Activity feed.

## Settings tab

Per-project control over what Gina is allowed to do without asking first:
- **Action levels** - per action type (comment, assign, transitionIssue, createIssue, etc.),
  choose `auto`, `propose` (default), `escalate`, or `refuse`. Even set to `auto`, every
  write still re-checks evidence, protected scope, and reversibility first - a
  misconfigured `auto` can't bypass those checks.
- **Protected scope** - a list of issue keys, labels, or components Gina should never touch
  automatically, regardless of action level. Add values as chips (type and press Enter or
  comma); remove one with its × or Backspace on an empty field.
- **Shadow mode** - logs what Gina *would* do without actually doing it. Useful for trialling
  a more permissive action-level setup before committing to it.
- **Export audit log** - downloads a CSV of everything logged for the selected project.

## Developer tools tab

Raw diagnostic spikes used while building Gina - only visible when running in a
**development** environment. It's hidden automatically in production, so a judge or
end user installing the production build will never see it.

## Troubleshooting

**No projects show up in a dropdown.** Gina couldn't list your Jira projects (a permissions
or connectivity issue on the site). Every project picker falls back to a plain text field
for the key in that case - type it directly (e.g. `MOBL`).

**Read aloud sounds robotic instead of a real voice.** That's the built-in fallback working
exactly as designed, not a bug on its own - it means the ElevenLabs path failed. Causes,
in order of likelihood:
- `ELEVENLABS_API_KEY` isn't set for that environment (`forge variables list -e <env>`).
- You're testing against **production**, which may not have the key set even if
  development does - variables are per-environment, set separately for each.
- ElevenLabs returned an error (expired/invalid key, rate limit, or a free-plan
  restriction) - check `forge logs` for a `textToSpeech:` line, which logs the exact
  failure reason.
- A very long reply's synthesis took longer than Forge's hard 25-second function limit -
  this shows up in `forge logs` as `Function timed out`.

**Issues created by Gina aren't landing on the board.** Confirm a board is tracked for that
project on the Get started tab - without one, new issues land in the backlog instead of the
active sprint (not an error, just nowhere to put them automatically).

**A webhook isn't triggering anything.** Confirm the URL pasted into the repo's settings
matches the one currently shown in the VCS connections tab exactly (rotating the secret
changes it), and that the right events are enabled (pull/merge requests and pushes).

**Approval queue items don't seem to go anywhere after approving.** They do - every approval
shows a link to exactly where the change landed (the issue, sprint, or page), and it's also
recorded in the Overview tab's Activity list and the in-app Notifications banner. If you
expected a *Jira* notification (bell/email), note that's separate from Gina's own in-app
notifications - Jira's native scheme only fires for writes to an *existing* issue; a
brand-new issue Gina creates includes a mention comment specifically so it gets one too.

**Confluence content isn't showing up as context.** Confirm Confluence is installed
alongside Jira on the same site, and that a meeting notes space is chosen on the Get started
tab - Ask Gina's Confluence search only looks in tracked spaces, not the whole site.

**A document you uploaded didn't produce the task/answer you expected.** If the document
names a project key that doesn't exist or has a typo, Gina will pass it through as given and
Jira will correctly reject it - that's expected behavior, not a parsing bug. Re-check the
key in the document itself.
