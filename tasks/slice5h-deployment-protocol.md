# Slice 5H deployment readback

Local `dist`, `_headers`, and a successful Cloudflare upload are not production evidence. The release candidate is deployed only after both readback gates pass against its final public HTTPS origin.

## HTTP and byte gate

```bash
npm run release:deployment:http -- \
  --origin https://PUBLIC_HOST \
  --candidate-id sha256-CANDIDATE \
  --output tasks/release-evidence/records/deployment/CANDIDATE/deployment-http.json
```

The command rejects localhost, IP literals, credentials, ports, redirects to another origin/path, and non-HTTPS input. It verifies the workbench and four public pages, Cloudflare security headers, exact non-cached update metadata, the fingerprinted JavaScript path, the unique PathKit WASM MIME/bytes, and Service Worker precache reference. It writes `running` before network access and replaces any older pass with `failed` on error.

## Browser and offline-export gate

```bash
ICON_DEPLOYED_ORIGIN=https://PUBLIC_HOST \
ICON_RELEASE_CANDIDATE_ID=sha256-CANDIDATE \
ICON_DEPLOYMENT_BROWSER=chrome \
npm run release:deployment:browser
```

The browser gate verifies the repository candidate before and after the run, waits for a controller, imports the canonical path-only fixture, validates an online default ZIP, reloads the production origin with the selected browser context offline, restores the project, edits it, and validates another default three-target ZIP. Its transient result is `.tmp/deployment/browser-readback.json`; copy it below `tasks/release-evidence/records/deployment/CANDIDATE/` only after checking that its candidate ID and browser version are exact.

Run the browser gate separately for each intended production browser where protocol-level offline mode is authoritative. This gate does not substitute Playwright engines for real Safari, iOS Safari, or the two-version browser support matrix.
