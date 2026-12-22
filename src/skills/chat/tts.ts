// Real neural text-to-speech via ElevenLabs, as an upgrade over the browser's
// own speechSynthesis voices (still the fallback - see App.jsx's speakText()).
// This is the one place in the app that makes a genuine external (non-
// Atlassian) network call, so it costs Runs-on-Atlassian eligibility - a
// deliberate, developer-confirmed tradeoff for this specific feature, not a
// default this app otherwise takes (see docs/status.md).
//
// The API key lives only in this Forge environment's encrypted variables
// (`forge variables set --encrypt ELEVENLABS_API_KEY`), read via
// process.env - it is never sent to, or visible from, the frontend.
const ELEVENLABS_API_BASE = 'https://api.elevenlabs.io/v1';
// eleven_v4 ("highest quality, emotional range") was the original choice,
// but a long chat reply's synthesis time can exceed Forge's hard 25-second
// function execution limit - confirmed live via forge logs showing
// "Function timed out" on real attempts, which speakText() then silently
// (and correctly) treats as a failure and falls back to the browser voice.
// eleven_flash_v2_5 is ElevenLabs' own documented low-latency model
// (~75ms) - the tradeoff is slightly less expressive audio for synthesis
// that reliably finishes before the platform kills the function.
const DEFAULT_MODEL_ID = 'eleven_flash_v2_5';

// Gina speaks with one voice, deliberately - a single female ElevenLabs
// premade voice (confirmed safe on a free plan; per ElevenLabs' own
// guidance, Voice Library voices return 402 on a free plan, premade voices
// don't), not a picker. No alternatives are offered.
//
// Was Sarah; switched after developer feedback that it didn't read as warm
// enough. Bella's own account description - "warm, bright, and
// professional... a deliberate, rhythmic pace that makes it highly
// intelligible and engaging for long-form listening" - was confirmed live
// against the real ElevenLabs /v1/voices response for this account, not
// assumed from third-party voice-ID mirrors (those gave conflicting
// descriptions for several voices).
export const ELEVENLABS_VOICES = [
    { id: 'hpp4J3VqNfWAUOO0d1Us', name: 'Bella' },
];
const DEFAULT_VOICE_ID = ELEVENLABS_VOICES[0].id;

export interface TtsResult {
    ok: true;
    audioBase64: string;
    contentType: string;
}
export interface TtsError {
    ok: false;
    error: string;
}

function base64FromArrayBuffer(buffer: ArrayBuffer): string {
    return Buffer.from(buffer).toString('base64');
}

// Never throws - a missing key or a failed request both come back as a
// plain { ok: false } the frontend can fall back to browser TTS on, since
// this is an enhancement over that baseline, not a hard dependency.
export async function textToSpeechElevenLabs(text: string, voiceId?: string): Promise<TtsResult | TtsError> {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) {
        return { ok: false, error: 'ELEVENLABS_API_KEY is not configured for this environment.' };
    }
    if (!text.trim()) {
        return { ok: false, error: 'text is required' };
    }

    const resolvedVoiceId = voiceId && ELEVENLABS_VOICES.some((v) => v.id === voiceId) ? voiceId : DEFAULT_VOICE_ID;

    try {
        const res = await fetch(`${ELEVENLABS_API_BASE}/text-to-speech/${resolvedVoiceId}`, {
            method: 'POST',
            headers: {
                'xi-api-key': apiKey,
                'Content-Type': 'application/json',
                Accept: 'audio/mpeg',
            },
            body: JSON.stringify({ text, model_id: DEFAULT_MODEL_ID }),
        });

        if (!res.ok) {
            const bodyText = await res.text().catch(() => '');
            return { ok: false, error: `ElevenLabs request failed: ${res.status} ${bodyText.slice(0, 200)}` };
        }

        const buffer = await res.arrayBuffer();
        return { ok: true, audioBase64: base64FromArrayBuffer(buffer), contentType: 'audio/mpeg' };
    } catch (err) {
        return { ok: false, error: `ElevenLabs request threw: ${String(err)}` };
    }
}
