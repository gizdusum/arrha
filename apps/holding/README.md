# Holding page (`apps/holding`)

What arrha.app shows until the testnet demo is published: one static page with an early-access
form, and a privacy notice at `/privacy/`, in the Bosphorus night brand. No external fonts, no
trackers, nothing from another origin.

`src/river.js` is the only script, served from the site (CSP `script-src 'self'`). It adds the
night-river canvas, the pointer wake, ripples on focus, typing, consent and success, and the
field's valid and done states. It never touches the submit. Without it (JavaScript off, or the
file blocked) the page and the form work exactly the same, and the CSS intro still plays. Under
`prefers-reduced-motion` nothing moves: no intro, no parallax, and the river is one still frame. The form is a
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
