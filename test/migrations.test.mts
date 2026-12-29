import assert from 'node:assert/strict';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createServer, type AddressInfo, type Server as NetServer } from 'node:net';
import { test } from 'node:test';
import { startPrismaDevServer } from '@prisma/dev';
import pg from 'pg';

interface PackageLock {
  packages: {
    'node_modules/prisma': { version: string; bin: { prisma: string } };
  };
}

const root: string = resolve(import.meta.dirname, '..');
const lock: PackageLock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8')) as PackageLock;
const version: string = lock.packages['node_modules/prisma'].version;
const cli: string = join(root, 'node_modules', 'prisma', lock.packages['node_modules/prisma'].bin.prisma);

async function freePort(): Promise<number> {
  const listener: NetServer = createServer();
  await new Promise<void>((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const address: AddressInfo | string | null = listener.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
  return address.port;
}

test('the locked Prisma CLI applies migrations repeatedly', { timeout: 120_000 }, async () => {
  // The fixture lives under the project so its config resolves installed Prisma packages.
  const directory: string = await mkdtemp(join(root, '.migration-test-'));
  let server: Awaited<ReturnType<typeof startPrismaDevServer>> | undefined;
  const prisma: (...args: string[]) => Promise<string> = async (...args: string[]): Promise<string> => {
    const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [cli, ...args], {
      cwd: directory, env: { ...process.env, DATABASE_URL: server?.database.connectionString ?? 'postgresql://localhost/test', NO_COLOR: '1', PRISMA_DISABLE_TELEMETRY: '1' },
    });
    let output: string = '';
    child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    child.stderr.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    const code: number | null = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    assert.equal(code, 0, `prisma ${args.join(' ')} failed:\n${output}`);
    return output;
  };
  try {
    assert.equal((await prisma('--version')).trim(), version);
    await mkdir(join(directory, 'prisma'));
    await writeFile(join(directory, 'prisma.config.ts'), `
import { definePrismaConfig } from 'prisma/config';
import { defineConfig } from '@prisma/orm-postgres/config';
export default definePrismaConfig({
  orm: defineConfig({ contract: './prisma/contract.prisma', db: { connection: process.env.DATABASE_URL! } }),
  skills: { check: false },
});
`);
    await writeFile(join(directory, 'prisma', 'contract.prisma'), `
// use prisma-8
capabilities {
  +postgres18
  +postgresDriver
}
model Smoke {
  id Int @id
  message String
}
`);
    await prisma('contract', 'emit');
    await prisma('migration', 'plan', '--name', 'smoke');
    const databasePort: number = await freePort();
    let shadowDatabasePort: number = await freePort();
    while (shadowDatabasePort === databasePort) shadowDatabasePort = await freePort();
    server = await startPrismaDevServer({ extensions: 'none', databasePort, shadowDatabasePort });
    await prisma('db', 'migrate');
    const db: pg.Client = new pg.Client({ connectionString: server.database.connectionString });
    await db.connect();
    try {
      await db.query('INSERT INTO "Smoke" (id, message) VALUES (1, $1)', ['migrated']);
      await prisma('db', 'migrate');
      const result: pg.QueryResult<{ message: string }> = await db.query('SELECT message FROM "Smoke" WHERE id = 1');
      assert.deepEqual(result.rows, [{ message: 'migrated' }]);
      await prisma('db', 'verify');
    } finally {
      await db.end();
    }
  } finally {
    try {
      await server?.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});



