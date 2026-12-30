![201miles universal gui banner: a ship's bridge with a digital chart table](assets/banner-201miles.png)

# 201miles universal gui

[English](README.md) · [Deutsch](README_de.md)

The shared user interface of **mile201** for web, desktop and app. mile200 (formerly BACH) and mile201 use the same versioned Astro 7 static build and supply their own API adapters and validated runtime branding through `GET /api/gui/brand`.

The productive frontend at public mile200 commit `8884fcd2277f5db89e1a267a81042b33358278b8` has been imported into the shared source, including its Blueprint editor, Living & Running controls, actual skill-source editor, five capability boards, portraits and Ticket-Master symbols. No mile200 Git history, backend templates, database or device credentials were imported. [SOURCE_PROVENANCE.json](SOURCE_PROVENANCE.json) records both the pinned source hashes and final imported hashes. Shared branding and release scripts are retained. Intentional adaptations and the comparison with separate, uncommitted frontend work are described in [the import review](docs/BACH_FRONTEND_IMPORT_2026-10-08.md).

This repository owns the shared frontend after the import. Consumer transition copies must be replaced by a verified pinned release; they do not become separate frontend authorities. An HTML installation alone does not provide mile201's missing backend adapters.

## Reserve a task

When a paired local mile201 service advertises all three actions of `mile201.task-lease.v1`, open an eligible task under **Tasks** and select **Reserve for 30 minutes**. You can renew from that tab without losing your draft. Save changes before selecting **Release**. Completing a task or assigning it to an agent ends its reservation.

Keep the tab open. The receipt belongs to this tab, even if another tab uses the same device. After expiry, a conflict or an unconfirmed response, copy any unsaved text before reloading the current task. Reloading discards the draft.

**Tasks → Reserved tickets** lists active reservations managed by Ticket Master on the same local service. Select **Refresh** to read the latest deadlines. The list omits ticket contents and stays out of the personal view. Separate local installations cannot reserve work for one another.

## Edit a schedule from the agents page

Open **Schedules** on the agents page to add, change, pause or resume a schedule. Use the agent
number to tell agents with identical names apart. Choose **Agents** to return to the list.
**Routines** opens the same schedules.

All paired devices can read schedules. Only include titles and instructions you intend to share.
You can pause an active schedule on a second device. To edit or resume it, use the device on
which you set up the agent.

A saved change refreshes the other open tab. An open draft stays in place for comparison. If another
tab has saved a change, close the draft and check the latest version before entering your changes again.
If the connection drops during a save, keep the draft open. Trying again checks for the same ID
before sending another request. If the ID already exists, close the draft and check the schedule
in the list. If the list did not load, select **Refresh** in the form. You can save once the original
source and revision are verified. Reopen the form if they have changed.

Changing the paired device discards the draft. The agents page offers this control only when the host
provides the full schedule editor for the paired device. A schedule grants no additional access.

## Schedule a backup check

On a host that offers **Check backup receipts**, open **Schedules**, choose **Schedule check** and set a time.
Review the source, version and revision. Tick the confirmation box and enable the schedule.
A daily check is suggested. The check runs locally without an agent or a model. It reads the receipts and checks
the file sizes. It never creates a backup. The schedule shows the last result and warns if a receipt is missing,
invalid or more than 48 hours old.

If the host module changes or disappears, your saved settings stay on the device. Review the new source before
resuming. A missing backup configuration or unverified module cannot start a check. Earlier hosts keep their
existing scheduling options.

## Print a calendar with all its characters

Open the calendar on `/life` and select **PDF sheet**. If the PDF font
cannot display characters in your appointments, look below the export buttons
for the affected characters. Select **Sheet** to open the HTML version and
print it to PDF from your browser. Check the print preview. Older servers
do not provide missing-character warnings.

## Check the files before copying a report prompt

In the report profile, enter all known names and spellings, including siblings, teachers and therapists. Review the prompt before copying it.

When the connected service supports this workflow, the page lists omitted files and their reasons separately from processed files that still need review. Only an explicitly empty list confirms that all files were read. Copying places just the prompt on the clipboard. The final step shows the warnings returned with the completed report. The controls stay disabled until the service confirms readiness.

## Development and verification

Build prerequisites: Node `>=22.23.4` and npm `>=9.6.5`; the release packager and release tests also require Python 3.9 or newer. Astro is pinned to `7.5.0`; the lock includes `http-cache-semantics 4.3.0` and `sharp 0.35.5`. The previous Astro 5 lock reported security advisories. Text files use LF consistently so provenance hashes remain stable across Windows and Unix checkouts.

```sh
npm ci
npm test
npm run build
```

The test runner uses up to four workers so that concurrent browser launches leave time for host detection. All test files and browser timeouts stay in effect.

The frontend contains 52 HTML pages. Its tests exercise frontend rendering, source-version conflicts, receipt correlation, safe device authentication and source provenance using synthetic local fixtures. They do not claim browser, device or provider acceptance. Every configured navigation path is checked at build time for a shared Astro page or a visible Task-2468 fallback.

The [workspace guide](docs/WORKSPACE.md) covers the sidebar, browser history and header status controls. On shared hosts, open the skill library at `/skills` and the skill gardener at `/skills#skill-gardener`.

## GUI walkthrough

`scripts/gui-walkthrough.mjs` opens every page of `public/page-reads.v1.json` in Chromium (Playwright) against a running build and writes `reports/gui-walkthrough/<timestamp>/report.json` plus screenshots (git-ignored):

```sh
npm run build
npx astro preview --port 4321 &
node scripts/gui-walkthrough.mjs [--base http://127.0.0.1:4321] [--only /tasks,/memory] [--no-fail]
```

Per page it records the HTTP status, console errors, uncaught page errors, dead internal links (every distinct internal target is requested once), pages no other page links to, horizontal overflow and a full-page screenshot at 1440 and 390 px width, light and dark. The GUI ignores `prefers-color-scheme` and reads `localStorage["bach-theme"]`, so each variant sets that key. Failed `/api/` calls are listed separately as `backendErrors`: without a connected backend they are expected and do not fail the run; the exit code is 1 for HTTP errors, console or page errors and dead links. Playwright comes from the dev dependency `playwright-core` (no browser download; `chromium` must be installed, for example by `npx playwright-core install chromium`). `tests/gui-walkthrough.test.mjs` covers the page list, link classification and summary without a browser.

Stage 2, not built yet: an LLM review of the report and screenshots against a fixed checklist (design goal and GUI design conversion from the mile201 plan, accessibility, navigation reachability, consistency across light/dark and phone/desktop). Planned input is `report.json` plus the PNGs, planned output a findings JSON with page, severity, rule and evidence, turned into tasks. The checklist and the model endpoint are decisions for the task owner; the walkthrough output format (`ellmos.gui.walkthrough.v1`) is the contract between the stages.

## Release

In **0.2.52**, open **Tasks** on a paired mile201 device to see whether a task is reserved. Reserve it before editing, extend the reservation if you need more time, or release it when you leave. Another session using the same local service can see the reservation and must wait for release or expiry. Separate installations do not share these reservations. The optional Ticket Master adapter needs its own configuration.

On hosts that provide an MCP inventory, a direct link to a historical server name shows the corresponding package. If the name and identifier disagree, check the client settings. The board does not start the server or claim a live connection.

Version **0.2.51** helps you choose a role for an agent. In the library, filter by module or installed skill and check which source matched your request. A connected catalog also shows skills you can discover. To use a catalog role as a draft, install it first. A PingPong status check is off by default and requires separate confirmation each time.

On mile201, the Life page now distinguishes your tasks from work assigned to agents. An authorized device can display configured local summaries and export the agenda. A configured host can offer a one-time mailbox or calendar check and a private notice for the next scheduled run. Check the recipient, message and expiry before you confirm. The shared plugin page shows the last observed settings. The memory diagram opens in all ten languages. Notes also fit narrow screens. Close a task and it stays closed when you reload the page.

Version **0.2.50** shows the status of agents on your paired device on the start page. A busy shared slot can belong to another device. Open **Agents** for details or to control a run. Agent cards, schedules and run history show a stable agent number alongside the display name. The model details distinguish Ollama from LM Studio when both serve a model with the same name. The role library identifies the source behind a suggestion, asks the user to resolve ambiguous requests, and keeps permissions separate from role selection. The paired host controls access to names, local read offers and assignment receipts. Maintenance reports backup sources independently of restore testing. Check [the release gate](RELEASE_GATE.md) for the required evidence.

Version **0.2.47** was the previous source. On top of 0.2.46 it carries the merges #284–#286: the history of chats, agent runs and task changes on mile201 (#284), the calendar and history pages in ten languages (#285), and menu names that match the page in every language (#286).

Version **0.2.46** is the preceding release. On top of 0.2.45 it carries the merges #254–#278: page texts in ten languages (#267, #269, #274), of which the browser language is used first, a clear notice on pages whose data source is not connected (#272), agents shown and picked by name in tasks (#277, #278), agents that take their assigned tasks by themselves (#259), agent memory and schedule access at setup and later (#265), module install and removal with a click (#258), reporting of AI answers (#256), a data backup in the Windows package (#255) and a demo without a host (#276).

Version **0.2.45** came before it. It contains the shared mile201 branding and 201 buoy (#216, #217, #221), improved chat reconciliation and worker activity (#218), the native capability read contract (#219), and the production dependency updates from #194. The version prepares the shared static package and desktop metadata. See the [0.2.45 release gate](RELEASE_GATE.md#release-preparation-0245--2026-12-11).

Version **0.2.44** is the preceding release. On top of 0.2.43 (#175–#205) it carries the five merges #207–#214: clearly fictitious address test fixtures (#207), dual-address desktop updater lookup prioritizing `open201miles/201miles-universal-gui` with `ellmos-ai/ellmos-system-gui` fallback (#208), loopback-origin gating and fragment cleanup for Lock-Master governance views (#211), the new 201miles bridge banner (#212), and the visible product branding rename to **mile201** while keeping `ai.ellmos.system-gui.desktop` (#214). **v0.2.34 is published but defective; do not use it.** The release archive is built from the clean merge commit of the version change and its SHA-256 is recorded in the GitHub release and in the consumer pin, not in this file (a hash inside the source cannot name the commit that contains it). See the [release evidence for 0.2.44](RELEASE_GATE.md#release-evidence-0244--2026-12-06). Version descriptions below are dated delivery scopes, not proof of current installation or release.

Version 0.2.43 delivered the 32 merges #175–#205 on top of 0.2.42 (#173): the A12 navigation and layout rework (#196, #202–#205), the joint Ocean A9–A12 GUI candidate (`/agenten/running`, roles tab, Ocean module list with `description_i18n`; #186, #195, #197, #198, #201), live views replacing the seven legacy fallback pages (#176, #177, #189, #190), governance with the Polaris status panel (#191, #193), life health tab, wishlist and calendar silos (#181–#184, #192), the shared trigger CSRF protection (#187), Markdown download of verified task results (#185), the local-model `num_ctx` tuning UI (#179) and pinned Chromium browser tests (#199); see [release evidence for 0.2.43](RELEASE_GATE.md#release-evidence-0243--2026-12-05).

Version 0.2.29 delivers the shared GUI shell from the 25 October walkthrough: two switchable navigation styles (Standard bewährt and Ocean-BACH-Klassik, stored only in the browser), the agent library with Living & Running as the runtime view and preserved links from the former factory, a combined tasks and routines view, visible fallback pages for 13 legacy routes guarded at build time, the Förderplaner link to the existing anonymisation tab, mobile reflow fixes found by the walkthrough, only the selected navigation style visible and a single main landmark per page. Missing backend adapters stay unavailable, and consumers that still serve their own pages for these routes keep doing so. Source review, release packaging, consumer pins, installation and visible functional acceptance are recorded separately.

Version 0.2.28 integrates the published reviewer-availability, result-gate, external GitHub evidence, worker-selection explanation and optional lease-countdown source changes. The selection view respects the reported model-enforcement setting and labels an absent setting or candidate sort order as unconfirmed. Existing 0.2.27 agent configuration, observed runtime resources, responsive navigation, thumbnails and routes remain included. This is an incremental delivery: task-hindrance integration, missing backend adapters, full BACH/Ocean parity and user acceptance remain separate open work. Source review, build, publication, release, consumer activation and visible functional acceptance are recorded separately.

Version 0.2.27 integrates the reviewed separation of agent configuration from observed runtime models and resources, removes the old model-slot illustration, and brings connection/device settings to the front. Existing backend and device-auth contracts remain in place; missing observations stay unknown. The responsive navigation, task thread and thumbnail correction from 0.2.26 remain included. Source publication, release packaging, consumer pins, actual installation and visible functional acceptance are recorded separately.

Version 0.2.26 integrates the responsive Claude-inspired navigation, compact task view and reviewed agent-thumbnail correction on the deployed 0.2.25 baseline. The mobile drawer contains keyboard focus and restores background interaction on close; branding remains consumer supplied. Source reviews, inherited-code tests, release packaging, consumer pins, Mac installation and visible product acceptance are recorded separately.

Version 0.2.25 integrates the deployed 0.2.24 agent overview, policy settings and revision-bound result confirmation with the current main branch operator-reopen controls. Result views now distinguish current native, externally attested and unavailable provenance without granting acceptance rights. Source checks, a published release, consumer pins and live acceptance remain separate.

Version 0.2.24 shares the agent overview controls across the dashboard and Living & Running pages, with consistent search, filters, grouping, sorting, cards and compact-list views. Runtime states without confirmation remain explicitly unconfirmed. This is a read-only presentation change; it does not provide automation CRUD, calendar scheduling or native worker deployment.

Version 0.2.23 adds the reviewed memory-confidence projection: unmeasured values remain unmeasured, stored facts remain explicitly unvalidated, and legacy Hermes heuristics are labelled as unvalidated. No fixed confidence value is substituted. Compatible consumer confidence fields and lesson-promotion behavior must be activated with this release; source and build checks do not prove a measured confidence or successful native learning.

Version 0.2.22 preserves the 0.2.20 onboarding and memory capabilities, includes the 0.2.21 Mermaid graph renderer, and pins its KaTeX dependency to the patched 0.18.7 release. Its graph and dependency checks are source/build checks; live browser and consumer acceptance remain separate. Version 0.2.20 added the Subscription-Agents onboarding board and a memory map that starts collapsed, with all eight memory components retained. It includes the System/Ocean and capability catalogue views, the prompt library, daemon chains, document register and the shipped page-read manifest. The Agenten-Werkstatt uses a robot icon and has no image background. These frontend capabilities still require compatible consumer adapters. The new onboarding board generates a preview and copies it in the user's browser; it does not launch an agent or claim a task. Boot sources, governance availability and native BACH/Ocean readiness require separate consumer verification.

After the reviewed source has been committed, with a clean checkout including untracked files:

```sh
npm ci
npm run build:release
python scripts/package_release.py
```

`build:release` verifies the clean source before building and stores its exact commit in a preparation receipt. The manifest generator and packager require that same clean commit.

`dist/dist-manifest.json` records file SHA-256 hashes and the exact source commit. The packager refuses a stale build and produces a deterministic ZIP including the MIT license. Consumers must pin and verify both the source commit and ZIP hash. A development build from uncommitted changes is not a publishable release receipt.

`ellmos-module.v2.json` registers only `gui.static.distribution` and `gui.same-origin.client`. It owns no runtime state. Authentication, backend adapters, task authority and worker execution belong to the consumer; installing this static distribution does not make those capabilities available.

## Worker selection

The Living & Running page displays optional dated task-selection receipts from the
consumer's actual worker selector. Collapsed details explain routing exclusions,
canonical acquisition denials, counters and source time. Missing observations are
unconfirmed. A queue receipt never implies current inference, result acceptance
or permission to claim a task. The consumer contract covers the optional adapter.

## Agent portraits

The shared portrait picker contains 70 choices: the six original atlas portraits,
19 existing Gemini portraits, ten image_gen comic portraits and ten additional
Gemini role portraits, plus ten colorful workshop robots, ten monsters and five slime balls. The new series use
256-pixel PNGs and the existing consumer
image-upload contract. A selected new picture is stored as bounded image data,
so consumers do not need new preset allowlists or a controller restart. The picker
recognizes the picture again after loading. Source and derivative hashes are in
[src/assets/agent-portraits-20261010/provenance.json](src/assets/agent-portraits-20261010/provenance.json).

## Local model sockets

The Living & Running page groups local models into sockets and their existing
agent profiles into bindings. Model settings and bindings use the consumer's
single versioned configuration, explicit saves and independent readback. Large
forms open in a dialog; agent slots and the existing profile editor start collapsed.
The optional native model catalogue lists verified local chat capabilities;
embedding-only models are excluded from new chat choices, while unavailable
provider metadata remains unknown. Configuration never starts a worker or loads
a model. Legacy projections remain read-only until the consumer explicitly
migrates its existing configuration. The reference backend source is mile200 PR #297;
installing this GUI alone does not install that adapter or migrate its data.

Measured resource shares, runtime budget enforcement and the separate local
Running section remain consumer integration work. Saved planned limits do not
prove available RAM or active inference. See the model socket section of the
[consumer contract](docs/CONSUMER_CONTRACT.md).

Page reads: `public/page-reads.v1.json` (shipped as `dist/page-reads.v1.json`, schema `ellmos.gui.page-reads.v1`) lists per page the backend calls it makes, with method, path pattern and required/optional. Consumers derive their page status from it instead of keeping a hand-written table; `tests/page-reads.test.mjs` fails when code and manifest drift apart (see the consumer contract, section Seiten-Lesepfade).

## API and availability

Task detail can display canonical worker output and a separate operator acceptance
through `GET /api/tasks/{id}/result` and `POST /api/tasks/{id}/result/accept`.
Acceptance binds the result ID, digest, task version and status revision. A dedicated
operator credential is held only in sessionStorage and sent as
`X-BACH-Result-Operator` to the same origin, with redirects rejected. General device
credentials do not grant this permission. Missing consumer adapters are shown as
unavailable. Consumers provision the separate operator credential locally and
verify their own installed backend and GUI distribution before activation.

The creation controls, ready agents and ready teams share one visual group. Its
cards use white backgrounds with blue accents in light mode and normal text
colors for the creation subtitle. Ready sections remain collapsed initially.

Memory Facts use the native categories `user`, `project`, `system` and `domain`;
Lessons have separate free categories. A rejected save keeps the draft visible
and shows the consumer's error as text. Failed reads are not shown as empty tables.

mile200 provides the reference REST adapters. mile201 must implement its own compatible handlers. The [consumer contract](docs/CONSUMER_CONTRACT.md) distinguishes configured adapter routes, runtime verification, installed modules and verified GUI artifacts. Missing adapters remain unavailable; a catalogue entry, saved profile or HTTP success alone cannot establish a running agent.

The bundled `device-fetch.js` forwards an existing device credential only to same-origin `/api/` requests. Provider-session cookies remain browser-managed. Task assignment uses `/api/task-assignees` (`bach.task-assignees.v1`) and explicit catalogue CAS. Existing unknown slots remain visible and unchanged until the user selects a new binding.

Chat, device registration and legacy boards remain consumer routes outside this static Astro source.

The separate **Universal GUI** is developed from `ellmos-unified-gui`; its Jinja/HTMX source is not included here.

German end-user labels intentionally use real umlauts. This technical README is in English.

License: MIT. Third-party notices (line icons: Tabler Icons, MIT; fonts: IBM Plex, OFL): [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
