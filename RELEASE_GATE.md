# Release gate: ellmos-system-gui

## Release preparation 0.2.54 — 2027-01-02

Open the Windows package for the first time and a second time. The start page must appear without a code in both cases. Sign out in the page and confirm that it stays signed out until the next start. Let another program hold the port of the last start. The app must still open. Then make a start fail, for example with an empty `.git` folder in the workspace, and check that the app window names the reason. Repeat with a runtime that sends no reason. The window must ask the user to try again.

Without Ollama or LM Studio, open the chat model settings in German and English. They must say what is missing and where to get it. Arabic shows the English text until it is translated.

## Release 0.2.53 — 2026-12-30

[Tag and ZIP](https://github.com/open201miles/201miles-universal-gui/releases/tag/v0.2.53) from `242a71e38eea435c66b77d8fc1415e7142e897d9` passed 1,952 source tests and six distribution tests. The archive has SHA-256 `ec8ada0bc9d886a13e4bf6ec1ac1e0ef1c1ced95c15bd9c0f665e14c8177364e`.

Export a calendar PDF with a character outside the supported font. Check the warning, switch languages without a second export and open the HTML sheet. Verify that a new selection, a failed request and a legacy host cannot leave stale advice on screen.

Use synthetic report data. Check both file lists before copying, a missing warning list, and a privacy block after a successful prompt. A blocked response must leave no earlier prompt available to copy.

Compare the Telegram connection check on a host without a one-time notice and on a device with both notice actions and a readable schedule. Follow the link without opening the notice panel. No notice data should be fetched until the panel opens. No message should be sent.

## Release 0.2.52 — 2026-12-29

[Tag and ZIP](https://github.com/open201miles/201miles-universal-gui/releases/tag/v0.2.52) from `9e12e32e08e25291be9df1e610394cc0989b536e` passed independent review in #316, 1,927 source tests and six distribution tests. The downloaded archive matched SHA-256 `f89fdbe13ebd138e65a96e957f15a660f1ec8caa5caaeb605bcd7a5e34fbb9a8` on Windows and macOS.

On a paired local host, reserve a task in one tab and confirm that another tab cannot take it over or save an older edit. Renew, save, release, reload and repeat with an expired reservation. Test restored tabs and interrupted requests. Check the optional Ticket Master adapter in isolated sessions only. Keep the default credentials and networking unchanged.

On a host with an MCP inventory, open each historical server link and verify the corresponding current package. Check for a localized warning without a package recommendation when identifiers disagree. Reload with consistent data. A host without this capability must explain why it is unavailable.

Check the calendar download before and after reopening a mirrored appointment. Preserve independent copies, cancellations and event IDs. Confirm the role library keeps existing drafts after a role is withdrawn and that PingPong status checks are off by default. Repeat the checks below on the final commit, distribution and downloaded archive.

## Release 0.2.51 — 2026-12-28

[Tag and ZIP](https://github.com/open201miles/201miles-universal-gui/releases/tag/v0.2.51) from `25f2cfe45e817ad17b5ec111d56b92132453a514` passed independent review in #313, 1,892 source tests and six distribution tests. The downloaded archive matched SHA-256 `2907c99f475383beeb086ac203d5c690e59a5ca363f1a85affc18a6300cd6909`. The distribution manifest digest is `75385a5893d92e967f5f06dbe79a868dd42cd772678ad9db6a0b98c7a428e2be`. The deployed host served 468 page visits in German, English and Arabic, with 1,917 successful API reads. Neither note view overflowed at 320 pixels.

Check notes at 320 pixels. In the shared plugin view, compare observed and unknown states before and after a refresh. Open the memory diagram in every language on both hosts. Close a task, reload immediately and switch between tasks on both the task board and the Life page. In the agent library, compare installed roles with the read-only catalog. Follow a selected role into the draft and verify which agent and source actually ran. Check the default with no PingPong reader, then review and confirm a single status read with an explicitly configured test reader. Verify separate devices, a pending read, cancellation and a changed source.

Check Life with and without local sources, task reassignment and agenda exports. Verify that disabled account and notification services stay inactive. Use isolated IMAPS and HTTPS endpoints and a simulated private chat for optional checks. Verify consent, withdrawal and expiry. Repeat the gates below on the final commit, distribution and downloaded archive.

## Release 0.2.50 — 2026-12-27

[Tag and ZIP](https://github.com/open201miles/201miles-universal-gui/releases/tag/v0.2.50) from `1d583a75e875b1802bc7418380a367ee3056a533` passed independent review in #303, 1,663 source tests and six distribution tests. The paired test installation covered all 52 pages in German, English and Arabic at two widths with 1,254 successful API requests. Two packaging runs and the public download produced SHA-256 `a666e0ed81edc142cb1c385a413fbff1ae17dbd190341fee0aded34037d82046`. The distribution manifest digest is `b36b18e3f1622cd6535803c0f1d91c316beb25d1714fcfe2773b512a3c2e8ea9`. On the deployed host, 468 page visits made 1,917 successful API requests. At 320 pixels two note views overflowed in all three languages. See #304 for the correction.

## Release 0.2.49 — 2026-12-27

[Tag and ZIP](https://github.com/open201miles/201miles-universal-gui/releases/tag/v0.2.49) from `201e5b2d9a32abeee1ad7cee2b5bdc59ffe6bd05` passed independent review in #301 and #302, 1,639 source tests and six distribution tests. The paired test installation covered all 52 pages in German, English and Arabic at two widths with 1,230 successful API requests. Two packaging runs and the public download produced SHA-256 `0693a4ee052e176907e9de9ceafeb118fc8195eb74ea209384674eef8fea22d5`. The distribution manifest digest is `5eba92471c234a3bb29329020a217ac40e2dd1085e573c2d445187a4d72292d4`. The start page still reported run status as unavailable on mile201. This is the reason for the next correction.

## Release 0.2.48 — 2026-12-27

[Tag and ZIP](https://github.com/open201miles/201miles-universal-gui/releases/tag/v0.2.48) from `9c94f4097e930c25d38322180b703910a45bb591` passed independent review in #300, 1,628 source tests, six distribution tests and consumer checks on all 52 pages. Two packaging runs and the public download produced SHA-256 `949c8b7fb912e7e0b6e587e442a3a3e4422dcf78a2d7f6aa7e5cb108c42ca001`. The distribution manifest digest is `58d48b56966f3e241dd78824dad8aed291ac82e0c5124d37f3125d2c5b5fdb11`. The isolated paired host passed 1,255 requests across German, English and Arabic in two viewport sizes. Product deployment and Store acceptance are separate.

Apply this checklist to each candidate and record the results against the final commit and archive digest.

| Gate | Required evidence |
|---|---|
| Source | Independent review, green source checks, matching package, module and desktop versions. Check for private identifiers, credentials and misleading live state. |
| Build | Clean checkout, `npm ci`, `npm test`, `npm run build:release`, `npm run test:dist`, `python scripts/package_release.py`. Check the pinned version and commit, all file hashes, the license and third-party notices. Repack and compare SHA-256. |
| Consumer | Run `scripts/consumer_smoke.py` on the extracted ZIP. Exercise a paired host with German and English controls and the Arabic calendar and history. Check an older host. |
| Agents | Exercise role selection, assignment by stable ID, consent, limited reads, cancellation, failure, history, device changes and missing sources. Check both small and wide layouts. |
| Delivery | Compare the tested ZIP with the downloaded asset and consumer pins. Confirm the installed version, service, web pages and rollback path. Windows installer and Store acceptance remain separate checks. |

## Release preparation 0.2.47 — 2026-12-25

| Gate | Required evidence |
|---|---|
| Source | Version metadata, README and provenance align with the source through #286. Source tests and independent review bind to the exact candidate. |
| Static package | Build from a clean checkout with `npm ci`, `npm run build:release` and `scripts/package_release.py`. Verify every archive file against its manifest, the source commit, the MIT license and third-party notices, and the archive SHA-256. |
| **Consumer smoke and serving** | Run `scripts/consumer_smoke.py` against the extracted archive. Open the calendar and history pages of a running mile201 host in German, English and Arabic. |
| Delivery | The archive may first be installed on the maintainer's own host. Publishing the release stays a separate decision; the published archive must have the same SHA-256. |

## Release preparation 0.2.46 — 2026-12-24

| Gate | Required evidence |
|---|---|
| Source | Version metadata, README and provenance align with the source through #278. Source tests and independent review bind to the exact candidate. |
| Static package | Build from a clean checkout with `npm ci`, `npm run build:release` and `scripts/package_release.py`. Verify every archive file against its manifest, the source commit, the MIT license and third-party notices, and the archive SHA-256. |
| **Consumer smoke and serving** | Run `scripts/consumer_smoke.py` against the extracted archive. Walk the pages of a running mile201 host in German, English and Arabic. |
| Delivery | The archive may first be installed on the maintainer's own host. Publishing the release stays a separate decision; the published archive must have the same SHA-256. |

## Release preparation 0.2.45 — 2026-12-11

| Gate | Required evidence |
|---|---|
| Source | Version metadata, README and provenance align with the source through #221 and the production dependency updates from #194. Source tests and independent review bind to the exact candidate. |
| Static package | Build from a clean checkout with `npm ci`, `npm run build:release` and `scripts/package_release.py`. Verify every archive file against its manifest, the source commit, the MIT license and third-party notices, and the archive SHA-256. |
| **Consumer smoke and serving** | Run `scripts/consumer_smoke.py` against the extracted archive and the mile200 revision responsible for the pin. Run `test_gui_gux_shared_contract.py` and `test_gui_release_integrity.py` against those same bytes. |
| Dependencies and desktop | Evaluate current production audit findings. The separately released desktop bundle requires its own CI, platform artifacts and signing evidence. |
| Delivery | Keep the local candidate evidence with the archive. Release publication, consumer pins and installation require their respective gates. |

## Release evidence 0.2.44 — 2026-12-06

| Item | SOLL | IST (this commit) |
|---|---|---|
| Why 0.2.44 | Publish the `mile201`-rebranded shared GUI and Tauri desktop release plus the #207–#214 fixes | Carries the dual-address desktop updater (#208), Lock-Master loopback origin gate (#211), 201miles banner (#212), clearly fictitious report-session fixtures (#207), and `mile201` product branding (#214) on top of `v0.2.43` |
| Content | 0.2.43 plus merges #207–#214 on `main` (see README); no further application source change in this commit | Version metadata (`package.json`, `package-lock.json`, `ellmos-module.v2.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`), README, this section, matching `SOURCE_PROVENANCE.json` hashes |
| Source tests | `npm ci` and `npm test` green | Pull request CI (macOS, Ubuntu, Windows) |
| Release build | Clean checkout of the merge commit, `npm ci`, `npm run build:release`, `scripts/package_release.py` | Recorded in the GitHub release `v0.2.44`, because archive name and SHA-256 depend on the merge commit |
| Independent archive check | Commit in `dist-manifest.json` equals the tag commit; every file hash matches; archive SHA-256 re-computed; root `LICENSE` bytes equal the repository MIT license; `THIRD_PARTY_LICENSES.md` bundled | Same place as the build row; the SHA-256 is also re-computed from a download of the published asset |
| **Consumer smoke (mandatory)** | `python scripts/consumer_smoke.py --bach <BACH checkout> --dist <extracted release dist>` exits 0 and reports all pages passing BACH's own page gate | Recorded with the archive hand-over; run against the BACH revision that carries the pin |
| **Dist serving test (mandatory)** | In the BACH pin branch with `GUI_RELEASE_TEST_DIST` and `ELLMOS_SYSTEM_GUI_DIST` set to the extracted release dist: `python -m pytest system/tests/test_gui_gux_shared_contract.py system/tests/test_gui_release_integrity.py` passes, in particular `test_all_pinned_release_pages_use_exact_shared_bytes` | Recorded with the archive hand-over |
| Consumers | Pins and installation are separate gates | Not claimed here |

## Release evidence 0.2.43 — 2026-12-05

| Item | SOLL | IST (this commit) |
|---|---|---|
| Why 0.2.43 | One published archive for both consumers (user decision D-20261127-001, option A) | Before this release `open-ocean` and `bach` both pinned an unpublished 0.2.42 archive of commit `95cf176ba7f8` (on 27 November they had pinned two different unpublished 0.2.42 archives); the only published 0.2.42 archive is from `1badd9e3bc6a`. Both consumers are repinned to the 0.2.43 archive in separate pull requests |
| Content | 0.2.42 plus the 32 merges #175–#205 on `main` (see README); no further source change in this commit | Version metadata (`package.json`, `package-lock.json`, `ellmos-module.v2.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`), README, this section, matching `SOURCE_PROVENANCE.json` hashes |
| Source tests | `npm ci` and `npm test` green | Pull request CI (macOS, Ubuntu, Windows) |
| Release build | Clean checkout of the merge commit, `npm ci`, `npm run build:release`, `scripts/package_release.py` | Recorded in the GitHub release `v0.2.43`, because archive name and SHA-256 depend on the merge commit |
| Independent archive check | Commit in `dist-manifest.json` equals the tag commit; every file hash matches; archive SHA-256 re-computed; root `LICENSE` bytes equal the repository MIT license; `THIRD_PARTY_LICENSES.md` bundled | Same place as the build row; the SHA-256 is also re-computed from a download of the published asset |
| **Consumer smoke (mandatory)** | `python scripts/consumer_smoke.py --bach <BACH checkout> --dist <extracted release dist>` exits 0 and reports all pages passing BACH's own page gate | Recorded with the archive hand-over; run against the BACH revision that carries the pin |
| **Dist serving test (mandatory)** | In the BACH pin branch with `GUI_RELEASE_TEST_DIST` and `ELLMOS_SYSTEM_GUI_DIST` set to the extracted release dist: `python -m pytest system/tests/test_gui_gux_shared_contract.py system/tests/test_gui_release_integrity.py` passes, in particular `test_all_pinned_release_pages_use_exact_shared_bytes` | Recorded with the archive hand-over |
| Consumers | Pins and installation are separate gates | Not claimed here |

## Release evidence 0.2.40 — 2026-11-08

| Item | SOLL | IST (this commit) |
|---|---|---|
| Content | 0.2.37 plus unified action verbs (`Starten`, `Fortsetzen`, `Pausieren`, `Stoppen`) across all agent tiles on `/agenten/running` (no `An`/`Aus` state-vs-action conflation) | `src/pages/agenten/running.astro`, unit & browser tests (`tests/agent-tile.test.mjs`, `tests/agent-tile.browser.test.mjs`, `tests/system-slots.test.mjs`), version metadata (`package.json`, `package-lock.json`, `ellmos-module.v2.json`, `src-tauri/tauri.conf.json`), README, this section, matching `SOURCE_PROVENANCE.json` hashes |
| Source tests | `npm ci` and `npm test` green | 823 passed, 0 failed |
| Release build | Clean checkout of the release commit, `npm ci`, `npm run build:release`, `scripts/package_release.py` | Recorded with the archive hand-over |
| Independent archive check | Commit in `dist-manifest.json` equals the tag commit; every file hash matches; archive SHA-256 re-computed; root `LICENSE` bytes equal the repository MIT license; `THIRD_PARTY_LICENSES.md` bundled | Same place as the build row |
| **Consumer smoke (mandatory)** | `python scripts/consumer_smoke.py --bach <BACH checkout> --dist <extracted release dist>` exits 0 and reports all pages passing BACH's own page gate | Recorded with the archive hand-over |
| **Dist serving test (mandatory)** | In the BACH pin branch with `GUI_RELEASE_TEST_DIST` and `ELLMOS_SYSTEM_GUI_DIST` set to the extracted release dist: `python -m pytest system/tests/test_gui_gux_shared_contract.py system/tests/test_gui_release_integrity.py` passes, in particular `test_all_pinned_release_pages_use_exact_shared_bytes` | Recorded with the archive hand-over |
| Consumers | Pins and installation are separate gates | Not claimed here |

## Release evidence 0.2.37 — 2026-11-08

| Item | SOLL | IST (this commit) |
|---|---|---|
| Content | 0.2.36 plus PB-6 `/routinen` (#131), PB-5b agent tile & talk view (#129), PB-11 `/notizen` on `llm-note` (#127) and scoped-CSS fixes in `/tasks` & worker policy settings (#133); no further source change | Version metadata (`package.json`, `package-lock.json`, `ellmos-module.v2.json`, `src-tauri/tauri.conf.json`), README, this section, matching `SOURCE_PROVENANCE.json` hashes |
| Source tests | `npm ci` and `npm test` green | See the release / pull request description |
| Release build | Clean checkout of the merge commit, `npm ci`, `npm run build:release`, `scripts/package_release.py` | Recorded with the archive hand-over, because archive name and SHA-256 depend on the merge commit |
| Independent archive check | Commit in `dist-manifest.json` equals the tag commit; every file hash matches; archive SHA-256 re-computed; root `LICENSE` bytes equal the repository MIT license; `THIRD_PARTY_LICENSES.md` bundled | Same place as the build row |
| **Consumer smoke (mandatory)** | `python scripts/consumer_smoke.py --bach <BACH checkout> --dist <extracted release dist>` exits 0 and reports all pages passing BACH's own page gate | Recorded with the archive hand-over; run against the BACH revision that carries the pin |
| **Dist serving test (mandatory)** | In the BACH pin branch with `GUI_RELEASE_TEST_DIST` and `ELLMOS_SYSTEM_GUI_DIST` set to the extracted release dist: `python -m pytest system/tests/test_gui_gux_shared_contract.py system/tests/test_gui_release_integrity.py` passes, in particular `test_all_pinned_release_pages_use_exact_shared_bytes` (every page served with HTTP 200 and the exact release bytes) | Recorded with the archive hand-over |
| Consumers | Pins and installation are separate gates | Not claimed here |

## Release evidence 0.2.36 — 2026-11-07

| Item | SOLL | IST (this commit) |
|---|---|---|
| Content | 0.2.35 plus PB-5a navigation (#125), PB-4 abort visibility (#126) and committed dist tests (#128); no further source change | Version metadata (`package.json`, `package-lock.json`, `ellmos-module.v2.json`, `src-tauri/tauri.conf.json`), README, this section, matching `SOURCE_PROVENANCE.json` hashes |
| Source tests | `npm ci` and `npm test` green | See the pull request description |
| Release build | Clean checkout of the merge commit, `npm ci`, `npm run build:release`, `scripts/package_release.py` | Recorded with the archive hand-over, because archive name and SHA-256 depend on the merge commit |
| Independent archive check | Commit in `dist-manifest.json` equals the tag commit; every file hash matches; archive SHA-256 re-computed; root `LICENSE` bytes equal the repository MIT license | Same place as the build row |
| **Consumer smoke (mandatory)** | `python scripts/consumer_smoke.py --bach <BACH checkout> --dist <extracted release dist>` exits 0 and reports all pages passing BACH's own page gate | Recorded with the archive hand-over; run against the BACH revision that will carry the pin |
| **Dist serving test (mandatory)** | In the BACH pin branch with `GUI_RELEASE_TEST_DIST` and `ELLMOS_SYSTEM_GUI_DIST` set to the extracted release dist: `python -m pytest system/tests/test_gui_gux_shared_contract.py system/tests/test_gui_release_integrity.py` passes, in particular `test_all_pinned_release_pages_use_exact_shared_bytes` (every page served with HTTP 200 and the exact release bytes) | Recorded with the archive hand-over. Found for 0.2.36: the four PB-5a governance sub-pages answered 401 until BACH listed them as public `shared-gui` routes (bach#678); the consumer smoke checks the page gate only and cannot see this |
| Consumers | Pins and installation are separate gates | Not claimed here |

## Release evidence 0.2.35 — 2026-11-06

| Item | SOLL | IST (this commit) |
|---|---|---|
| Why 0.2.35 | 0.2.34 was published (tag `v0.2.34`, commit `86693d9a0dff`) before it was served through the BACH consumer gate | **v0.2.34 is defective: do not use it.** Its `page-reads.v1.json` declares `POST /api/chat-control/chat` as `required: true`; BACH rejects the whole manifest for a required non-GET entry and answers every shared page with 503. Fixed in #123 (manifest and `page-reads-check`); this commit only moves the version to 0.2.35 and adds the consumer smoke below |
| Content | 0.2.33 plus PB-3 (#120), PB-2 (#121) and the #123 manifest fix | Version metadata (`package.json`, `package-lock.json`, `ellmos-module.v2.json`, `src-tauri/tauri.conf.json`), `scripts/consumer_smoke.py`, this section, matching `SOURCE_PROVENANCE.json` hashes |
| Source tests | `npm ci` and `npm test` green | See the pull request description |
| Release build | Clean checkout of the merge commit, `npm ci`, `npm run build:release`, `scripts/package_release.py` | Recorded with the archive hand-over, because archive name and SHA-256 depend on the merge commit |
| Independent archive check | Commit in `dist-manifest.json` equals the tag commit; every file hash matches; archive SHA-256 re-computed; root `LICENSE` bytes equal the repository MIT license | Same place as the build row |
| **Consumer smoke (mandatory)** | `python scripts/consumer_smoke.py --bach <BACH checkout> --dist <extracted release dist>` exits 0 and reports all pages passing BACH's own page gate (`verify_installed_dist` with `requested_page`) | Recorded with the archive hand-over. Negative control: the defective 0.2.34 dist gives 0/47 and exit 1 |
| Consumers | Pins and installation are separate gates | Not claimed here |

**Mandatory step for every release:** run the consumer smoke against the extracted archive, not only the repository tests. Neither this repository's checks nor BACH's default CI would have caught the 0.2.34 defect. **Since 0.2.36 also mandatory:** the dist serving test above; it catches pages the consumer does not serve (401/404), which the page gate cannot.

## Release evidence 0.2.34 — 2026-11-06 (published, defective, superseded by 0.2.35)

| Item | SOLL | IST (this commit) |
|---|---|---|
| Content | 0.2.33 plus the reviewed PB-3 (#120) and PB-2 (#121) fixes; no further source change | Pre-release check against the BACH consumer parser found `POST /api/chat-control/chat` declared `required: true` in `page-reads.v1.json` (#121); the consumer rejects the whole manifest for a required non-GET entry and answers every shared page with 503. Corrected to optional and `page-reads-check` now rejects that shape. Otherwise version metadata only (`package.json`, `package-lock.json`, `ellmos-module.v2.json`, `src-tauri/tauri.conf.json` aligned to 0.2.34; the Tauri file had stayed at 0.2.30) and the matching `SOURCE_PROVENANCE.json` hashes |
| Source tests | `npm ci` and `npm test` green | `npm ci` exit 0; `npm test` 702 cases, 702 passed after the provenance hashes were updated (before the update 701/702: the imported-file hash check named the three changed metadata files) |
| Release build | Clean checkout of the merge commit, `npm ci`, `npm run build:release`, `scripts/package_release.py` | Recorded in the GitHub release `v0.2.34` and in the consumer pin, because archive name and SHA-256 depend on the merge commit |
| Independent archive check | Commit in `dist-manifest.json` equals the tag commit; every file hash matches; archive SHA-256 re-computed; root `LICENSE` bytes equal the repository MIT license | Same place as the build row |
| Consumers | Pins and installation are separate gates | Not claimed here |

The 2026-11-01 snapshot below describes the then-current 0.2.30 state and is kept as history.

## Current evidence snapshot — 2026-11-01

| State | Evidence and limit |
|---|---|
| Local source version | `package.json`: **0.2.30**; HEAD `d248e503ba5451c5b1605d193a4f7d1ba0b9c472`. Version metadata is not a release receipt. |
| Local archive | `release/ellmos-system-gui-0.2.30-1306be35dbe7.zip`, SHA-256 `fa06c7aafcc1bc5c3c670d1c998fa7a0585d2562f2bcc4acda03a4d7ed6ea067`. Its manifest and retained build-source receipt bind commit `1306be35dbe725eba99c71dd1d8dd2e05735bb82`, not local HEAD. All 376 declared dist file hashes and the included root LICENSE bytes were checked. This is archive integrity, not current-source or functional acceptance. |
| Latest published GitHub release | Read-only API `repos/ellmos-ai/ellmos-system-gui/releases/latest`: **v0.2.28**, published 2026-10-22T07:07:14Z; listed ZIP `ellmos-system-gui-0.2.28-1d6c0f985834.zip`, API digest `sha256:5b79f083ed58cdbc59b09a250efa715780e7c8074f45bca93b16682af18072f4`. Remote archive bytes were not downloaded or independently verified in this review. |
| Current-source review and clean release build | Not established here; no new source review, dependency install or build was run. |
| BACH/Ocean consumer pins and installation | Not verified here. A local ZIP or source version does not establish either consumer's active pin, installed adapters or runtime state. |
| Visible browser/device/functional acceptance | Open/not verified for this source/archive combination. TASKPLAN #509 retains the separate authorization and acceptance gates. |

No version change, publication, consumer modification, test or build occurred. The user's CCC pause remains in effect. Dated candidate sections below retain their historical scope.


**Historical candidate: 0.2.25 (2026-10-21).** Integration of deployed source `ff13cccde77a997ab4d0a0173db43ff88ee3c2be` with current main `a5de187db1005b083e2ed4330f61aafc0553ba04` and result-origin presentation `57c43df5f6b83d07caff4f5285c20873146e3bf2`. This candidate preserves the deployed policy controls, task leases, completion confirmation and agent overview, and the current main branch explicit operator-reopen controls.

## Historical candidate scope and checks (2026-10-21)

- Result-origin labels use trusted result DTOs and fixed text. Unavailable external provenance stays visibly external. Displaying provenance grants no acceptance or correction authority.
- Original BACH source hashes and both source-branch histories are retained. The integration records both parent file hashes; divergent histories are not rewritten as a fictitious linear chain.
- The pre-integration result-origin change passed426 source cases and a26-page build, with an independent source review. The combined candidate still requires its own full suite, clean-source release build, archive verification and independent review.
- Browser acceptance of the combined candidate, publication, consumer pins and actual runtime installation remain separate checks. Earlier candidate checks below retain their dated scope.
- Release procedure: commit the reviewed source, require a clean checkout, run `npm ci` and `npm run build:release`, package with `scripts/package_release.py`, then independently verify source commit, archive SHA-256, all dist hashes and MIT license.

## Previous candidate 0.2.24 (2026-10-16)

**Historical candidate: 0.2.24 (2026-10-16).** This candidate records the reviewed shared agent overview and release metadata update. The browser acceptance and source checks below apply to the unchanged seven-file UI snapshot; version metadata and release documentation are the only additions in this candidate. This is not a claim of complete P10, publication, consumer pinning, native installation, or personal acceptance.

## Historical candidate scope and checks (2026-10-16)

- Source base: `a3daee37d6621e37cb6135425006e59ad89b209f`. The candidate adds a shared read-only agent projection and consistent search, filters, grouping, sorting, cards and compact-list controls to the dashboard and Living & Running page. Unknown runtime state remains unconfirmed.
- Source verification: 479 tests passed with no failures or skips. The pre-release build contained 26 HTML pages. The tests and build preceded the package-version and release-documentation updates; the application and UI source files are unchanged.
- Browser acceptance: the independent Root GO readback on 2026-10-16 verified the filters, hidden-card behavior, summary consistency, and mobile layouts at 375 px and desktop at 1440 px. This verifies the reviewed page behavior only.
- Scope limit: full P10 and automation CRUD/calendar remain open. Consumer pins, native deployment, and personal acceptance are separate gates and are not claimed here.
- Release procedure: commit the reviewed source and metadata, require a clean checkout including untracked files, run `npm run build:release`, package with `scripts/package_release.py`, and independently verify the source commit, file hashes, archive SHA-256, and MIT license.
- `dist/dist-manifest.json` must record the exact source commit and file hashes. Consumers must pin and verify both the source commit and ZIP hash. A development build from uncommitted changes is not a publishable release receipt.

## Previous candidate record (2026-10-12)

**Previous candidate: 0.2.21. This source preparation updates the version metadata for the already reviewed shared GUI changes; it does not claim publication, consumer pinning, browser acceptance, or native installation.**

## Previous candidate scope and checks (2026-10-12)

- Source base: `0843531b32fe37bb4f7335a78bf2f3c73998833e`, after the reviewed Task-Result UI merge. The candidate includes the previously merged data-age display, read-only/refresh safeguards, and task-result history and correction UI.
- Task-result corrections require the dedicated operator capability and current result/task bindings. Ambiguous acknowledgements require an explicit reopen before another correction can be sent. `result_max_chars` is sent only when the backend advertises the strict capability; unsupported legacy backends keep their existing behavior.
- The optional Ocean source timestamp is presented as source metadata, not as proof of live truth. Missing Ocean source data preserves the established BACH display. Read-only or invalid source states do not enable mutation controls; absent source support preserves legacy behavior.
- Source checks: `npm ci` exited 0; `npm test` passed 412/412 with no skips; `npm run build` exited 0 and built 26 pages. These are source checks, not a released artifact.
- `npm audit --json` reported two low-severity advisories (Mermaid and transitive KaTeX). Its suggested fix is Mermaid 10.8.0, a downgrade from the pinned 11.17.2; no dependency change is included in this version-metadata preparation. Resolve that dependency decision before publication.
- Release procedure: commit the reviewed source, require a clean checkout including untracked files, run `npm run build:release`, package with `scripts/package_release.py`, and independently verify source commit, file hashes, archive hash, and the MIT license.
- Consumer pins, protected API behavior, browser/CSP acceptance, and installed/native readback remain separate. This candidate does not claim those gates.

## Historical remediation record (2026-10-03)

The following checklist and execution notes describe their dated earlier releases, not the current candidate.

The initial GitHub repository was created publicly on 2026-10-03 before this ecosystem final gate was applied. The first gated versioned release, v0.1.1, was subsequently published. This file records the remedial gate review; it does not claim retroactive pre-publication approval.

## Checklist

| Check | Status |
|---|---|
| `.gitignore` minimum entries | PASS |
| English README | PASS |
| MIT license in repository and ZIP | PASS; archive bytes reviewed independently |
| No tracked database or environment files | PASS |
| No embedded secrets, personal paths, or internal documents | PASS |
| TODO status table | Present |

## Gate execution

On 2026-10-03, the copied `.AI/.MODULES/_scripts/final_gate_check.py` returned exit code 0 with 10 PASS, 0 FAIL, and 0 WARN. The packager's stale-build rejection returned exit code 1 as expected; the corrected ZIP contained the MIT license and passed an independent read-only source/archive review. v0.1.2 and v0.1.3 were published after fresh gates, builds, and independent archive reviews. At that time, the planned v0.1.4 governance and settings release still required a fresh final gate, build, archive hash review, and consumer pin update before tagging. A source commit by itself establishes neither a released artifact nor a working Ocean backend adapter. This dated record does not erase the earlier pre-gate public repository creation.
