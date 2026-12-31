-- D1 schema for Next-Gen Skillforge.
-- Local development (uses local Miniflare state, no Cloudflare login):
--   npx wrangler d1 execute NEXT_GEN_SKILLFORGE_DB --local --file=./schema.sql
-- Production (maintainers only; requires gitignored wrangler.production.toml):
--   npx wrangler d1 execute NEXT_GEN_SKILLFORGE_DB -c wrangler.production.toml --remote --file=./schema.sql

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_updated_at ON users (updated_at);
