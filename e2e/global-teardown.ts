import { servers } from './global-setup';

export default async function globalTeardown(): Promise<void> {
  await Promise.all(
    servers.map((server) => new Promise<void>((done) => void server.close(() => done()))),
  );
}
