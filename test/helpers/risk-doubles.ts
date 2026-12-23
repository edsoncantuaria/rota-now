/* HTTP doubles of Fogo Cruzado and OpenRouter (tests only). No external network, no paid call. */
import { createServer, type Server } from 'node:http';

const reply = (response: import('node:http').ServerResponse, data: unknown) => {
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify(data));
};

/** A moment the way the API writes it: Brasília wall time with a `Z` it does not mean. */
export const brasiliaStamp = (at: number): string => new Date(at - 3 * 3_600_000).toISOString();

/** One state (RJ) with one occurrence at the given point, one hour old. */
export function createFogoDouble(at = { lat: -22.9035, lng: -43.56 }) {
  const paths: string[] = [];
  const agents: string[] = [];
  const server: Server = createServer((request, response) => {
    const path = request.url ?? '';
    paths.push(path);
    agents.push(request.headers['user-agent'] ?? '');
    if (path === '/auth/login') return reply(response, { data: { accessToken: 'double-token' } });
    if (path === '/states')
      return reply(response, { data: [{ id: 'rj', name: 'Rio de Janeiro' }] });
    reply(response, {
      pageMeta: { hasNextPage: false },
      data: [
        {
          id: 'occurrence-test',
          latitude: String(at.lat),
          longitude: String(at.lng),
          date: brasiliaStamp(Date.now() - 3_600_000),
          victims: [],
        },
      ],
    });
  });
  return { server, paths, agents };
}

/**
 * A search answer with one verifiable mention and two that must be dropped: one without a link
 * and one whose link the search never cited. The texts say they are test content.
 */
export function mentionsAnswer(now = Date.now(), cost = 0.008) {
  const when = new Date(now - 2 * 3_600_000).toISOString();
  const url = 'https://noticias.example.com/teste/bloqueio';
  const item = {
    summary: 'Relato de teste: bloqueio parcial de via.',
    category: 'blockade',
    source: 'Fonte de teste',
    published_at: when,
  };
  return {
    choices: [
      {
        message: {
          content: JSON.stringify({
            items: [
              { ...item, url },
              { ...item, summary: 'Sem link', url: '' },
              { ...item, summary: 'Link não citado', url: 'https://inventado.example.com/x' },
            ],
          }),
          annotations: [{ type: 'url_citation', url_citation: { url } }],
        },
      },
    ],
    usage: { cost },
  };
}

export function createOpenRouterDouble() {
  const requests: { model: string; plugins: unknown; prompt: string }[] = [];
  const server: Server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const data = JSON.parse(body) as {
      model: string;
      plugins: unknown;
      messages: { content: string }[];
    };
    requests.push({ model: data.model, plugins: data.plugins, prompt: data.messages[0]!.content });
    reply(response, mentionsAnswer());
  });
  return { server, requests };
}

export const listenLocal = (server: Server): Promise<string> =>
  new Promise((done) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      done(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`);
    });
  });
