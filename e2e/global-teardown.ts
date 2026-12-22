import { admin, geocode, mp, smtp, tiles } from './global-setup';

export default async function globalTeardown(): Promise<void> {
  for (const server of [admin, geocode, mp.server, smtp.server, tiles]) {
    await new Promise<void>((done) => server.close(() => done()));
  }
}
