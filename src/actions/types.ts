// The seven action types work.md Phase 2.1 lists. Phase 2.2's gate will key
// its action-level overrides (store/settings.ts's ActionLevel map) by these
// same strings, and Phase 2.3's executor will use them to log and, on undo,
// dispatch to the right module's invert().
export type ActionType =
    | 'transitionIssue'
    | 'comment'
    | 'createIssue'
    | 'assign'
    | 'setDueDate'
    | 'linkIssues'
    | 'editPageSection'
    | 'createSprint'
    | 'updateIssueSummary';
