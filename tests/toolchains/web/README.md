# Web toolchain evidence

Run `npm run toolchain:web` to validate the fixed fixture assets, build the minimal PWA with Vite,
and load every artifact in Chromium, Firefox, and WebKit.

Run `npm run toolchain:web:generated` to build the production app, download its current ZIP in
Chromium, verify the Doctor hashes, overlay all eight generated Web MVP artifacts into this PWA, and
run the same three-browser consumer test. `artifact-validation.json` records product-export
provenance for favicon, touch icon, regular/maskable PNGs, the manifest fragment, and README.

Playwright WebKit is not presented as real Safari or iOS Safari evidence.
