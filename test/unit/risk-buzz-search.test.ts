import { describe, expect, it } from 'vitest';
import type { Env } from '../../src/env';
import { searchMentions } from '../../src/risk/buzz/openrouter';
import { parseMentions } from '../../src/risk/buzz/parse';
import { placeOf } from '../../src/risk/buzz/place';
import { mentionsAnswer } from '../helpers/risk-doubles';

const NOW = Date.parse('2026-12-23T15:00:00Z');

describe('web mentions search', () => {
  it('asks for an answer without reasoning and with room to write it', async () => {
    let body: unknown;
    const send: typeof fetch = async (_url, init) => {
      body = JSON.parse(String(init?.body));
      return Response.json(mentionsAnswer(NOW));
    };
    const env = { OPENROUTER_API_KEY: 'test-key' } as Env;
    await searchMentions(env, placeOf(-22.93, -43.17, 'Catete'), NOW, send);
    expect(body).toMatchObject({
      reasoning: { enabled: false },
      plugins: [{ id: 'web', engine: 'exa' }],
      temperature: 0,
    });
    expect((body as { max_tokens: number }).max_tokens).toBeGreaterThanOrEqual(2000);
  });

  it('fails on a cut answer instead of reading the reasoning', () => {
    const { choices } = mentionsAnswer(NOW);
    const { content, annotations } = choices[0]!.message;
    // The reasoning holds a parseable answer on purpose: it must still be ignored.
    for (const empty of [null, '']) {
      const message = { content: empty, reasoning: content, annotations };
      expect(() => parseMentions({ choices: [{ finish_reason: 'length', message }] }, NOW)).toThrow(
        'search answer without content (finish_reason: length)',
      );
    }
  });

  it('reads the answer inside a code fence with words around it', () => {
    const answer = mentionsAnswer(NOW);
    const { message } = answer.choices[0]!;
    message.content = `Resultado:\n\`\`\`json\n${message.content}\n\`\`\`\nFim.`;
    expect(parseMentions(answer, NOW)).toEqual([
      expect.objectContaining({ source: 'Fonte de teste', category: 'blockade' }),
    ]);
  });
});
