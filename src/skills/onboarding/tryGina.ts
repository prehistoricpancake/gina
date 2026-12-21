import { pickDefaultIssueTypeId } from '../../context/jira';
import * as createIssueAction from '../../actions/createIssue';
import { SampleIssueState } from '../../store/onboarding';

// Phase 7.1's "Try Gina" first-run step: a real sample issue, created and
// deleted through the same actions/createIssue.ts module every other write
// in this app uses - not a mock or a fixture. Deliberately bypasses
// actions/executor.ts's propose()/gate pipeline (unlike every evidence-based
// skill in this app): this is a human explicitly asking for a disposable
// demo object right now, not an automated proposal that needs review, so
// routing it through the gate's "evidence strength" scoring would be a
// category mismatch - there is no source to cite, only the person's own
// click. Mirrors the precedent already set by the Phase 2.1/2.3 debug
// buttons, which also call actions/* modules directly.
export async function createSampleIssue(projectKey: string): Promise<SampleIssueState> {
    const issueTypeId = await pickDefaultIssueTypeId(projectKey);
    if (!issueTypeId) {
        throw new Error(`no usable issue type found in project ${projectKey}`);
    }
    const { result, inverse } = await createIssueAction.execute({
        projectKey,
        issueTypeId,
        summary: 'Gina sample issue - safe to ignore',
        description: 'Created by Gina\'s "Try Gina" first-run demo. Use the "Clean up" button on the Get started tab to delete it - it is harmless to leave otherwise.',
    });
    return { issueKey: result.issueKey, inverse };
}

export async function cleanupSampleIssue(state: SampleIssueState): Promise<void> {
    await createIssueAction.invert(state.inverse);
}
