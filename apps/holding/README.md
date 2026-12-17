# Holding page (`apps/holding`)

What arrha.app shows until the testnet demo is published: one static page, no scripts, no
external fonts, no trackers, no forms. Serve the folder as is (`index.html`, `favicon.svg`).

`pnpm --filter @arrha/holding test` checks the size budget (under 30 KB), that nothing is
loaded from another host, the phone and preview meta tags, and the wording rules.
