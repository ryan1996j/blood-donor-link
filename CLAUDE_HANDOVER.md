# Claude Project Handover — BloodLink

Use this file as the starting brief when continuing the BloodLink repository with Claude or Claude Code. The repository is the source of code. First inspect the current branch and working tree; deployment and database status below are the last known project notes and must be verified before consequential changes.

## Start here

1. Open the repository: https://github.com/ryan1996j/blood-donor-link
2. Read `README.md`, this file, `BloodLink_PRD_v4.md`, `demo/MODERATION_INTEGRATION.md`, `demo/package.json`, and the files under `demo/supabase/`.
3. Check `git status`, the current branch/commit, Netlify build settings, and the current local environment flags. Do not assume old docs are accurate: PRD v4 contains superseded status text saying no Supabase connection; code and newer moderation handover notes reflect later work. Report any conflicts before editing.
4. For local run, install Node.js if needed, then in `demo/` run `npm ci` and `npm start`; open `http://127.0.0.1:4173/`. Stop the server with Ctrl+C. Use `npm test` and `npm run build` when validation is requested or appropriate.

## Product and current behavior

BloodLink is a bilingual (Burmese/English) mobile-friendly React, Tailwind CSS and Vite donor discovery app. Visitors search opted-in donors by Myanmar region/township and blood group. Donors manage a nickname-based profile, availability, donation date and contact. A donation pauses listing for 90 days. A report/admin moderation flow supports accepting or rejecting reports, sending a donor explanation, donor review requests, and admin restore/continued suspension.

Latest known live URL: https://blooddonor1.netlify.app/ . Latest known release commit: `2b28345` (verify with `git log` and Netlify before relying on it). Netlify deploys `main` automatically, so pushing to GitHub publishes a live update.

The hosted Supabase project is the real project, not a separate sandbox. The local app at `/` may connect to that same hosted database when `.env.local` has Supabase values and production feature flags enabled. Treat local authenticated profile/report actions as real hosted-data changes. `?demo=1` and `admin-flow-preview.html` use fictional browser-only data; they are separate UI demos. Check actual code/env before using either. Never create fake donors in the hosted database.

Hosted moderation migration `demo/supabase/006_moderation_draft.sql` was applied on 2026-11-07 to the approved Supabase project. One verified owner account was assigned admin in the hosted database. Do not rerun migration 006. Do not grant additional admin users without explicit approval. Read `demo/MODERATION_INTEGRATION.md` for its last recorded verification and limitations.

Current app limitations: phone contacts are DEMO-only (`DEMO-####`); calling is disabled. Signup confirmation and password-reset email delivery still needs a custom SMTP setup; built-in Supabase email has tight delivery/rate limits. The deployed app is a test-stage demo, not a production emergency service. Donor medical suitability and blood compatibility must be assessed by qualified services.

## Technology and important files

- `demo/src/`: React frontend, styles, Supabase client and feature integrations.
- `demo/supabase/001_*` through `006_moderation_draft.sql`: database migrations. Treat applied migrations as history; never rerun or rewrite them against production without checking and getting explicit approval.
- `demo/tests/`: Node tests including PGlite database security simulations.
- `demo/.env.example`: variable names only. `.env.local` is private and must never be committed or pasted into chat.
- `netlify.toml`: Netlify build/publish settings and moderation feature flag.
- `BloodLink_PRD_v4.md` and `BloodLink_Emergency_Blood_Finder_PRD_v4.docx`: product requirements; some implementation-status statements are outdated. Verify against current code and moderation handover.
- `demo/ADMIN_FLOW_PREVIEW.md`: isolated fake-data moderation UI guide, not the live data flow.
- `demo/MODERATION_INTEGRATION.md`: latest known hosted moderation notes.

## Safety and collaboration rules

- The owner is nontechnical and prefers concise, step-by-step explanations. Explain installation and consequences in plain language.
- Preserve existing UI and user flows unless the owner asks to change them. Make only changes needed for the requested task.
- Do not expose, request in chat, commit, log or upload `.env.local`, passwords, SMTP credentials, Supabase service-role/secret keys, email links, or auth tokens. The browser publishable key is public configuration, but never confuse it with a service-role key.
- Do not use real donor data for tests. Prefer fictional accounts and local database simulations. Remember that the local main app can still write to the hosted Supabase project.
- Do not apply database migrations, assign roles, change Supabase settings, create accounts, configure email, push GitHub, or deploy to Netlify unless the owner explicitly approves that specific action. Explain any remote impact before approval.
- Before touching a database, inspect existing schema and migration history. Never drop/reset/overwrite data. Create a new forward migration only after review and approval.
- Before release, review the exact changed files, run relevant checks, explain results, and obtain release approval. Since Netlify auto-publishes `main`, a GitHub push is a deployment.

## Suggested next work

The product owner asked about public signup email costs and has not yet completed email-provider setup. Discuss options and price first. If approved, guide the owner through a transactional-email provider and its sender verification, then configure Supabase SMTP without sharing credentials in chat. Test signup confirmation and password reset with an account the owner controls. No domain has been purchased yet; current hosting uses the Netlify subdomain.

After email works, plan a small pilot. Before real public donors, resolve phone verification, consent/privacy, abuse/rate-limit controls, backups/monitoring and operational support. Keep the site clearly labeled as a test/demo and calling disabled until the owner decides otherwise.

## Prompt to give Claude

```text
Continue the BloodLink project in this repository. First inspect git status/current commit and read README.md, CLAUDE_HANDOVER.md, BloodLink_PRD_v4.md, demo/MODERATION_INTEGRATION.md, demo/package.json and the Supabase migration files. The PRD has outdated implementation status; use the current code and moderation handover as the latest implementation reference, and tell me about conflicts before changing anything.

Explain findings in simple steps because I am not a technical user. Preserve existing UI and flows. Never use real donor data or commit/paste secrets. The local main app may connect to the real hosted Supabase database; the isolated admin preview uses fake in-memory data. Migration 006 has already been applied to the hosted project: do not rerun it. One verified owner account is already admin; do not add roles without my explicit approval.

Do not change Supabase, email-provider settings, GitHub, or Netlify unless I explicitly approve the specific change. Netlify auto-publishes pushes to main, so pushing is a live deployment. First summarize the current implementation, known limits (DEMO phone numbers only, calling disabled, SMTP/email delivery not finished), test results you actually run, and proposed next step. Do not claim an operation succeeded without verifying it.
```
