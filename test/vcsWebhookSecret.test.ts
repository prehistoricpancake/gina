jest.mock('@forge/kvs', () => ({
    kvs: {
        getSecret: jest.fn(),
        setSecret: jest.fn(),
    },
}));

import { kvs } from '@forge/kvs';
import { getOrCreateWebhookSecret, rotateWebhookSecret } from '../src/store/vcsWebhook';

const mockGetSecret = kvs.getSecret as jest.Mock;
const mockSetSecret = kvs.setSecret as jest.Mock;

beforeEach(() => {
    mockGetSecret.mockReset();
    mockSetSecret.mockReset();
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
