# Launch Stackd (Vercel + Neon)

1. **Server:** at vercel.com (sign in with GitHub) choose Add New > Project, import `stackd-extension`, set **Root Directory** to `server`.
2. Add these environment variables:
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: from Google Cloud
   - `JWT_SECRET`: optional, a long random string
   - `ANTHROPIC_API_KEY`: optional; AI buttons fail politely without it
3. **Database:** press Deploy (the first build fails without a database). Then open the project's Storage tab, add **Neon** on the free plan and connect it to the project. This sets `DATABASE_URL` for you.
4. Redeploy. Copy the address, add it as `API_URL`, then redeploy once more.
5. **Google Cloud > Credentials:** add `<address>` to JavaScript origins and `<address>/auth/google/callback` to redirect URIs.
6. Open `<address>/health`. It should say `"database":"ok"`.
7. **Extension:** run `node scripts/set-url.js <address>`, then load the folder in `chrome://extensions` and test sign-in.
8. **Web Store:** zip `manifest.json config.js background.js content.js popup icons`, upload as version 2.0.0, retake screenshots.

Vercel's free Hobby plan is for non-commercial projects. If Stackd earns money, move to a paid plan.
