# Issue #62 physical macOS authority runbook

This runbook prepares one non-Tart physical macOS authority environment. It does not create a browser release plan, candidate, release evidence, deployment, or production change, and it does not itself prove an authority pass.

## Frozen boundaries

- Use one physical Apple-silicon Mac and one brand-new dedicated APFS startup volume.
- Do not access, enumerate, start, stop, modify, delete, or reuse any Tart resource.
- Do not inspect or mutate the Issue #61 worktree.
- No existing Microsoft Edge `.app` bundle may cross into the authority volume. Edge inputs must be official Microsoft installer packages verified inside the clean environment.
- The authority transaction is one executor, one ordered `current -> previous` run, and zero retries.
- Never retain a user or host name, account, serial number, UUID, network identifier, arbitrary command/process table, environment dump, raw unified log, or unrelated path.

## Sanitized preflight snapshot

The 2026-07-24 read-only preflight established:

- Apple silicon (`arm64`, Apple M1 Pro) with 16 GB memory;
- current macOS/Safari `26.5.2`;
- one existing APFS System volume and no separate authority startup volume;
- about 415 GB free in the main APFS container;
- administrator and Secure Token available in the current session;
- SIP, Gatekeeper, and FileVault enabled;
- startup security policy is not readable without Recovery authentication;
- Apple Software Update currently offers the complete macOS Ventura `13.7.8` installer;
- Apple's Safari 18.6 authority applies to macOS Ventura and macOS Sonoma.

The current volume is not the authority environment. Its installed Safari can support only the planned current Safari row.

## Prepared installer gate

Use only `/Applications/Install macOS Ventura.app` obtained by:

```bash
/usr/sbin/softwareupdate --fetch-full-installer --full-installer-version 13.7.8
```

Before any volume or install action, the prepared app must satisfy all of these checks:

1. It is a regular application bundle in `/Applications` and contains `Contents/SharedSupport/SharedSupport.dmg`.
2. `codesign --verify --deep --strict` exits `0`.
3. The complete code-signing authority chain is Apple-owned.
4. `hdiutil verify` passes for `SharedSupport.dmg`.
5. A complete deterministic regular-file/symlink manifest and the `SharedSupport.dmg` byte count/SHA-256 are recorded in the task handoff.
6. `startosinstall --usage` and `createinstallmedia` are both present; neither is invoked during preparation.

Any missing payload, signature failure, byte drift, unavailable version, or verification warning stops the run before APFS mutation.

## Exact one-time physical steps

Perform these steps only after Commander confirms that this task and every other task using the current Mac are idle with no pending or running commands.

1. Connect power and stable internet. Confirm a current backup of the existing startup volume.
2. Open Disk Utility. Select the existing internal APFS container and choose **Add APFS Volume**.
3. Create one APFS volume named `Icon Authority 18.6`. Do not erase, repartition, or resize the existing startup volume. A reserve/quota is optional; if used, keep at least 120 GB available to the new volume and at least 180 GB free for the existing system.
4. Open `Install macOS Ventura.app`, choose **Show All Disks**, and select only `Icon Authority 18.6`.
5. Allow the installer-controlled restarts. Do not manually restart, power off, or switch volumes while installation is running.
6. In Setup Assistant, create a new local administrator. Do not use Migration Assistant, restore a backup, sign in to an Apple ID/iCloud, join MDM, or copy applications/settings from the existing system. Do not record the account name.
7. Before installing or transferring any other software, disable automatic macOS and application updates for this authority volume. Do not run Software Update.
8. Read the real system and Safari bundle versions. They must be exactly macOS `13.7.8` and Safari `18.6`. If either differs, record `unavailable` and stop; do not downgrade Safari, substitute WebKit, or rotate to another volume inside this run.
9. Keep SIP and Gatekeeper enabled. First attempt the target volume under Full Security. If Apple silicon refuses to boot the older signed macOS, shut down, hold the power button for startup options, enter Recovery, select only `Icon Authority 18.6`, and change only that volume to Reduced Security. Do not enable either kernel-extension option and do not change the existing system volume's policy.
10. Reboot only into `Icon Authority 18.6`, repeat the exact macOS/Safari version check, and stop before downloading, expanding, registering, version-probing, or launching Microsoft Edge.
11. Return the untouched zero-Edge volume to Commander. Volume creation and OS setup occur before the authority freeze and create no run record. Commander must verify this preparation task is idle with no pending/running command before appointing the one authority executor.

## One-shot authority transaction

The appointed executor owns the run from creation of the first persistent result file through terminal cleanup and publication. Ownership cannot change during that window. A handoff is allowed only before that file exists or after the owner is verified idle and the terminal result is closed.

Use a task-private directory on the authority volume. Predeclare the result path, two package paths, two expansion paths, two isolated profile paths, the deterministic local-page URL, and bounded startup/shutdown/policy windows. Record only hashes and allowlisted counts in the result; keep raw LaunchServices/process/log material local and delete it at terminal cleanup.

Execute exactly once, in this order:

1. Write the run start record with `executorCount: 1` and `zeroRetry: true`. Confirm macOS `13.7.8` build `22H730`, Safari `18.6`, `arm64`, SIP/Gatekeeper enabled, and the reviewed startup policy. Any mismatch is `unavailable/preflight-unavailable` and stops before Edge bytes exist.
2. Before downloading or expanding either package, query `/Applications`, the complete LaunchServices registry, and the process table for `com.microsoft.edgemac` plus its helpers. An unsupported query capability is `unavailable/baseline-unavailable`; a nonzero, ambiguous, malformed, truncated, or warning-mixed response is `failed/baseline-failed`. Retain only the three zero counts and a hash/byte count of the normalized query.
3. Download only these live Microsoft Enterprise Update tuples inside the clean volume:
   - current `150.0.4078.83`: `https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/a746c1d3-7688-46d9-93de-9ececc350dfe/MicrosoftEdge-150.0.4078.83.pkg`, 418,604,041 bytes, SHA-256 `846f6322d16b23ee8da31bf61651b768aafa29ea7889f9586221e1bfc3a9bb6c`;
   - previous `149.0.4022.98`: `https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/351963e1-f6ca-4391-a0a5-fb84132a0d98/MicrosoftEdge-149.0.4022.98.pkg`, 412,487,785 bytes, SHA-256 `0165f110a529d2ed8ce98ed82ef4b19c39ae6b0485b88ccd5797e710f6b9b9d5`.
4. For the current package, verify exact bytes/SHA-256, `pkgutil --check-signature`, Microsoft Team ID `UBF8T346G9`, and the complete authority-chain hash. Expand the pkg inside the private directory; never run Installer and never copy a ready-made `.app`. An unavailable official download is `unavailable/package-current-unavailable`; package or app mismatch is `integrity-failed/package-current-integrity`. Verify the complete deterministic app manifest, executable/framework hashes, nine relative symlinks, `arm64` + `x86_64`, all nested bundle identities, and `codesign --verify --deep --strict`.
5. Register only the current expanded app by its exact path with the system LaunchServices registration tool. Immediately probe `CFBundleIdentifier`, bundle version, exact registered path, and the app path identity; all must bind to current `150.0.4078.83`.
6. Start one real isolated Edge session using the predeclared profile and deterministic local page. Do not use `--version`, a synthetic driver handshake, or a second launch as authority. Within the fixed window, bind the observed GPU, network, renderer, storage, and utility helper bundle IDs and exact path hashes to the verified current app inventory. Query only bounded AppleSystemPolicy events for those exact inventory paths; any denial, overflow, ambiguity, missing helper, timeout, crash, update, or signal is terminal `failed/row-current-failed`.
7. Request bounded normal shutdown once. Prove no current app/helper inventory path remains, then repeat deep/strict signatures and the complete manifest. Drift is `integrity-failed/row-current-integrity`; residual processes or an owned command that cannot be stopped are `lifecycle-failed/cleanup-lifecycle`. Do not begin the previous row unless current exit and invariance both pass.
8. Repeat steps 4–7 once for previous `149.0.4022.98`, using distinct expansion/profile paths and the corresponding `package-previous-unavailable`, `package-previous-integrity`, `row-previous-failed`, or `row-previous-integrity` phase. Never reuse the current registration, profile, process observation, or policy window.
9. Terminal cleanup must stop every executor-owned command and prove zero exact-inventory processes and zero temporary payloads. A survivor is `lifecycle-failed/cleanup-lifecycle`; there is no retry, reordered row, replacement package, replacement volume, or second transaction.
10. Finish the bounded JSON, run the schema checker below, then perform an independent evidence/bundle rehash review before any authority claim. The schema checker alone cannot publish an authority pass or change Issue state.

If the volume already exists when step 2 begins, do not boot or claim it. Stop and ask Commander to establish its provenance and ownership first.

## Privacy-safe volume identity

On the authority volume, derive a cold-verifiable identity without printing its UUID or name:

```bash
/usr/sbin/diskutil info -plist / | node -e 'const {createHash}=require("node:crypto");const chunks=[];process.stdin.on("data",c=>chunks.push(c));process.stdin.on("end",()=>{const b=Buffer.concat(chunks);process.stdout.write(JSON.stringify({bytes:b.length,sha256:"sha256-"+createHash("sha256").update(b).digest("hex")})+"\n")})'
```

Only the resulting byte count and SHA-256 may enter the authority result.

## Preparatory result schema

The final executor writes one bounded JSON object structurally accepted by:

```bash
npm run authority:physical-macos:verify -- /absolute/path/to/authority-result.json
```

The exact schema is enforced by `scripts/physical-macos-authority-result.mjs`. This is deliberately marked `validationKind: "schema-only"`: it rejects malformed/self-conflicting claims but does not read or rehash the referenced local evidence bundle. It therefore cannot by itself prove a physical run, authorize `passed`, supersede an Issue, or close #62.

The schema structurally binds:

- one executor, UTC start/end, zero retry;
- physical Apple-silicon/dedicated fresh-volume identity and security posture;
- exact Ventura `13.7.8` build `22H730`, Apple Software Update installer bytes, and signature-chain identity;
- zero Edge application, LaunchServices registration, and process baseline;
- exactly two official Microsoft package identities in current -> previous order;
- exact version probes, app/registration/manifest identities, distinct required nested helpers, inventory-scoped AppleSystemPolicy evidence, deep/strict nested signature closure, invariant signatures/manifests, clean row exits, and terminal cleanup;
- one terminal classification: `passed`, `failed`, `unavailable`, `integrity-failed`, or `lifecycle-failed`;
- an allowlist-only privacy declaration.

The validator rejects unknown/extra fields, accessors/proxies, oversized input, nonexistent UTC dates, URL credentials/query/fragment, arbitrary paths, wrong OS/build/order/version/package identity, cross-row or duplicate path identities, nonzero baseline/denials/survivors, manifest drift, interchangeable terminal classifications, claims beyond the failure frontier, partial pass composition, or a pass containing failure evidence. Its CLI emits only a fixed schema-only envelope and never echoes rejected input.

## Stop and handoff conditions

- Only a physical result whose referenced allowlisted evidence bundle has been independently rehashed and semantically reviewed may supersede Issues #52, #42, and #41 and unblock #40. Structural validation alone never does so, and those Issues are never relabelled as historical passes.
- Any other terminal classification keeps #62 open.
- Environment preparation, installer verification, a bootable volume, a zero baseline, a version probe, or an individual browser launch cannot by itself close #62.
- This runbook never authorizes candidate creation, browser-plan persistence, release-evidence promotion, deployment, production mutation, or public-MVP wording changes.
