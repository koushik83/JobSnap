# CLAUDE.md — JobSnap Chrome Extension

## Project Overview
JobSnap is a Chrome Extension (Manifest V3) that captures job listings using AI when a user browses job sites or manually saves a page. It uses Google Gemini Flash to extract structured job data from any webpage — no per-platform DOM parsers. All data is stored locally in IndexedDB. The extension auto-detects apply clicks, resume uploads, and application success states.

## Tech Stack
- **Chrome Extension Manifest V3** — service worker, content scripts, side panel
- **React 19 + Vite 8** — for popup and side panel UI
- **Custom Vite build pipeline** — IIFE content script build + HTML flattening + asset copying (NOT CRXJS)
- **IndexedDB via `idb` library** — local storage (NOT chrome.storage for large data)
- **Google Gemini 2.5 Flash** — LLM-based job data extraction (user provides their own API key)
- **TailwindCSS v4** — utility-first styling for popup and side panel

## Project Structure
```
jobsnap/
├── CLAUDE.md                   # ← You are here
├── features.md                 # Full product & feature spec
├── manifest.json               # MV3 manifest (permissions, content scripts, side panel)
├── vite.config.js              # Custom Vite build (IIFE content script + asset pipeline)
├── package.json
├── src/
│   ├── background/
│   │   └── service-worker.js   # Message router, LLM orchestration, deadline alarms, notifications
│   │
│   ├── content/
│   │   ├── index.js            # Entry point — wires triggers, capture flow, resume/applied handlers
│   │   ├── triggers.js         # Apply click detection, resume upload, success state detection
│   │   └── toast.js            # Shadow DOM toast notification
│   │
│   ├── sidepanel/
│   │   ├── index.html
│   │   ├── main.jsx            # React entry
│   │   └── App.jsx             # Full dashboard — list view, detail view, search, filters, stats
│   │
│   ├── popup/
│   │   ├── index.html
│   │   ├── main.jsx            # React entry
│   │   └── Popup.jsx           # Last 5 jobs, manual save button, API key setup
│   │
│   ├── storage/
│   │   ├── index.js            # Re-exports from local.js
│   │   └── local.js            # IndexedDB implementation (all CRUD + search + stats)
│   │
│   ├── utils/
│   │   ├── llm.js              # Gemini Flash API call + JSON repair + extraction prompt
│   │   └── constants.js        # DB name, store name, thresholds, log prefix
│   │
│   └── styles.css              # TailwindCSS import
│
├── assets/
│   ├── icon-16.png
│   ├── icon-32.png
│   ├── icon-48.png
│   └── icon-128.png
│
└── styles/
    └── toast.css               # Empty — toast styles live in Shadow DOM (toast.js)
```

## Architecture

```
┌─────────────┐     ┌──────────────────┐     ┌──────────────┐
│ Content      │────>│ Service Worker    │────>│ Gemini Flash │
│ Script       │     │ (message router)  │<────│ API          │
│              │     │                  │     └──────────────┘
│ - page text  │     │ - LLM extraction │
│ - apply btn  │     │ - IndexedDB CRUD │     ┌──────────────┐
│ - file input │     │ - deadline alarms│────>│ Chrome       │
│ - success    │     │ - notifications  │     │ Notifications│
│   detection  │     │ - badge count    │     └──────────────┘
└─────────────┘     └──────────────────┘
                           │
                    ┌──────┴──────┐
                    │  IndexedDB  │
                    │  (local)    │
                    └─────────────┘
```

- **Content script** → grabs `document.body.innerText`, watches for apply clicks, file uploads, and success states
- **Service worker** → receives text, calls Gemini Flash API, saves to IndexedDB, manages alarms and notifications
- **Popup** → quick preview + "Save This Job" button + API key config
- **Side Panel** → full dashboard with search, filters, job detail view, notes
- **API key** → user provides their own Gemini key, stored in `chrome.storage.local`

## Extraction Approach (LLM, NOT DOM Parsers)

**IMPORTANT:** This project does NOT use per-platform DOM parsers. There is no `detector.js`, no `parsers/` directory.

Instead, the content script grabs `document.body.innerText` (up to 10,000 chars) and sends it to the service worker, which calls Gemini 2.5 Flash to extract structured job data. The LLM also acts as a gatekeeper — it returns `{is_job_listing: false}` for non-job pages.

**Why LLM over parsers:**
- Works on ANY job site without site-specific selectors
- No maintenance when platforms update their DOM
- Extracts fields (like closing dates) that would be hard to parse with selectors
- The LLM filters out non-job pages automatically

**JSON repair:** `llm.js` includes a `repairJSON()` function that handles truncated LLM output (unterminated strings, missing brackets).

## Data Model

Every captured job is stored as this object in IndexedDB:

```javascript
{
  id:             crypto.randomUUID(),
  platform:       "linkedin",            // auto-detected from URL
  url:            "https://...",         // original listing URL (also used for dedup)
  capturedAt:     new Date().toISOString(),
  trigger:        "apply_click",         // apply_click | dwell_60s | manual_save | resume_upload

  // Extracted by LLM
  title:          "Senior Financial Analyst",
  company:        "Goldman Sachs",
  location:       "New York, NY",
  salary:         "$130,000 - $165,000", // null if not shown
  jobType:        "Full-time",           // null if not detected
  remote:         false,                 // null if unknown
  description:    "Full JD text...",     // max 2000 chars from LLM
  requirements:   ["4-6 years...", ...], // array if parseable, else null
  postedDate:     "2026-03-28",         // null if not shown
  closingDate:    "2026-04-15",         // YYYY-MM-DD deadline, null if not found

  // Auto-captured
  resumeFilename: "Koushik_CV.pdf",     // null if no upload detected

  // User-editable
  status:         "saved",               // saved | applied | interview | rejected | offer
  notes:          "",                    // free-text
  appliedAt:      null,                  // ISO timestamp, auto-set on apply detection or status change
  followUpAt:     null,                  // ISO timestamp for reminder (future)

  // Backup
  screenshot:     null,                  // not implemented yet
  rawHTML:        null,                  // not used with LLM approach
}
```

**IndexedDB schema:**
- Database name: `jobsnap-db`
- Object store: `jobs`
- Key path: `id`
- Indexes: `url` (unique), `platform`, `status`, `capturedAt`, `company`

## Content Script Flow

```
1. content/index.js loads on supported job sites (see manifest content_scripts.matches)
2. triggers.js attaches:
   - Click listeners on generic apply button selectors (works across platforms)
   - MutationObserver to catch dynamically loaded apply buttons
   - File input watchers for resume upload detection
   - Success state detection (URL patterns, page text, modals)
3. When apply click fires:
   - Grab document.body.innerText immediately (staging pattern)
   - Show "Capturing..." toast
   - Send EXTRACT_AND_SAVE to service worker (async, non-blocking)
   - Service worker: check dedup → call Gemini → save to IndexedDB
   - Update toast with result
4. URL change detection (1s interval) re-arms triggers for LinkedIn SPA navigation
5. Success state detection auto-marks jobs as "applied" when thank-you pages appear
6. Manual save from popup uses chrome.scripting.executeScript (works on ANY site)
```

## Capture Triggers (triggers.js)

```
Apply click (mousedown) — 3 layers of detection:
  1. PLATFORM_SELECTORS: site-specific selectors for LinkedIn, Indeed, Greenhouse,
     Lever, Workday, Glassdoor, SmartRecruiters. Bind directly, no text check.
  2. GENERIC_SELECTORS: broad selectors (button[type="submit"], a[href*="apply"]) that
     require text/aria-label to contain apply keywords before binding.
  3. Text scan: matches ANY button/link/input whose text is "Apply", "Easy Apply",
     "Submit Application", "I'm interested", "Continue to apply", etc.
  - MutationObserver re-scans on DOM changes for all 3 layers.

Dwell timer (60s):
  - Fires after 60 seconds on a page (real interest signal)
  - Pauses when tab is hidden, resumes when visible
  - Restarts on URL change (LinkedIn SPA navigation)
  - LLM gatekeeper filters out non-job pages, so false saves are low risk
  - Dwell saves with status "saved" (not "applied")

Resume upload:
  - Watches input[type="file"] elements
  - On file selection, captures filename
  - Attaches to existing job or triggers new capture

Success detection (only after a trigger has fired):
  - URL patterns: /thanks, /confirmation, /applied, /success
  - Page text: "application sent", "thank you for applying", "under review", etc.
  - LinkedIn: "Application Sent" modal
  - Generic: any [role="dialog"] with success text

NOT implemented (intentional):
  - No scroll-depth trigger — too noisy for the value it provides
```

## Message Passing

All communication goes through `chrome.runtime.sendMessage` / `chrome.runtime.onMessage`.

**Message format:** `{ type: "ACTION_NAME", payload: { ... } }`

**Message types:**
```
Content Script → Service Worker:
  EXTRACT_AND_SAVE     { pageText, url, trigger, resumeFilename? }  — grab text + LLM extract + save
  CHECK_DUPLICATE      { url }              — check if URL already saved
  UPDATE_JOB_BY_URL    { url, fields }      — update job found by URL
  MARK_APPLIED_BY_URL  { url }              — mark job as applied by URL
  MARK_RECENT_APPLIED  { domain }           — mark most recent saved job on domain as applied

Service Worker → Content Script:
  MANUAL_SAVE          {}                   — popup triggers manual capture in content script

Popup / Side Panel → Service Worker:
  GET_RECENT           { limit }            — get last N jobs
  GET_ALL              { filters }          — get filtered job list
  GET_JOB              { id }               — get single job
  UPDATE_JOB           { id, fields }       — update status, notes, etc.
  DELETE_JOB           { id }               — delete a job
  SEARCH_JOBS          { query }            — full-text search
  GET_STATS            {}                   — get status counts
  SAVE_API_KEY         { key }              — store Gemini API key
  GET_API_KEY          {}                   — check if API key exists

Responses:
  SAVE_CONFIRMED       { job }              — job saved successfully
  DUPLICATE_FOUND      { existingJob }      — URL already saved
  NOT_A_JOB            {}                   — LLM says page is not a job listing
  NO_API_KEY           {}                   — no Gemini API key configured
  JOBS_RESULT          { jobs }             — response to list/search query
  JOB_RESULT           { job }              — response to single job query
  STATS_RESULT         { stats }            — response to stats query
  JOB_UPDATED          { job }              — after any job update
  JOB_DELETED          { id }               — after delete
  NOT_FOUND            {}                   — job not found for URL-based operations
  ERROR                { error }            — error message
```

## Deadline Tracking

- LLM extracts `closingDate` from job listings (looks for "closing date", "deadline", "apply by", etc.)
- `chrome.alarms` checks every hour for approaching deadlines
- Chrome notifications at 7 days and 24 hours before deadline
- Badge count on extension icon shows jobs expiring within 7 days
- Only notifies for jobs with status = "saved" (applied jobs don't need reminders)
- Reminder state tracked in `chrome.storage.local` to avoid duplicate notifications

## Supported Job Sites (content script auto-loads)

LinkedIn, Indeed, Greenhouse, Lever, Workday, Glassdoor, Seek, SmartRecruiters, Jobvite, iCIMS, ApplyToJob, Recruitee.

Plus **any website** via the manual "Save This Job" button in popup (uses `chrome.scripting.executeScript`).

## Build

```bash
npm run dev    # Vite dev server (for React hot reload — content script needs manual reload)
npm run build  # Production build to dist/
```

**Build pipeline (vite.config.js):**
1. Vite builds service-worker.js, popup, and sidepanel as standard entries
2. Custom `buildContentScript` plugin builds content/index.js as IIFE (no ES module imports)
3. Custom `copyStaticAssets` plugin flattens HTML output, copies manifest.json, toast.css, and icons to dist/

**Output structure (dist/):**
```
dist/
├── manifest.json
├── service-worker.js
├── content.js          # IIFE bundle
├── popup.html + popup.js
├── sidepanel.html + sidepanel.js
├── chunks/             # Shared React chunks
├── assets/             # Icons + CSS
└── styles/toast.css
```

## Storage Interface

`storage/local.js` exports these functions (NOT a class — plain exports):

```javascript
init()                    // Initialize DB connection
put(job)                  // Insert or update a job object. Returns the job.
get(id)                   // Get a single job by ID. Returns job or null.
getByUrl(url)             // Get a job by URL (for dedup). Returns job or null.
getAll(filters = {})      // Get all jobs, optionally filtered. Returns array.
search(query)             // Full-text search across title, company, description. Returns array.
update(id, fields)        // Partial update. Merges fields into existing job. Returns updated job.
del(id)                   // Delete a job by ID. Returns true.
count()                   // Total number of stored jobs. Returns number.
getStats()                // Returns { saved: N, applied: N, interview: N, rejected: N, offer: N }
```

`storage/index.js` re-exports everything from `local.js`.

## Known Issues / Tech Debt

1. **Notes textarea fires updateJob on every keystroke** — needs debounce or onBlur save
2. **Search doesn't respect active status filter** — `SEARCH_JOBS` returns all matches regardless of filter
3. **`timeAgo()` duplicated** in Popup.jsx and App.jsx — should be a shared util
4. **Dead constant** — `TRIGGER_SCROLL_PERCENT` exported from constants.js but unused
5. **No React error boundary** — crash in sidepanel/popup shows blank screen
6. **`closingDate` not indexed** in IndexedDB — sort by deadline is done in-memory (fine for now)

## Coding Standards

- **No TypeScript for MVP.** Plain JavaScript. Add TS in v2 if needed.
- **Functional components only.** No class components in React.
- **No external state management.** React state is enough. No Redux, no Zustand.
- **CSS: TailwindCSS utility classes.** No custom CSS files except toast styles (in Shadow DOM).
- **Error handling:** Every async function must have try/catch. Storage operations must never crash the content script. Silent failure is acceptable — log to console.warn, never throw to user.
- **Console logging:** Use `console.log('[JobSnap]', ...)` prefix for all logs.
- **LLM calls only in service worker.** Content scripts grab text, service worker calls the API.
- **Permissions:** Request minimum permissions. No `<all_urls>`. Use `activeTab` + `scripting` for manual save.

## Testing Strategy

- **Current: Manual testing only.** Load unpacked extension from `dist/`, visit job sites, verify capture.
- **Key test scenarios:**
  1. LinkedIn: View listing → click Easy Apply → verify capture + toast + auto-applied detection
  2. Manual save: Open any job page → click "Save This Job" in popup → verify extraction
  3. Duplicate: Visit same URL twice → verify no duplicate saved
  4. Resume: Upload a file on an application form → verify filename captured
  5. Deadline: Save job with closing date → verify notification + badge
  6. Dashboard: Open side panel → search, filter, edit status, add notes, delete

## What's Next (see features.md for full spec)

- **Job Market Insights** (premium) — analyze saved JDs for skill/salary/location patterns
- **Interview Auditor** (premium) — compare JD + resume for interview prep
- **Export to CSV**
- **Premium gate via ExtensionPay**
