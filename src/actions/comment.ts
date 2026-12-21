import api, { route } from '@forge/api';
import { toAdfDoc, toAdfDocWithMention, extractPlainText } from './adf';

export interface CommentInput {
    issueKey: string;
    body: string;
    // An optional @ mention, prepended to body - this is how a follow-up
    // nudge reaches someone as a real Jira email notification.
    mention?: { accountId: string; text: string };
}

export interface CommentInverse {
    issueKey: string;
    commentId: string;
    // The plain text we posted. Undo refuses to delete if the comment's body
    // no longer matches - a human may have since edited it (Phase 2.3's
    // "undo only succeeds if nothing changed since the write").
    postedBody: string;
}

export async function execute(input: CommentInput): Promise<{ result: { commentId: string }; inverse: CommentInverse }> {
    const adf = input.mention
        ? toAdfDocWithMention(input.mention.accountId, input.mention.text, input.body)
        : toAdfDoc(input.body);
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${input.issueKey}/comment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: adf }),
    });
    if (!res.ok) {
        throw new Error(`comment(${input.issueKey}) failed: ${res.status}`);
    }
    const comment = await res.json();

    return {
        result: { commentId: comment.id },
        inverse: { issueKey: input.issueKey, commentId: comment.id, postedBody: input.body },
    };
}

export async function invert(inverse: CommentInverse): Promise<void> {
    const getRes = await api.asApp().requestJira(route`/rest/api/3/issue/${inverse.issueKey}/comment/${inverse.commentId}`);
    if (getRes.status === 404) {
        return; // already gone - nothing to undo
    }
    if (!getRes.ok) {
        throw new Error(`comment undo: could not re-check comment ${inverse.commentId} on ${inverse.issueKey}: ${getRes.status}`);
    }
    const current = await getRes.json();
    const currentText = extractPlainText(current.body);
    if (currentText !== inverse.postedBody) {
        throw new Error(`comment undo: comment ${inverse.commentId} on ${inverse.issueKey} has changed since it was posted - refusing to delete`);
    }

    const res = await api.asApp().requestJira(
        route`/rest/api/3/issue/${inverse.issueKey}/comment/${inverse.commentId}`,
        { method: 'DELETE' }
    );
    if (!res.ok && res.status !== 404) {
        throw new Error(`comment undo: delete comment ${inverse.commentId} on ${inverse.issueKey} failed: ${res.status}`);
    }
}
