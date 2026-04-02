# Website Change Tracker

An AI-powered website monitoring app built on Cloudflare.

This app lets a user register a website, capture snapshots of its rendered content, detect whether the site changed, and generate AI summaries for meaningful updates. It uses Cloudflare Durable Objects for per-site state, Browser Rendering for dynamic page extraction, and Workers AI for change summarization.

## Features

- Track a website by URL
- Capture rendered website snapshots
- Detect whether content changed between snapshots
- Generate AI summaries when changes are detected
- Store per-site state with Durable Objects
- Schedule recurring checks with Durable Object alarms
- Basic frontend for interacting with the system

## Tech Stack

- **Cloudflare Workers** for the API/runtime
- **Durable Objects** for per-site state and storage
- **SQLite-backed Durable Objects** for persistent snapshot/site data
- **Browser Rendering** with `@cloudflare/puppeteer` for fetching rendered page content
- **Workers AI** with Llama 3.3 for change summaries
- **HTML/CSS/JavaScript** frontend served as static assets

## Project Structure

```txt
src/
  agents/
    WebsiteTrackerAgent.ts
  lib/
    hash.ts
    text.ts
    validate.ts
  services/
    ai.ts
    browser.ts
    diff.ts
  types/
    env.ts
    snapshot.ts
    tracker.ts
  index.ts

public/
  index.html
  styles.css
  app.js
```

## How It Works

Each tracked website is assigned its own Durable Object instance.

That Durable Object is responsible for:

- storing site metadata
- storing snapshots
- computing deterministic change detection
- scheduling future checks
- running automated checks through alarms

The app flow is:

1. A user submits a URL to track
2. The site is registered in a Durable Object
3. A snapshot can be run manually
4. Browser Rendering fetches the rendered page and extracts text
5. The app compares the new snapshot with the previous one
6. If the page changed, Workers AI generates a short summary
7. The result is stored and displayed in the UI

## Running Locally

### 1. Install dependencies

```bash
npm install
```

### 2. Start the development server

```bash
npm run dev
```

The app should start on:

```
http://localhost:8787
```

## Required Cloudflare Configuration

This project uses the following Cloudflare bindings:

- Durable Object binding for `WebsiteTrackerAgent`
- Browser Rendering binding
- Workers AI binding
- Static assets directory

Make sure your `wrangler.jsonc` includes the necessary bindings.

### Example `wrangler.jsonc` Notes

This project expects:

- a Durable Object named `WebsiteTrackerAgent`
- a browser binding named `BROWSER`
- an AI binding named `AI`
- static assets served from `./public`

If you are running locally and see warnings about remote resources, ensure your browser and AI bindings use:

```json
"remote": true
```

## Available Endpoints

### `GET /health`

Simple health check.

---

### `POST /track`

Registers or updates a tracked website.

**Example body:**

```json
{
	"url": "https://example.com",
	"label": "Example"
}
```

---

### `POST /snapshot`

Fetches the current rendered page, compares it to the latest snapshot, and stores a new snapshot.

**Example body:**

```json
{
	"url": "https://example.com",
	"label": "Example"
}
```

---

### `POST /schedule`

Enables or disables recurring checks for a tracked site.

**Example body:**

```json
{
	"url": "https://example.com",
	"intervalMinutes": 5,
	"enabled": true
}
```

---

### `POST /run-check`

Runs the same automated check logic manually for a tracked site.

**Example body:**

```json
{
	"url": "https://example.com"
}
```

---

## Example Local Usage

### Track a site

```bash
curl -X POST http://localhost:8787/track \
  -H "content-type: application/json" \
  -d '{"url":"https://example.com","label":"Example"}'
```

### Run a snapshot

```bash
curl -X POST http://localhost:8787/snapshot \
  -H "content-type: application/json" \
  -d '{"url":"https://example.com","label":"Example"}'
```

### Enable auto-checks

```bash
curl -X POST http://localhost:8787/schedule \
  -H "content-type: application/json" \
  -d '{"url":"https://example.com","intervalMinutes":5,"enabled":true}'
```

### Disable auto-checks

```bash
curl -X POST http://localhost:8787/schedule \
  -H "content-type: application/json" \
  -d '{"url":"https://example.com","intervalMinutes":5,"enabled":false}'
```

### Run a manual automated check

```bash
curl -X POST http://localhost:8787/run-check \
  -H "content-type: application/json" \
  -d '{"url":"https://example.com"}'
```

## Frontend Usage

Once the dev server is running, open:

```
http://localhost:8787
```

From the UI, you can:

- enter a website URL
- optionally enter a label
- click **Track site** to register the website
- click **Run snapshot** to fetch and analyze the current page
- set an interval and enable auto-checking

## Important Notes

- Browser Rendering and Workers AI use remote Cloudflare resources and may incur usage charges even during local development.
- This app extracts normalized page text, not a full visual diff.
- AI summaries are only used when a meaningful content change is detected.
- Scheduled checks are handled per-site using Durable Object alarms.

## Current Limitations

- The frontend is intentionally minimal
- The app currently focuses on text-based change detection
- There is no authentication or multi-user separation
- The UI does not yet show a full historical dashboard

## Why This Project Fits the Assignment

This project includes all required parts of an AI-powered application:

- **LLM:** Workers AI with Llama 3.3
- **Workflow / coordination:** Durable Objects plus Durable Object alarms
- **User input:** frontend form and API endpoints
- **Memory / state:** SQLite-backed Durable Objects storing tracked sites and snapshots

## Future Improvements

- Richer dashboard for snapshot history
- Better visual diffing
- Notifications for detected changes
- Authentication / user accounts
- Real-time UI updates
- Deployed public version

## Author

Ikechukwu Mgbemele
