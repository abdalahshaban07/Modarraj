# Modarraj (مدرّج)

موقع رياضي عربي/إنجليزي: أخبار بتتحدّث تلقائيًا، ومتابعة ماتشات شبه لحظية، مع تعليقات وتفاعلات للزوار.

An Arabic/English sports site: automatically updated news, near-live match following, and visitor comments and reactions.

- **Live:** https://modarraj.web.app
- **Stack:** React + TypeScript + Vite, Firebase (Hosting, Firestore, Auth), Cloudflare Workers (news fetching, AI summaries, live-score proxy)

## Run locally

```bash
npm install
npm run dev
npm test
```

Shared mode (comments/reactions) needs Firebase env vars (`VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`, `VITE_OWNER_EMAIL`); without them the app runs read-only. The Cloudflare worker configs in `proxy/wrangler.*.toml` have their runtime values redacted in this repository; see `DEPLOY-NOTES.md`.

> This repository previously held the 2019 Express "Sports Blog" project; that code remains in the git history.
