# Holding page (`apps/holding`)

What arrha.app shows until the testnet demo is published: one static page with an early-access
form, and a privacy notice at `/privacy/`. No scripts, no external fonts, no trackers. The form is a
plain HTML POST to `/api/waitlist` (`apps/waitlist`); the service redirects back to
`/?joined=1#joined` or `/?error=<code>#error-<code>`, and CSS `:target` shows the message.

```bash
pnpm --filter @arrha/holding build:site   # src/ -> dist/
```

The build fills in the privacy contact address: `hello@arrha.app` by default, or
`ARRHA_PRIVACY_CONTACT=<address>` to override it. An invalid address stops the build. Serve `dist/` as
is; deployment is in `deploy/README.md`.

`pnpm --filter @arrha/holding test` builds into a temporary folder and checks the size budget
(under 30 KB), that nothing is loaded from another host, the phone and preview meta tags, the
form and its messages, what the privacy notice must say, and the wording rules.
