-- Runs automatically on first container init (postgres image convention:
-- everything in /docker-entrypoint-initdb.d/ executes once, only when the
-- data volume is empty). Creates a database dedicated to
-- `pnpm test:integration`, kept fully separate from the `acceso` database
-- that `pnpm dev` uses — see TEST_DATABASE_URL in .env.example and
-- docs/architecture.md.
CREATE DATABASE acceso_test OWNER acceso;
