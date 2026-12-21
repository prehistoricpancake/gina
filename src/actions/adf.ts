// The minimal Atlassian Document Format bodies Jira's comment/description
// fields require. Gina only ever writes plain-text content through actions,
// never markup, plus an optional leading @ mention (confirmed node shape via
// current Forge docs' Jira events reference, not guessed) - mentioning
// someone is how a follow-up nudge reaches them as a real Jira email
// notification, per their own notification preferences, with no external
// email service and no egress.
export type AdfInline =
    | { type: 'text'; text: string }
    | { type: 'mention'; attrs: { id: string; text: string } };

export interface AdfDoc {
    type: 'doc';
    version: 1;
    content: Array<{ type: 'paragraph'; content: AdfInline[] }>;
}

export function toAdfDoc(text: string): AdfDoc {
    return {
        type: 'doc',
        version: 1,
        content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    };
}

export function toAdfDocWithMention(mentionAccountId: string, mentionText: string, text: string): AdfDoc {
    return {
        type: 'doc',
        version: 1,
        content: [{
            type: 'paragraph',
            content: [
                { type: 'mention', attrs: { id: mentionAccountId, text: mentionText } },
                { type: 'text', text: ` ${text}` },
            ],
        }],
    };
}

// Reconstructs the plain message text from either shape above - finds the
// one text node in the paragraph regardless of whether a mention node comes
// before it, and strips the leading space toAdfDocWithMention() adds after
// the mention. Used by comment.ts's invert() to compare against what was
// actually posted (Phase 2.3's "undo only succeeds if nothing changed").
export function extractPlainText(adfBody: any): string | undefined {
    const nodes: AdfInline[] = adfBody?.content?.[0]?.content ?? [];
    const textNode = nodes.find((n): n is { type: 'text'; text: string } => typeof (n as any)?.text === 'string');
    return textNode?.text?.replace(/^ /, '');
}
