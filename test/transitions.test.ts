jest.mock('@forge/api', () => ({
    __esModule: true,
    default: { asApp: jest.fn() },
    route: (strings: TemplateStringsArray, ...values: unknown[]) =>
        strings.reduce((acc, s, i) => acc + s + (values[i] ?? ''), ''),
}));

import api from '@forge/api';
import {
    findTransitionTo, DONE_STATUS_NAMES, IN_PROGRESS_STATUS_NAMES, isMarkedWorkInProgress, targetStatusNamesFor,
} from '../src/skills/workSync/transitions';

const mockRequestJira = jest.fn();
const mockAsApp = api.asApp as jest.Mock;

function jsonResponse(status: number, body: unknown) {
    return { ok: status >= 200 && status < 300, status, json: async () => body };
}

beforeEach(() => {
    mockRequestJira.mockReset();
    mockAsApp.mockReset().mockReturnValue({ requestJira: mockRequestJira });
});

describe('skills/workSync/transitions findTransitionTo', () => {
    it('finds a transition whose target status matches one of the given names', async () => {
        mockRequestJira.mockResolvedValue(jsonResponse(200, {
            transitions: [{ id: '11', to: { name: 'Blocked' } }, { id: '31', to: { name: 'Done' } }],
        }));

        const result = await findTransitionTo('MOBL-58', DONE_STATUS_NAMES);

        expect(result).toEqual({ id: '31', toName: 'Done' });
    });

    it('returns null when no transition matches', async () => {
        mockRequestJira.mockResolvedValue(jsonResponse(200, { transitions: [{ id: '11', to: { name: 'Blocked' } }] }));
        expect(await findTransitionTo('MOBL-58', DONE_STATUS_NAMES)).toBeNull();
    });

    it('returns null when the transitions request fails', async () => {
        mockRequestJira.mockResolvedValue(jsonResponse(404, {}));
        expect(await findTransitionTo('MOBL-58', DONE_STATUS_NAMES)).toBeNull();
    });
});

describe('skills/workSync/transitions isMarkedWorkInProgress', () => {
    it.each(['WIP: add login throttling', 'Work in progress - do not review yet', 'DRAFT: initial pass', 'fix(auth): do not merge until QA signs off', 'wip-feature-branch'])(
        'recognizes "%s" as work-in-progress',
        (text) => {
            expect(isMarkedWorkInProgress(text)).toBe(true);
        }
    );

    it('does not flag ordinary titles that merely contain similar substrings', () => {
        expect(isMarkedWorkInProgress('Fix cart-total rounding bug (support ticket #4821)')).toBe(false);
        expect(isMarkedWorkInProgress('Swipe gesture improvements')).toBe(false);
    });
});

describe('skills/workSync/transitions targetStatusNamesFor', () => {
    it('keeps the default (Done) when a merged PR shows no work-in-progress signal', () => {
        expect(targetStatusNamesFor(DONE_STATUS_NAMES, 'Fixes MOBL-58 rounding bug')).toBe(DONE_STATUS_NAMES);
    });

    it('downgrades a merged PR to In Progress when its text is marked WIP', () => {
        expect(targetStatusNamesFor(DONE_STATUS_NAMES, 'WIP: partial fix for MOBL-58, more to come')).toBe(IN_PROGRESS_STATUS_NAMES);
    });

    it('leaves a non-Done default (e.g. an opened PR proposing In Progress) unaffected either way', () => {
        expect(targetStatusNamesFor(IN_PROGRESS_STATUS_NAMES, 'WIP: MOBL-58')).toBe(IN_PROGRESS_STATUS_NAMES);
    });
});
