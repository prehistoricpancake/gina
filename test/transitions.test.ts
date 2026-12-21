jest.mock('@forge/api', () => ({
    __esModule: true,
    default: { asApp: jest.fn() },
    route: (strings: TemplateStringsArray, ...values: unknown[]) =>
        strings.reduce((acc, s, i) => acc + s + (values[i] ?? ''), ''),
}));

import api from '@forge/api';
import { findTransitionTo, DONE_STATUS_NAMES } from '../src/skills/workSync/transitions';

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
