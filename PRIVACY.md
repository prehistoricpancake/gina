# Privacy Policy

Gina is an Atlassian Forge app that runs inside your own Jira and Confluence site. This
page describes what it reads, what it stores, and the one external service it talks to.

## What Gina accesses

With the permissions you grant at install, Gina reads:
- Jira issues, projects, sprints, and boards in the sites you install it on.
- Confluence pages and spaces in those same sites.
- Webhook events from any GitHub, GitLab, or Bitbucket Cloud repository you connect
  (pull request and push events only - Gina reads the PR/commit reference needed to match
  it to a Jira issue, not repository code or contributor names/emails).
- Documents you explicitly attach in the Ask Gina chat (`.txt`, `.md`, `.pdf`, `.docx`),
  used only to answer that one question.

## What Gina stores

All storage lives in Forge's own encrypted storage, scoped to the site that installed the
app - never a separate server Gina's developer operates. This includes:
- Project-level settings you configure (tracked projects, protected scope, action levels).
- A log of actions Gina has proposed or taken, including the Atlassian account ID of
  whoever approved, rejected, or undid each one - this is the one place Gina retains a
  user identifier, and it persists for as long as the app stays installed, since an audit
  trail that silently expired wouldn't be much of an audit trail.
- Per-user onboarding state (e.g. whether you've seen the guided tour), also keyed by
  account ID.
- A randomly generated webhook secret, unique to your installation.

Uninstalling the app removes its stored data for that installation.

## The one external service

Real neural text-to-speech, via ElevenLabs, powers the optional "Read aloud" button on
Gina's chat replies. When a developer has configured it, clicking that button sends only
the text of that specific reply to ElevenLabs' API to synthesize audio - no account
identifiers, no Jira or Confluence content beyond what's already in the reply. If it isn't
configured, or a developer chooses not to enable it, Gina falls back to your browser's own
built-in voice and nothing leaves Atlassian's platform at all. This is the only network call
Gina makes to a service outside Atlassian.

## What Gina does not do

Gina does not sell data, does not share what it reads or stores with third parties for
advertising or marketing, and does not use your data to train any model.

## Questions

Reach out to the contact listed on this app's Atlassian Marketplace/distribution listing
with any privacy questions.
