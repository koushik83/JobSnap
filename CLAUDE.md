# CLAUDE.md — JobSnap Chrome Extension

## Project Overview
JobSnap is a Chrome Extension (Manifest V3) that silently captures and stores job listings when a user browses job sites. It runs in the background with zero user action required. All data is stored locally in IndexedDB. The architecture is modular — each job platform has its own parser file, and storage is abstracted so it can swap from local to cloud without touching any other code.

## Tech Stack
- **Chrome Extension Manifest V3** — service worker, content scripts, side panel
- **React 18 + Vite** — for popup and side panel UI
- **CRXJS Vite Plugin** — MV3-aware build tool with hot reload
- **IndexedDB via `idb` library** — local storage (NOT chrome.storage for large data)
- **html2canvas** — screenshot capture in content script context
- **ExtensionPay** — Stripe payments for Chrome extensions (no custom backend)
- **TailwindCSS** — utility-first styling for popup and side panel

## Project Structure
```
jobsnap/
├── CLAUDE.md                   # ← You are here
├── manifest.json               # MV3 manifest (permissions, content scripts, side panel)
├── vite.config.js              # Vite + CRXJS config
├── package.json
├── src/
│   ├── background/
│   │   └── service-worker.js   # Message router between content scripts and storage
│   │
│   ├── content/
│   │   ├── index.js            # Entry point — loads detector, triggers, toast
│   │   ├── detector.js         # Determines which parser to use for current page
│   │   ├── triggers.js         # Capture triggers (apply click, dwell 30s, scroll 50%)
│   │   ├── toast.js            # Injects "Saved to JobSnap" notification into page DOM
│   │   └── parsers/            # ONE FILE PER PLATFORM — modular
│   │       ├── linkedin.js
│   │       ├── indeed.js
│   │       ├── greenhouse.js
│   │       ├── lever.js
│   │       └── generic.js      # Fallback heuristic parser
│   │
│   ├── sidepanel/
│   │   ├── index.html
│   │   ├── main.jsx            # React entry
│   │   ├── App.jsx             # Main dashboard layout
│   │   └── components/
│   │       ├── JobList.jsx     # List of saved jobs with search + filter
│   │       ├── JobDetail.jsx   # Full JD view + notes + status
│   │       ├── SearchBar.jsx   # Full-text search input
│   │       ├── FilterBar.jsx   # Status / platform / date / salary filters
│   │       └── StatsBar.jsx    # Counts: Saved / Applied / Interview / Offer
│   │
│   ├── popup/
│   │   ├── index.html
│   │   ├── main.jsx            # React entry
│   │   └── Popup.jsx           # Shows last 5 saves + "Open Dashboard" button
│   │
│   ├── storage/
│   │   ├── index.js            # Exports active storage instance
│   │   ├── local.js            # IndexedDB implementation
│   │   └── cloud.js            # Placeholder — same interface, future cloud sync
│   │
│   └── utils/
│       ├── screenshot.js       # html2canvas wrapper
│       ├── dedup.js            # Duplicate detection (URL match + title+company similarity)
│       └── constants.js        # URL patterns, trigger thresholds, default values
│
├── assets/
│   ├── icon-16.png
│   ├── icon-32.png
│   ├── icon-48.png
│   └── icon-128.png
│
└── styles/
    └── toast.css               # Injected CSS for the toast notification
```

## Manifest V3 Configuration

```json
{
  "manifest_version": 3,
  "name": "JobSnap",
  "version": "0.1.0",
  "description": "Automatically saves job listings before they disappear. Never lose a JD again.",
  "permissions": [
    "storage",
    "sidePanel",
    "alarms",
    "activeTab"
  ],
  "host_permissions": [
    "https://www.linkedin.com/*",
    "https://www.indeed.com/*",
    "https://boards.greenhouse.io/*",
    "https://jobs.lever.co/*",
    "https://*.myworkdayjobs.com/*"
  ],
  "background": {
    "service_worker": "src/background/service-worker.js",
    "type": "module"
  },
  "content_scripts": [
    {
      "matches": [
        "https://www.linkedin.com/jobs/*",
        "https://www.indeed.com/*",
        "https://boards.greenhouse.io/*",
        "https://jobs.lever.co/*"
      ],
      "js": ["src/content/index.js"],
      "css": ["styles/toast.css"]
    }
  ],
  "side_panel": {
    "default_path": "src/sidepanel/index.html"
  },
  "action": {
    "default_popup": "src/popup/index.html",
    "default_icon": {
      "16": "assets/icon-16.png",
      "32": "assets/icon-32.png",
      "48": "assets/icon-48.png",
      "128": "assets/icon-128.png"
    }
  },
  "icons": {
    "16": "assets/icon-16.png",
    "48": "assets/icon-48.png",
    "128": "assets/icon-128.png"
  }
}
```

## Data Model

Every captured job is stored as this object in IndexedDB:

```javascript
{
  id:           crypto.randomUUID(),   // unique ID
  platform:     "linkedin",            // which parser captured it
  url:          "https://...",         // original listing URL (also used for dedup)
  capturedAt:   new Date().toISOString(),
  trigger:      "apply_click",         // apply_click | dwell_30s | scroll_50

  // Extracted by parser
  title:        "Senior Financial Analyst",
  company:      "Goldman Sachs",
  location:     "New York, NY",
  salary:       "$130,000 - $165,000", // null if not shown
  jobType:      "Full-time",           // null if not detected
  remote:       false,                 // null if unknown
  description:  "Full JD text...",     // raw innerText of JD section
  requirements: ["4-6 years...", ...], // array if parseable, else null
  postedDate:   "2026-03-28",         // null if not shown

  // User-editable
  status:       "saved",               // saved | applied | interview | rejected | offer
  notes:        "",                    // free-text
  appliedAt:    null,                  // ISO timestamp, set when status → applied
  followUpAt:   null,                  // ISO timestamp for reminder

  // Backup
  screenshot:   null,                  // base64 string (premium only)
  rawHTML:      "<div>...</div>"       // outerHTML of JD container for re-parsing
}
```

**IndexedDB schema:**
- Database name: `jobsnap-db`
- Object store: `jobs`
- Key path: `id`
- Indexes: `url` (unique), `platform`, `status`, `capturedAt`, `company`

## Parser Contract

**CRITICAL: Every parser file in `src/content/parsers/` MUST export an object with this exact shape:**

```javascript
export default {
  // Human-readable name
  name: "linkedin",

  // Returns true if this parser should handle the current page
  // Called with the current window.location.href
  matches: (url) => {
    return /linkedin\.com\/jobs\/view\//.test(url);
  },

  // Extracts structured data from the current page DOM
  // Called only if matches() returned true
  // Returns an object with extracted fields (null for missing data, NEVER undefined)
  extract: () => {
    return {
      title:       document.querySelector('.job-details-jobs-unified-top-card__job-title')?.textContent?.trim() || null,
      company:     document.querySelector('.job-details-jobs-unified-top-card__company-name')?.textContent?.trim() || null,
      location:    document.querySelector('.job-details-jobs-unified-top-card__bullet')?.textContent?.trim() || null,
      salary:      document.querySelector('.salary-main-rail__current-range')?.textContent?.trim() || null,
      jobType:     null,
      remote:      null,
      description: document.querySelector('.jobs-description__content')?.innerText?.trim() || null,
      requirements: null,
      postedDate:  document.querySelector('.jobs-unified-top-card__posted-date')?.textContent?.trim() || null,
      rawHTML:     document.querySelector('.jobs-description__content')?.outerHTML || null,
    };
  },

  // CSS selectors for apply/submit buttons on this platform
  // Used by triggers.js to detect apply_click
  applySelectors: [
    '.jobs-apply-button',
    '.jobs-apply-button--top-card',
    '[data-control-name="jobdetails_topcard_inapply"]',
  ],
};
```

**Rules for parsers:**
- Return `null` for any field that cannot be extracted. NEVER return `undefined`.
- Use optional chaining (`?.`) and nullish fallbacks (`|| null`) on every selector.
- The `description` field should use `.innerText` (not `.textContent`) to preserve line breaks.
- The `rawHTML` field should use `.outerHTML` of the JD container for future re-parsing.
- Selectors WILL break when platforms update their DOM. This is expected. Keep selectors in one place for easy updating.

## Storage Interface

**Both `local.js` and `cloud.js` MUST implement this exact interface:**

```javascript
class LocalStorage {
  async init()                    // Initialize DB connection. Call once on extension load.
  async put(job)                  // Insert or update a job object. Returns the job.
  async get(id)                   // Get a single job by ID. Returns job or null.
  async getByUrl(url)             // Get a job by URL (for dedup). Returns job or null.
  async getAll(filters = {})      // Get all jobs, optionally filtered. Returns array.
  async search(query)             // Full-text search across title, company, description. Returns array.
  async update(id, fields)        // Partial update. Merges fields into existing job. Returns updated job.
  async delete(id)                // Delete a job by ID. Returns boolean.
  async count()                   // Total number of stored jobs. Returns number.
  async getStats()                // Returns { saved: N, applied: N, interview: N, rejected: N, offer: N }
}
```

**`getAll` filters object shape:**
```javascript
{
  status: "applied",              // optional — filter by status
  platform: "linkedin",           // optional — filter by platform
  startDate: "2026-03-01",        // optional — capturedAt >= this date
  endDate: "2026-04-01",          // optional — capturedAt < this date
  sortBy: "capturedAt",           // default: capturedAt
  sortOrder: "desc",              // default: desc
  limit: 50,                      // default: 50
  offset: 0,                      // default: 0
}
```

## Message Passing (Service Worker ↔ Content Script ↔ UI)

All communication goes through `chrome.runtime.sendMessage` / `chrome.runtime.onMessage`.

**Message format:**
```javascript
{ type: "ACTION_NAME", payload: { ... } }
```

**Message types:**
```
Content Script → Service Worker:
  JOB_CAPTURED        { job }              — new job extracted, save it
  CHECK_DUPLICATE      { url }              — check if URL already saved

Service Worker → Content Script:
  DUPLICATE_FOUND      { existingJob }       — URL already saved
  SAVE_CONFIRMED       { job }               — job saved successfully

Popup / Side Panel → Service Worker:
  GET_RECENT           { limit }             — get last N jobs
  GET_ALL              { filters }           — get filtered job list
  GET_JOB              { id }                — get single job
  UPDATE_JOB           { id, fields }        — update status, notes, etc.
  DELETE_JOB           { id }                — delete a job
  SEARCH_JOBS          { query }             — full-text search
  GET_STATS            {}                    — get status counts

Service Worker → Popup / Side Panel:
  JOBS_RESULT          { jobs }              — response to any list/search query
  JOB_RESULT           { job }               — response to single job query
  STATS_RESULT         { stats }             — response to stats query
  JOB_UPDATED          { job }               — broadcast after any job change
```

## Content Script Flow

```
1. content/index.js loads
2. detector.js checks URL against all parsers' matches() functions
3. If a parser matches:
   a. triggers.js attaches event listeners:
      - Click listeners on parser.applySelectors elements → apply_click
      - Timer for 30-second dwell → dwell_30s
      - Scroll listener for 50% depth → scroll_50
   b. When any trigger fires:
      - Check duplicate: send CHECK_DUPLICATE { url } to service worker
      - If not duplicate: call parser.extract() to get job data
      - Send JOB_CAPTURED { job } to service worker
      - Show toast notification via toast.js
      - Detach all listeners (capture only once per page load)
4. If no parser matches: do nothing (silent)
```

## Capture Triggers (triggers.js)

```javascript
// Apply click — highest confidence
// Attach click listener to all selectors in parser.applySelectors
// Use MutationObserver to catch dynamically loaded buttons (LinkedIn loads lazily)

// Dwell — 30 seconds on page
// Start timer on page load. Clear if user navigates away.
// 30 seconds = user is actually reading the listing.

// Scroll depth — 50% of JD container
// Calculate JD container height. Fire when user scrolls past midpoint.
// Only track scroll on the JD section, not the whole page.

// IMPORTANT: Once ANY trigger fires, detach ALL listeners.
// We only capture once per page load. Revisiting the page = silent (dedup by URL).
```

## Toast Notification (toast.js)

Inject a small floating notification into the page DOM when a job is captured:

```
┌──────────────────────────────────┐
│  ✓  Saved to JobSnap             │
│     Senior Analyst @ Goldman     │
└──────────────────────────────────┘
```

- Position: fixed, top-right, z-index 999999
- Animation: slide in from right, auto-dismiss after 3 seconds
- Style: matches the extension branding (warm colors from prototype)
- Shadow DOM: inject toast inside a shadow root to avoid CSS conflicts with host page
- Never inject more than one toast at a time

## Build Order (for Claude Code sessions)

### Session 1: Scaffold + LinkedIn Parser
```
1. Initialize Vite + CRXJS project
2. Create manifest.json
3. Create service-worker.js with message routing
4. Create storage/local.js with IndexedDB (init, put, getByUrl, getAll, count)
5. Create content/detector.js
6. Create content/parsers/linkedin.js
7. Create content/triggers.js (apply_click only for now)
8. Create content/toast.js (shadow DOM injection)
9. Create content/index.js (wire everything together)
10. Create popup/Popup.jsx (last 5 saved jobs, minimal UI)
11. Test on LinkedIn Jobs
```

### Session 2: Indeed Parser + Side Panel
```
1. Create content/parsers/indeed.js
2. Create sidepanel/ React app with:
   - JobList.jsx (list with search)
   - JobDetail.jsx (full JD view + notes)
   - SearchBar.jsx
   - StatsBar.jsx
3. Add dwell_30s and scroll_50 triggers
4. Add status update functionality (saved → applied → interview)
5. Test on Indeed
```

### Session 3: Polish + Prepare for Chrome Web Store
```
1. Create content/parsers/greenhouse.js
2. Create content/parsers/lever.js
3. Add screenshot capture (html2canvas)
4. Add FilterBar.jsx (status, platform, date filters)
5. Add notes editing in JobDetail.jsx
6. Generate extension icons (all sizes)
7. Write Chrome Web Store listing description
8. Build production bundle
```

### Session 4: Premium Gate + Payments
```
1. Integrate ExtensionPay (Stripe wrapper)
2. Add premium check to useStorage hook
3. Gate features: unlimited saves, screenshots, dwell/scroll triggers, export
4. Add free tier cap (25 listings)
5. Add "Upgrade" prompt in popup and side panel
6. Add export to CSV functionality
```

## Coding Standards

- **No TypeScript for MVP.** Plain JavaScript with JSDoc comments. Add TS in v2 if needed.
- **Functional components only.** No class components in React.
- **No external state management.** React state + context is enough. No Redux, no Zustand.
- **CSS: TailwindCSS utility classes.** No custom CSS files except toast.css (injected into host page).
- **Error handling:** Every async function must have try/catch. Storage operations must never crash the content script. Silent failure is acceptable — log to console.warn, never throw to user.
- **Console logging:** Use `console.log('[JobSnap]', ...)` prefix for all logs so they're identifiable in DevTools.
- **No remote code execution.** Everything runs locally. No fetch() calls in content scripts (MV3 CSP violation).
- **Permissions:** Request minimum permissions. Do NOT request `<all_urls>`. Only request specific host_permissions for supported platforms.

## Testing Strategy

- **MVP: Manual testing only.** Load unpacked extension, visit LinkedIn/Indeed, verify capture.
- **Week 3+:** Add parser tests using saved DOM snapshots as fixtures. Each parser gets a `__tests__/` folder with HTML fixture files and assertions on extract() output.
- **Key test scenarios:**
  1. LinkedIn: View listing → click Easy Apply → verify capture + toast
  2. Indeed: View listing → wait 30s → verify dwell capture
  3. Duplicate: Visit same URL twice → verify no duplicate saved
  4. Popup: Open popup → verify last 5 jobs shown correctly
  5. Side Panel: Open panel → search by company name → verify results

## Common Pitfalls to Avoid

1. **LinkedIn loads content dynamically.** The JD section may not exist on initial page load. Use `MutationObserver` to wait for the JD container before attaching triggers.
2. **Content script CSS conflicts.** Always use Shadow DOM for injected UI (toast). Never inject global styles.
3. **Service worker goes idle.** MV3 service workers are event-driven and get killed after 30 seconds of inactivity. Don't store state in global variables in the service worker — use chrome.storage or IndexedDB.
4. **IndexedDB in service worker.** IndexedDB is available in service workers but connections may be closed when the worker is suspended. Re-initialize the DB connection on each message.
5. **Chrome Web Store review.** They check for: remote code execution (none — we're all local), excessive permissions (only request what we use), clear privacy policy (all data local, no collection).