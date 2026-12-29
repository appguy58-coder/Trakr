# Trakr

Make room for ambition. Protect attention.

Trakr is an offline-first personal project portfolio Progressive Web App (PWA) built with React 19, Vite, TypeScript, and Tailwind CSS. It enforces a deliberate focus limit of **1 Main project** and up to **2 Secondary projects** on Home, keeping everything else calmly accessible in your project library.

## Local-first storage & data policy

- **Storage:** All data is stored locally in your browser's **IndexedDB** (`trakr_local_db`) inside a versioned, revision-tracked envelope (currently Schema v2) with compare-and-swap cross-tab overwrite protection and full integrity validation on load. There is no silent `localStorage` fallback for new writes.
- **Legacy recovery:** On startup, Trakr checks read-only for older `localStorage` fallback records and offers a safe recovery modal without deleting the old entry until IndexedDB persistence is verified.
- **Optional cloud sync:** Sign in with Google from **Settings** to enable private cross-device sync via Firebase Firestore. Local-only offline usage requires no account.
- **Backups:** Export unencrypted JSON backups anytime from **Settings**. Restoring a backup performs full schema, checksum, date, enum, duplicate-ID, and reference validation, and automatically downloads a safety backup of your current local data first.
- **Deleted vs. archived records:** Projects are **archived** and can be fully restored from Projects. Tasks, milestones, and Inbox items are **soft-deleted** (`deleted_at`) so history and backups remain intact, and can be restored anytime from **Settings → Recently deleted**.
- **Reminders:** Reminder dates and times on Inbox items are saved locally for the future Android app. Overdue reminders stay highlighted inside Inbox; browser notifications are intentionally omitted on web.

## Commands (Bun)

This repository uses **Bun** as its canonical package manager (`bun.lock`):

```bash
bun install      # Install dependencies from bun.lock
bun run dev      # Start local dev server on port 3000
bun run test     # Run unit and regression tests (node:test via tsx)
bun run lint     # Type-check with tsc --noEmit
bun run build    # Build production bundle into dist/
bun run preview  # Preview the production build locally
```

*(The `npm run <script>` equivalents also work for running scripts once dependencies are installed.)*

## Documentation

Internal product specs, UX notes, review reports, and design mockups are kept in `/docs` (outside `/public` so they are never bundled into `dist/`).

## Static Hosting

`firebase.json` is configured for single-page app hosting from `dist/` with `no-cache` headers for `/index.html`, `/sw.js`, and `/registerSW.js`, and immutable caching for hashed `/assets/**`.
