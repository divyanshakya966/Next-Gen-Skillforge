#!/usr/bin/env node
// Deploy wrapper.
//
// Local maintainers use a gitignored `wrangler.production.toml`.
// CI (Cloudflare Workers Builds) has no access to gitignored files, so it can
// supply the production resource IDs via environment variables instead:
//   PROD_KV_NAMESPACE_ID   — 32-hex KV namespace ID
//   PROD_D1_DATABASE_ID    — UUID of the production D1 database
//
// When the config file is missing and those variables are set, a temporary
// config is generated for the deploy and removed afterwards. The public
// `wrangler.toml` keeps placeholder IDs and can never target production.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const config = 'wrangler.production.toml';
const publicConfig = 'wrangler.toml';
const kVPlaceholder = 'id = "00000000000000000000000000000000"';
const d1Placeholder = 'database_id = "00000000-0000-0000-0000-000000000000"';

const kvId = process.env.PROD_KV_NAMESPACE_ID?.trim();
const d1Id = process.env.PROD_D1_DATABASE_ID?.trim();
const kvIdRe = /^[0-9a-f]{32}$/i;
const d1IdRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let generated = false;

if (!existsSync(config)) {
  if (!kvId || !d1Id) {
    console.error(
      `Missing ${config} and no CI resource IDs found.\n`
        + 'Local maintainers: copy wrangler.production.toml.example to '
        + `${config} and fill in the production Cloudflare resource IDs.\n`
        + 'CI (Cloudflare Workers Builds): set PROD_KV_NAMESPACE_ID and '
        + 'PROD_D1_DATABASE_ID in the build environment variables.\n'
        + 'Contributors: use `npm run dev:worker` (local Miniflare) instead — '
        + 'no Cloudflare login is needed.',
    );
    process.exit(1);
  }

  if (!kvIdRe.test(kvId) || !d1IdRe.test(d1Id)) {
    console.error(
      'Invalid production resource IDs.\n'
        + 'PROD_KV_NAMESPACE_ID must be a 32-character hex ID and '
        + 'PROD_D1_DATABASE_ID must be a UUID.',
    );
    process.exit(1);
  }

  const baseConfig = readFileSync(publicConfig, 'utf8');
  if (!baseConfig.includes(kVPlaceholder) || !baseConfig.includes(d1Placeholder)) {
    console.error(
      `Cannot generate ${config}: expected placeholder IDs were not found in ${publicConfig}.`,
    );
    process.exit(1);
  }

  const generatedConfig = baseConfig
    .replace(kVPlaceholder, `id = "${kvId}"`)
    .replace(d1Placeholder, `database_id = "${d1Id}"`);
  writeFileSync(config, generatedConfig, { mode: 0o600 });
  generated = true;
}

let status = 1;
try {
  const result = spawnSync(
    'npx',
    ['wrangler', 'deploy', '-c', config, ...process.argv.slice(2)],
    { stdio: 'inherit' },
  );
  status = result.status ?? 1;
} finally {
  if (generated) rmSync(config, { force: true });
}

process.exit(status);
