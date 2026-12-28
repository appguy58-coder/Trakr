# Trakr

Make room for ambition. Protect attention.

Trakr is an offline-first personal project portfolio Progressive Web App (PWA) built with React 19, Vite, TypeScript, and Tailwind CSS. It enforces a deliberate focus limit of **1 Main project** and up to **2 Secondary projects** on Home, keeping everything else calmly accessible in your project library.

## Local-first storage & data policy

- **Storage:** All data is stored locally in your browser's **IndexedDB** (`trakr_local_db`) inside a versioned, revision-tracked envelope (currently Schema v2). There is no silent `localStorage` fallback.
- **No accounts or sync yet:** This release runs entirely offline with no backend, telemetry, or cloud sync.
- **Backups:** Export unencrypted JSON backups anytime from **Settings**. Restoring a backup performs full schema, checksum, date, enum, duplicate-ID, and reference validation, and automatically downloads a safety backup of your current local data first.
- **Deleted vs. archived records:** Projects are **archived** and can be fully restored. Tasks, milestones, and Inbox items are **soft-deleted** (`deleted_at`) so they leave active views while keeping your Project History and exported backups intact.
- **Reminders:** Reminder dates and times on Inbox items are saved locally for the future Android app. Overdue reminders stay highlighted inside Inbox; browser notifications are intentionally omitted on web.

## Commands

```bash
npm install      # Install dependencies
npm run dev      # Start local dev server on port 3000
npm test         # Run unit and regression tests (node:test via tsx)
npm run lint     # Type-check with tsc --noEmit
npm run build    # Build production bundle into dist/
npm run preview  # Preview the production build locally
```

## Documentation

Internal product specs, UX notes, review reports, and design mockups are kept in `/docs` (outside `/public` so they are never bundled into `dist/`).

## Static Hosting

`firebase.json` is configured for single-page app hosting from `dist/` with `no-cache` headers for `/index.html`, `/sw.js`, and `/registerSW.js`, and immutable caching for hashed `/assets/**`.
