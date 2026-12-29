# prisma-generic

A Node Alpine image containing the locked Prisma CLI for running database migrations. The current image uses Prisma ORM 8; its migration format and commands differ from Prisma 6 and 7.

The default command is `prisma db migrate`. Supply a Prisma 8 `prisma.config.ts`, emitted contract, migration files, and the database connection information your configuration requires. The working directory is `/opt/migrator`; mount the config file and the contract and migrations directories individually at their expected paths. Avoid mounting over the entire working directory, which would hide the image’s installed packages. Use a secret for the database connection string.

Prisma 8 uses `prisma contract emit` and `prisma migration plan` to prepare changes before `prisma db migrate` applies them. See the [Prisma migration documentation](https://www.prisma.io/docs/orm/migrations/applying-a-migration) for configuration and deployment details. Prisma 6/7 migration projects need to be upgraded before using this image.

## Building and testing

Run `npm ci` followed by `npm run build` (or `npm test`) to test the locally installed CLI. The TypeScript smoke test starts a temporary local PostgreSQL-compatible database, emits a contract, plans and applies a migration, reapplies it, and verifies the database. It needs free local ports and does not connect to an external database.

Run `npm run docker:build` or `docker build -t prisma-generic .` to build the image. The Docker build runs the same migration test in the build stage before copying the verified dependencies into the runtime image. `docker:build:22`, `docker:build:24`, and `docker:build:26` select a Node major version.

The image installs dependencies from `package-lock.json`. The default build uses Node 24.22.2, Alpine 3.23, and npm 12.2.3; `NODE_VERSION`, `ALPINE_VERSION`, and `NPM_VERSION` can be overridden with Docker build arguments.

Pull requests, branch pushes, and manual workflow runs build and test without publishing images. The workflow reserves its publishing step for successful pushes to `main`.
