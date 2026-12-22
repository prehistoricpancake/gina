jest.mock('@forge/kvs', () => ({
    kvs: {
        getSecret: jest.fn(),
        setSecret: jest.fn(),
        get: jest.fn(),
        set: jest.fn(),
    },
}));

import { kvs } from '@forge/kvs';
import { getOrCreateWebhookSecret, rotateWebhookSecret, recordWebhookReceived, getLastWebhookReceivedAt } from '../src/store/vcsWebhook';

const mockGetSecret = kvs.getSecret as jest.Mock;
const mockSetSecret = kvs.setSecret as jest.Mock;
const mockGet = kvs.get as jest.Mock;
const mockSet = kvs.set as jest.Mock;

beforeEach(() => {
    mockGetSecret.mockReset();
    mockSetSecret.mockReset();
    mockGet.mockReset();
    mockSet.mockReset();
});

describe('store/vcsWebhook getOrCreateWebhookSecret', () => {
    it('returns the existing secret without creating a new one', async () => {
        mockGetSecret.mockResolvedValue('existing-secret');
        const secret = await getOrCreateWebhookSecret();
        expect(secret).toBe('existing-secret');
        expect(mockSetSecret).not.toHaveBeenCalled();
    });

    it('generates and stores a new secret when none exists', async () => {
        mockGetSecret.mockResolvedValue(undefined);
        const secret = await getOrCreateWebhookSecret();
        expect(secret).toEqual(expect.any(String));
        expect(secret.length).toBeGreaterThan(10);
        expect(mockSetSecret).toHaveBeenCalledWith('vcs-webhook-secret', secret);
    });
});

describe('store/vcsWebhook rotateWebhookSecret', () => {
    it('always generates and stores a fresh secret', async () => {
        mockGetSecret.mockResolvedValue('old-secret');
        const secret = await rotateWebhookSecret();
        expect(secret).not.toBe('old-secret');
        expect(mockSetSecret).toHaveBeenCalledWith('vcs-webhook-secret', secret);
    });
});

describe('store/vcsWebhook recordWebhookReceived / getLastWebhookReceivedAt', () => {
    it('stores a timestamp when a webhook is received', async () => {
        await recordWebhookReceived();
        expect(mockSet).toHaveBeenCalledWith('vcs-webhook-last-received-at', expect.any(String));
    });

    it('returns null when no webhook has ever been received', async () => {
        mockGet.mockResolvedValue(undefined);
        expect(await getLastWebhookReceivedAt()).toBeNull();
    });

    it('returns the stored timestamp once one exists', async () => {
        mockGet.mockResolvedValue('2026-12-22T18:00:00.000Z');
        expect(await getLastWebhookReceivedAt()).toBe('2026-12-22T18:00:00.000Z');
    });
});
