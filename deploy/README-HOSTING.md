# Hosting the VI Launcher on your own URL — https://vilauncher.com

The launcher + game is a single static file (`dist/index.html`). Any static host can serve it.
Multiplayer, live updates and the admin tools need **HTTPS** (every option below gives you HTTPS for free).

> URL format: browsers only accept `https://vilauncher.com`. Something like `https:vilauncher` or
> `https/gameslauncher:vilauncher` cannot work. You need to **buy the domain name** `vilauncher.com`
> (≈ $10–15/year) from a registrar, then point it at the host. If `vilauncher.com` is taken, try
> `vilauncher.gg`, `vilauncher.app`, `playvilauncher.com`, `vi-launcher.com`.

---

## Step 1 — Buy the domain (5 minutes)

Any registrar works: **Namecheap**, **Cloudflare Registrar**, **Google Domains / Squarespace**, **GoDaddy**, **Porkbun**.
Search `vilauncher.com`, buy it. You only need the domain, nothing else (no hosting package, no email).

---

## Step 2 — Pick a host (all free)

### Option A — Firebase Hosting (Google) ⭐ recommended

Files already in the project: `firebase.json`, `.firebaserc`

1. Go to https://console.firebase.google.com → **Add project** → name `vilauncher` → create.
2. Left menu **Build → Hosting → Get started** (just click through).
3. On your computer, in the project folder:
   ```bash
   npm install -g firebase-tools
   firebase login
   firebase use --add            # choose the "vilauncher" project
   node deploy/deploy.mjs firebase
   ```
   → live at **https://vilauncher.web.app** immediately.
4. **Custom domain:** Firebase console → Hosting → **Add custom domain** → type `vilauncher.com`
   → Firebase shows you DNS records (a TXT record to verify, then two **A records**). Add them at your
   registrar (DNS settings) exactly as shown. Also add `www.vilauncher.com` and choose "redirect to vilauncher.com".
5. Wait 10 min – 24 h for DNS + the free SSL certificate. Then **https://vilauncher.com** opens the launcher.

**Updating later:** `node deploy/deploy.mjs firebase` — that's all. Every open launcher shows
"Restart & update", installed games get their patch prompt.

### Option B — Netlify (easiest, no commands at all)

File already in the project: `netlify.toml`

1. Run `npm run build` (or `node deploy/deploy.mjs zip` and unzip it).
2. Go to https://app.netlify.com/drop and drag the **`dist` folder** onto the page → instant URL.
3. Site settings → **Change site name** → `vilauncher` → https://vilauncher.netlify.app
4. **Domain management → Add custom domain** → `vilauncher.com` → Netlify tells you to either
   - use **Netlify DNS** (change the nameservers at your registrar to the 4 Netlify ones — easiest), or
   - add an **A record** `75.2.60.5` and a CNAME `www → vilauncher.netlify.app` at your registrar.
5. HTTPS is enabled automatically.

**Updating later:** drag the new `dist` folder onto the same site (Deploys → drag & drop), or `node deploy/deploy.mjs netlify`.

### Option C — Vercel

File already in the project: `vercel.json`

```bash
npm i -g vercel
vercel login
node deploy/deploy.mjs vercel
```
Dashboard → project → **Settings → Domains → Add** `vilauncher.com` → add the shown A/CNAME records at your registrar.

### Option D — GitHub Pages (automatic deploys from git)

Files already in the project: `.github/workflows/deploy-pages.yml`, `deploy/CNAME`

1. Create a GitHub repo, push this project (`main` branch).
2. Repo **Settings → Pages → Source: GitHub Actions**. The workflow builds and deploys on every push.
3. **Settings → Pages → Custom domain** → `vilauncher.com`. At your registrar add:
   - A records → `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - CNAME `www` → `<your-github-username>.github.io`
4. Tick **Enforce HTTPS** once the certificate is ready.

**Updating later:** `git push` — done.

---

## DNS cheat-sheet (what the records mean)

| Record | Name | Value | Used by |
|-------|------|-------|---------|
| A | `@` (root) | IP(s) the host gives you | Firebase / Netlify / GitHub |
| CNAME | `www` | the host's address (e.g. `vilauncher.netlify.app`) | all |
| TXT | `@` | verification string | Firebase / Vercel |

DNS changes can take up to 24 h, usually under an hour. Check with https://dnschecker.org.

---

## After it's online

- **Admins:** open https://vilauncher.com → Settings → Admin access → paste your admin key.
  Live edits publish instantly to every player; no re-upload needed.
- **New builds** (new code/content): run the deploy command again. Open launchers show "Restart & update".
- **Never upload** the `src/`, `admin/` folders or `admin/admin.key` — only what's in `dist/`.
- Add the link to your launcher's Store/Home if you want (the launcher itself is the website).

## Quick commands

```bash
node deploy/deploy.mjs zip        # just make deploy/vilauncher-site.zip to upload by hand
node deploy/deploy.mjs firebase   # build + deploy to Firebase
node deploy/deploy.mjs netlify    # build + deploy to Netlify
node deploy/deploy.mjs vercel     # build + deploy to Vercel
```
