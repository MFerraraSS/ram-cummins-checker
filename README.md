# Ram Cummins Tiered Market Checker — standalone web app

A price checker for **2013–2018 Ram 2500/3500 6.7L Cummins** trucks (G56 manual,
68RFE automatic, plus the Aisin in 3500 HO trucks), from super-clean built
(Tier 1) down to basic serviced / work grade (Tier 5). It runs as its own
website — no Muse app needed — works on phones and tablets, installs to the
home screen like an app, and **updates its market data once a day by itself**.

You do not need to be a developer to put this online. Follow the steps below;
the whole thing takes about 15 minutes and costs **$0** on free tiers.

---

## What you need

- A computer (for the one-time setup) and an email address.
- A free **GitHub** account (you create this — nobody can create it for you).
- That's it. No credit card for GitHub Pages.

## Step 1 — Create a GitHub account and repository

1. Go to <https://github.com> and sign up (free).
2. Click the **+** in the top-right → **New repository**.
3. Name it something like `ram-cummins-checker`. Set it to **Public**
   (required for free GitHub Pages). Don't add a README — this package has one.
4. Click **Create repository**.

## Step 2 — Upload these files

1. Unzip `ram-cummins-checker-standalone.zip` on your computer.
2. On your new repo page, click **uploading an existing file**.
3. Drag in **everything inside** the unzipped folder — including the hidden
   `.github` folder (that's what runs the daily update). On Mac, press
   `Cmd+Shift+.` in Finder to see hidden folders; on Windows, enable
   "Hidden items" in File Explorer's View tab.
   - If drag-and-drop misses `.github`, upload it separately the same way.
4. Click **Commit changes**.

> Prefer drag-and-drop hosting? Netlify Drop (<https://app.netlify.com/drop>),
> Vercel, and Cloudflare Pages all accept this folder too — but then the
> daily update needs the repo connection described under "Other hosts" below,
> so GitHub is the simplest path.

## Step 3 — Turn on GitHub Pages (your website)

1. In your repo, go to **Settings → Pages**.
2. Under "Build and deployment", set **Source: Deploy from a branch**,
   **Branch: main**, folder **/ (root)**. Save.
3. Wait a minute or two. Your site appears at:
   `https://YOUR-USERNAME.github.io/ram-cummins-checker/`

## Step 4 — Turn on the daily update

The workflow is already in the package (`.github/workflows/update-data.yml`).
GitHub sometimes needs one nudge:

1. In your repo, open the **Actions** tab. If it asks, click
   **"I understand my workflows, enable them"**.
2. Click **Update market data daily → Run workflow** to test it right now.
   A green check means it worked. (It may say "No market data change today"
   — that's fine, it means prices hadn't moved.)
3. From then on it runs **every day at about 6:23 AM Central** (12:23 UTC),
   updates `data.json`, and GitHub Pages redeploys automatically. Everyone's
   phone picks up the fresh data next time they open the app — the app always
   fetches `data.json` fresh and only falls back to a cached copy offline.

**Change the update time:** edit the `cron:` line in
`.github/workflows/update-data.yml` (times are UTC). Examples:
`"23 12 * * *"` = 12:23 UTC daily; `"15 5 * * *"` = 05:15 UTC daily.

## Step 5 — Share it and put it on home screens

Send your group the link from Step 3. Then on each phone/tablet:

- **iPhone / iPad (Safari):** open the link → tap the **Share** button →
  **Add to Home Screen** → **Add**. You get a "Ram Checker" icon that opens
  full-screen like an app.
- **Android (Chrome):** open the link → tap **⋮** → **Add to Home screen**
  (or **Install app** if offered). The app may also show its own
  "Add to Home Screen" button.
- **Desktop:** bookmark it, or use Chrome/Edge's install icon in the address bar.

Everyone uses the same link, so everyone always sees the same daily-updated
numbers. No accounts, no logins, nothing to install from an app store.

---

## How the daily update works (and its limits)

`scripts/update_data.py` runs once a day in GitHub Actions. It:

1. Fetches public **CarGurus average asking prices** by model year (the same
   source the December 2026 baseline came from) — plain page loads, no login,
   checks robots.txt, identifies itself honestly.
2. Recomputes the **asking-price drift** vs. the baseline. The checker shows
   this as its own labeled line in the price breakdown, so you can see exactly
   how much of a price is "the market moved" vs. the truck itself.
3. Tries to capture recent **retail auction results** (Cars & Bids public page).
   Wholesale/fleet auction prices are deliberately ignored.
4. Rewrites only the market-pulse section of `data.json` and commits it,
   which redeploys the site.

Honest caveats:

- **Asking prices are a drift signal, not sale prices.** Confirmed sold prices
  only exist when auctions/dealers publish them, so the ranges move gradually,
  not in daily jumps. The valuation matrix itself (tiers × transmission ×
  mileage) came from December 2026 research across ~40 sold/asking comps and
  only changes when someone re-runs that research and edits `data.json`.
- **Listing sites can block bots or change their pages.** If that happens, the
  updater keeps the last good snapshot untouched (it never writes corrupt or
  implausible data) and the app keeps working — the "updated" date at the top
  just stops advancing until the parser is fixed or the block lifts. Check the
  Actions tab if the date looks stale.
- Don't crank the schedule up to hourly. Daily is all the signal justifies,
  and hammering listing sites is how you get blocked.

## Other hosts (Netlify / Vercel / Cloudflare Pages)

All three can host this folder free and auto-redeploy from your GitHub repo:
connect the repo in their dashboard, no build command, publish directory =
repo root. The GitHub Actions daily commit then triggers their redeploy too.
Alternative without GitHub Actions: host anywhere static and use an external
cron service (e.g. cron-job.org) to hit your host's **deploy hook** daily —
but note that only redeploys; something still has to run the updater and
commit `data.json`, which is what the included workflow does.

## Costs

- GitHub account + Pages + Actions (public repo): **free**.
- Netlify/Vercel/Cloudflare Pages free tiers: **free** for a site this size.
- Optional custom domain (e.g. `ramchecker.com`): ~$10–15/year from any
  registrar, pointed at your host in its settings. Not required.

## What's in the package

| File | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The checker UI (phone/tablet friendly, 44px touch targets, floating estimate bar on small screens) |
| `calc.js` | The valuation math (tier matrix + adjustments + guardrails) |
| `data.json` | Market snapshot: matrix, adjustments, 40 comps, baseline + daily pulse |
| `manifest.webmanifest`, `sw.js`, `icons/` | Install-to-home-screen (PWA) support + offline fallback |
| `scripts/update_data.py` | The daily updater (Python 3, standard library only) |
| `.github/workflows/update-data.yml` | Daily schedule that runs the updater and commits |
| `tests/calc.test.js` | Math tests — run `node tests/calc.test.js` |
| `fixtures/` | Sample page so the updater parser can be tested offline |

## Editing the numbers yourself

Everything market-related lives in `data.json` — matrix cells, adjustment
dollar amounts, comps. Edit it on GitHub (pencil icon), commit, and the site
updates in a minute or two. The daily updater only touches the `pulse`
section, so your edits are safe.

## Guardrails built into the checker

- Undocumented "built" claims cap at Tier 2 and earn $0 build credit.
- 250k+ miles in Tier 1–2 requires a documented fresh motor/trans.
- Rebuilt/salvage title: value × 0.65 and tier capped at 4.
- Rocker/cab-corner rot drops a tier.
- Tier 1 and 250k+ estimates are labeled **Low confidence** — sold data there
  is genuinely thin, and the tool says so instead of faking precision.
