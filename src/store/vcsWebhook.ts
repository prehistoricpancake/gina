import { kvs } from '@forge/kvs';
import { randomUUID } from 'crypto';

const SECRET_KEY = 'vcs-webhook-secret';

// One shared secret per installation, embedded as the extra path segment on
// the webtrigger URL (e.g. .../public/<triggerId>/<secret>) and checked
// against the incoming request's userPath. This is deliberately uniform
// across GitHub, GitLab and Bitbucket Cloud rather than three separate
// verification schemes: GitHub/GitLab both also support a configured
// secret/token header, but Bitbucket Cloud's webhook UI has no such field,
// so a URL-embedded secret is the one mechanism all three can use the same
// way. Stored via kvs.setSecret() (encrypted, not kvs.query()-able), since
// a static webtrigger's project code is otherwise world-readable to
// whoever has the manifest.
export async function getOrCreateWebhookSecret(): Promise<string> {
    const existing = await kvs.getSecret(SECRET_KEY);
    if (typeof existing === 'string' && existing.length > 0) {
        return existing;
    }
    const secret = randomUUID();
    await kvs.setSecret(SECRET_KEY, secret);
    return secret;
}

export async function rotateWebhookSecret(): Promise<string> {
    const secret = randomUUID();
    await kvs.setSecret(SECRET_KEY, secret);
    return secret;
}

const LAST_RECEIVED_KEY = 'vcs-webhook-last-received-at';

// The one honest signal that a repo has actually been connected: the secret
// always exists from the moment anyone opens the VCS connections tab,
// whether or not it's ever been pasted anywhere real, so its mere existence
// can't tell the Get started checklist "is this step actually done." A
// webhook request that passed the secret check (see events/vcsWebhook.ts)
// is real, external proof the URL is live somewhere.
export async function recordWebhookReceived(): Promise<void> {
    await kvs.set(LAST_RECEIVED_KEY, new Date().toISOString());
}

export async function getLastWebhookReceivedAt(): Promise<string | null> {
    return (await kvs.get<string>(LAST_RECEIVED_KEY)) ?? null;
}
