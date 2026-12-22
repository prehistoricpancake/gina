import { textToSpeechElevenLabs, ELEVENLABS_VOICES } from '../src/skills/chat/tts';

const originalFetch = global.fetch;
const originalKey = process.env.ELEVENLABS_API_KEY;

function jsonArrayBuffer(bytes: number[]) {
    return new Uint8Array(bytes).buffer;
}

beforeEach(() => {
    global.fetch = jest.fn() as unknown as typeof fetch;
});

afterEach(() => {
    global.fetch = originalFetch;
    if (originalKey === undefined) {
        delete process.env.ELEVENLABS_API_KEY;
    } else {
        process.env.ELEVENLABS_API_KEY = originalKey;
    }
});

describe('skills/chat textToSpeechElevenLabs', () => {
    it('fails cleanly (not a throw) when no API key is configured', async () => {
        delete process.env.ELEVENLABS_API_KEY;
        const result = await textToSpeechElevenLabs('Hello there');
        expect(result).toEqual({ ok: false, error: expect.stringContaining('ELEVENLABS_API_KEY') });
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('fails cleanly when the text is empty', async () => {
        process.env.ELEVENLABS_API_KEY = 'test-key';
        const result = await textToSpeechElevenLabs('   ');
        expect(result.ok).toBe(false);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('calls the correct ElevenLabs route with the default voice and model, and returns base64 audio', async () => {
        process.env.ELEVENLABS_API_KEY = 'test-key';
        (global.fetch as jest.Mock).mockResolvedValue({
            ok: true,
            arrayBuffer: async () => jsonArrayBuffer([1, 2, 3]),
        });

        const result = await textToSpeechElevenLabs('Hello there');

        expect(global.fetch).toHaveBeenCalledWith(
            `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICES[0].id}`,
            expect.objectContaining({
                method: 'POST',
                headers: expect.objectContaining({ 'xi-api-key': 'test-key', Accept: 'audio/mpeg' }),
            })
        );
        const [, options] = (global.fetch as jest.Mock).mock.calls[0];
        expect(JSON.parse(options.body)).toEqual({ text: 'Hello there', model_id: 'eleven_flash_v2_5' });
        expect(result).toEqual({ ok: true, audioBase64: expect.any(String), contentType: 'audio/mpeg' });
    });

    it('falls back to the default voice id when given one that is not in the known list', async () => {
        process.env.ELEVENLABS_API_KEY = 'test-key';
        (global.fetch as jest.Mock).mockResolvedValue({ ok: true, arrayBuffer: async () => jsonArrayBuffer([1]) });

        await textToSpeechElevenLabs('Hi', 'some-made-up-voice-id');

        expect(global.fetch).toHaveBeenCalledWith(
            `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICES[0].id}`,
            expect.anything()
        );
    });

    it('returns ok: false (not a throw) when ElevenLabs responds with an error status', async () => {
        process.env.ELEVENLABS_API_KEY = 'test-key';
        (global.fetch as jest.Mock).mockResolvedValue({ ok: false, status: 401, text: async () => 'invalid_api_key' });

        const result = await textToSpeechElevenLabs('Hello');

        expect(result).toEqual({ ok: false, error: expect.stringContaining('401') });
    });

    it('returns ok: false (not a throw) when the request itself throws', async () => {
        process.env.ELEVENLABS_API_KEY = 'test-key';
        (global.fetch as jest.Mock).mockRejectedValue(new Error('network down'));

        const result = await textToSpeechElevenLabs('Hello');

        expect(result).toEqual({ ok: false, error: expect.stringContaining('network down') });
    });
});
