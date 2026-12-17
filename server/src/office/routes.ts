import type { FastifyInstance } from 'fastify';
import type { Database } from 'better-sqlite3';
import { getOffice } from './office.js';

export function registerOfficeRoutes(app: FastifyInstance, db: Database, now: () => Date): void {
  app.get('/api/office', async () => getOffice(db, now()));
}
