import api, { route } from '@forge/api';
import { getPage } from '../context/confluence';

// Confluence pages are versioned as a whole document, so "edit a section"
// means: the caller (a skill) reads the current body, splices in its
// section, and passes the full new body here. This module only owns the
// write/version/undo mechanics, not section splicing.
export interface EditPageSectionInput {
    pageId: string;
    newBody: string;
    // The version number the proposal assumed was current. When given and
    // no longer true, execute() refuses rather than overwrite an edit made
    // after the evidence was gathered (Phase 2.3's stale-state check).
    expectedVersionNumber?: number;
}

export interface EditPageSectionInverse {
    pageId: string;
    previousBody: string;
    // The version our write actually published. Undo refuses if the page
    // has moved past it (Phase 2.3's "undo only succeeds if nothing changed").
    newVersionNumber: number;
}

export async function execute(input: EditPageSectionInput): Promise<{ inverse: EditPageSectionInverse }> {
    const page = await getPage(input.pageId);
    if (!page) {
        throw new Error(`editPageSection(${input.pageId}): page not found`);
    }
    if (input.expectedVersionNumber !== undefined && page.version.number !== input.expectedVersionNumber) {
        throw new Error(`editPageSection(${input.pageId}): current version is ${page.version.number}, expected ${input.expectedVersionNumber} - refusing to overwrite stale state`);
    }
    const previousBody: string = page.body?.storage?.value ?? '';
    const newVersionNumber = page.version.number + 1;

    const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${input.pageId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            id: input.pageId,
            status: 'current',
            title: page.title,
            body: { representation: 'storage', value: input.newBody },
            version: { number: newVersionNumber },
        }),
    });
    if (!res.ok) {
        throw new Error(`editPageSection(${input.pageId}) failed: ${res.status}`);
    }

    return { inverse: { pageId: input.pageId, previousBody, newVersionNumber } };
}

// Confluence has no "go back to version N" write - undo publishes a new
// version whose body matches the old one, per the API's own versioning
// model. Refuses if the page has moved past the version our write left it
// at, rather than clobbering whatever changed it since.
export async function invert(inverse: EditPageSectionInverse): Promise<void> {
    const page = await getPage(inverse.pageId);
    if (!page) {
        throw new Error(`editPageSection undo(${inverse.pageId}): page not found`);
    }
    if (page.version.number !== inverse.newVersionNumber) {
        throw new Error(`editPageSection undo: page ${inverse.pageId} is now at version ${page.version.number} (expected ${inverse.newVersionNumber}) - it has changed since the write, refusing to undo`);
    }

    await execute({ pageId: inverse.pageId, newBody: inverse.previousBody });
}
