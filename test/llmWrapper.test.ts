jest.mock('@forge/llm', () => ({
    chat: jest.fn(),
}));

import { chat } from '@forge/llm';
import { callLlm } from '../src/llm/wrapper';

const mockChat = chat as jest.Mock;

function chatResponse(content: string) {
    return { choices: [{ message: { content } }] };
}

describe('llm/wrapper callLlm', () => {
    beforeEach(() => {
        mockChat.mockReset();
    });

    it('parses valid JSON on the first attempt', async () => {
        mockChat.mockResolvedValueOnce(chatResponse('{"status":"ok"}'));
        const result = await callLlm({
            skillName: 'status',
            systemPrompt: 'answer with status',
            context: 'MOBL-58 is in progress',
            schemaDescription: '{status: string}',
        });
        expect(result.parsed).toEqual({ status: 'ok' });
        expect(mockChat).toHaveBeenCalledTimes(1);
    });

    it('strips a markdown code fence before parsing', async () => {
        mockChat.mockResolvedValueOnce(chatResponse('```json\n{"status":"ok"}\n```'));
        const result = await callLlm<{ status: string }>({
            skillName: 'status',
            systemPrompt: 'answer with status',
            context: 'MOBL-58 is in progress',
            schemaDescription: '{status: string}',
        });
        expect(result.parsed).toEqual({ status: 'ok' });
    });

    it('retries once on invalid JSON, then succeeds', async () => {
        mockChat
            .mockResolvedValueOnce(chatResponse('not json'))
            .mockResolvedValueOnce(chatResponse('{"status":"ok"}'));
        const result = await callLlm({
            skillName: 'status',
            systemPrompt: 'answer with status',
            context: 'MOBL-58 is in progress',
            schemaDescription: '{status: string}',
        });
        expect(result.parsed).toEqual({ status: 'ok' });
        expect(mockChat).toHaveBeenCalledTimes(2);
    });

    it('throws after a second invalid response', async () => {
        mockChat
            .mockResolvedValueOnce(chatResponse('not json'))
            .mockResolvedValueOnce(chatResponse('still not json'));
        await expect(callLlm({
            skillName: 'status',
            systemPrompt: 'answer with status',
            context: 'MOBL-58 is in progress',
            schemaDescription: '{status: string}',
        })).rejects.toThrow(/invalid JSON after retry for skill "status"/);
        expect(mockChat).toHaveBeenCalledTimes(2);
    });

    it('caps context size before sending it to the model', async () => {
        mockChat.mockResolvedValueOnce(chatResponse('{"status":"ok"}'));
        const longContext = 'x'.repeat(50000);
        await callLlm({
            skillName: 'status',
            systemPrompt: 'answer with status',
            context: longContext,
            schemaDescription: '{status: string}',
        });
        const sentContext = mockChat.mock.calls[0][0].messages[1].content;
        expect(sentContext.length).toBe(20000);
    });
});
