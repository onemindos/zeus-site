# Strapi-fed website preview

This additive application is the new editing/design candidate, not the current production
site. The root README and Payload/Next application describe the older migration target.
The preview runs **only Strapi** as its CMS; it never starts Payload, Next or the root app.
It has no runtime npm dependencies: Node's HTTP server fetches Page records server-side
on each request. No rebuild, webhook, client API token or second CMS is needed.

## Pages and design

`/`, `/about`, `/learn`, `/work-with-me`, `/building-onemind`, `/contact`.
The design (second pass, not yet owner-approved) is a founder-led editorial layout:
warm paper, ink and one crimson accent, with a matching dark theme that follows the
visitor's system setting. Type is self-hosted under the SIL Open Font License
(`web/fonts/`): Fraunces for headings, Inter for reading text, JetBrains Mono for labels.
No font, script or image is loaded from another site.

How the CMS content is laid out, with no extra fields to fill in:

- **Title**: the page headline. When it has two or more sentences, the last is set in italics.
- **Description**: the introduction under the headline.
- **Body**: every *Heading 2* starts a new numbered section. A paragraph that holds only a
  link becomes a call-to-action link; an email address written as its own link is shown large.
- The closing band shows the Contact page's own title and description, then the other
  published pages by their real titles. A page that is not published is left out of that list.
- The "three names" card (Zeus Delacruz, OneMind, ONEMINDOS) on Home and Building OneMind,
  the footer legend, the navigation labels and the button labels are code in `lib.mjs`.

All colours and fonts are the variables at the top of `style.css`. No photos, fake feeds,
testimonials, metrics, booking system or form backend are implied. The body renderer has
no image block yet. The email channel is recorded in the existing repo README.
Initial copy is authored from the task's verified facts. Zeus is the person; OneMind
is the business/method with education at its center; ONEMINDOS remains unfinished software.

All page titles, descriptions, section headings and body blocks live in the existing
real Strapi Page collection. `content.mjs` is an **initial seed**, never a frontend
fallback or simulated API. Missing slugs are inserted as drafts only. Existing documents
are preserved. Navigation, CTA labels and the design shell remain code.

## Local SQLite only

Use verified Node **22.23.5**, the baseline CMS at Strapi **5.64.0**, and the lockfiles.
Playwright **1.65.1** is a pinned development-only browser test tool. Pins were checked
against the official npm registry and Node distribution checksums. This preview does
not reuse the old root Next 15 dependency tree. Do not interpret local SQLite proof as
PostgreSQL, container, cloud, deploy, public-access or owner-admin-login acceptance.

From the website repository, with Node 22 first on PATH:

```sh
npm ci --prefix web
make validate
# Build the existing companion CMS, not a newly scaffolded CMS:
(cd /absolute/path/to/cms-preview/apps/strapi/cms && npm ci && npm run build)
# Start into a retained folder OUTSIDE Git; never point it at another process's DB:
node web/local-preview.mjs /absolute/path/to/runtime /absolute/path/to/cms-preview/apps/strapi/cms
# or: make preview RUNTIME=/absolute/path/to/runtime CMS=/absolute/path/to/cms
```

**Restarting.** A folder that does not exist yet starts a new database. Running the same
command again on a folder this launcher made restarts it with the same database, keys,
saved content, administrator account and, when they are still free, the same addresses.
It refuses a folder it did not make, a runtime made by the older launcher, and a runtime
that is still running. Stop it with Ctrl-C (or SIGTERM); nothing is deleted.

**Design mode.** While the runtime is up, a second copy of the website restarts on every
change in `web/`, so a CSS edit shows after a browser refresh:

```sh
make design RUNTIME=/absolute/path/to/runtime        # http://127.0.0.1:4321
make shots URL=http://127.0.0.1:4321 OUT=/absolute/folder   # 12 headless screenshots
```

Keep that process running in the managed process runner. Read `runtime.json` for exact
URLs and PIDs. The launcher allocates loopback ports and verifies both PID/listener
ownership and CMS health before reporting readiness. It fails if a bind race is lost.
Do not touch the parent's separate CMS preview. No public tunnel or deployment is included.
Never launch the owner's default browser during automated verification. Use headless Chromium.

The runtime folder holds the real DB, private keys and a filesystem-private editing
socket, outside Git (directory 0700; secret files/socket 0600). A read-only custom CMS
token permits Page find/findOne only and expires after seven days. There is no full-admin
token, seeded admin user or browser-visible CMS credential. Owner account creation and
public/cloud administration remain owner/parent responsibilities.

## Fine-tune the editing loop

For the retained local runtime, the filesystem-private CLI supports actual CMS edits
without creating an administrator or exposing an HTTP write API:

```sh
# Save the current editable fields to a private file outside Git:
node web/edit.mjs /absolute/runtime read home > /absolute/private-home.json
# Edit title, description and/or real Strapi body blocks in that file, then:
node web/edit.mjs /absolute/runtime update home /absolute/private-home.json
node web/edit.mjs /absolute/runtime preview home
# This saves a short-lived signed link privately to runtime/preview-link.txt.
# It does NOT open a browser or print credentials. Treat that link as a credential.
# Open deliberately yourself, or use it only inside a managed headless browser.
# Your normal published browser stays unchanged until:
node web/edit.mjs /absolute/runtime publish home
```

The bridge only permits copy updates on the six documents this runtime created (their
ids are kept in `runtime.json`, so this still holds after a restart), not arbitrary
pre-existing owner content. `seed` checks the real DB again and
never overwrites existing pages. Initial pages remain drafts until explicitly published.
When the owner establishes their own private Strapi administrator, the intended UI loop
is Content Manager → Page → edit title/description/blocks → Save → Preview → Publish.
The official free Strapi Preview handler is wired in companion `config/admin.js`.
Paid Live Preview and click-to-edit are not implemented or claimed. The owner admin UI
loop has not been independently accepted by the builder; checker must distinguish it
from the proven document-service editing loop.

Preview authorization uses an HMAC-signed, slug-bound, 15-minute token verified server-side.
The browser receives an HttpOnly SameSite cookie (Secure for HTTPS; explicit loopback HTTP
is the local-only exception). The URL is immediately redirected to its allowlisted page.
Other pages remain published. No arbitrary redirect, draft query switch or open proxy.
Drafts carry noindex; all responses are no-store; upstream redirects are rejected.
The production server requires a private mode-0600 configuration file through
`WEBSITE_CONFIG_FILE` with `siteUrl`, `cmsUrl`, scoped `apiToken`, and `previewKey`.
It binds loopback only; TLS/private access and approved publication are parent's scope.

## Reproduce real browser evidence

With the isolated runtime already running:

```sh
node web/prove-loop.mjs /absolute/runtime /absolute/new-evidence-folder
```

This intentionally publishes the six seeded pages, changes Home's real CMS draft,
checks a separate anonymous published browser, exercises the official signed preview,
checks anonymous draft denial and token scope, publishes, observes the new text without
rebuild, and restores the original copy through CMS. Use only the dedicated test runtime;
do not run it against owner-edited content without approval. It takes desktop 1440×1000
and mobile 390×844 screenshots for all six routes, tests mobile navigation/internal links,
and records the source and runtime identity in proof.json. No API responses are mocked.

Automated evidence is builder verification, not independent checker approval. Checker
must open the actual pages and independently repeat a reversible real CMS edit cycle.
Never include private runtime JSON, signed preview links or credentials in PRs/artifacts.

## Publication safety

Only feature branches and draft PRs are authorized. Both repositories' deployment/image
workflows are main-push/manual only; do not merge or dispatch them. Root infrastructure,
Payload source and deployment workflows remain unchanged. The current production root
application is not certified by this preview's checks. Parent chooses migration/publication.
