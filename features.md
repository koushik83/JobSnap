# JobSnap — Product & Feature Spec

**Tagline:** "Never lose a job you were interested in, and never miss a deadline."

---

## What is JobSnap?

A Chrome Extension that captures job listings using AI, tracks your application pipeline, reminds you of deadlines, and tells you which resume you sent where. All data stored locally. Works on any job site.

---

## Features (Built)

### 1. AI-Powered Job Capture

JobSnap uses Google Gemini Flash to read the visible page text and extract structured job data. No CSS selectors, no brittle DOM parsing. Works on any job site — LinkedIn, Indeed, Greenhouse, Lever, Workday, Glassdoor, Seek, company career pages, and more.

**Two ways to capture:**
| Trigger | How it works |
|---------|-------------|
| **Manual save** | Click "Save This Job" in the popup. Works on ANY website — uses `chrome.scripting.executeScript` to grab page text even on sites not in the manifest. |
| **Apply click** | Auto-detects when you click an Apply/Submit button on supported job sites. Captures the JD before the page redirects. Uses `mousedown` event to fire before navigation. |

**LLM as gatekeeper:**
The LLM also filters out non-job pages. If you accidentally trigger it on a login page, application form, or unrelated page, it returns null and nothing gets saved.

**What we DON'T do:**
- No dwell timer (30s auto-capture) — too noisy, burns API calls on listings you're just skimming
- No scroll-depth trigger — same problem

---

### 2. Data Extracted Per Job

**Auto-extracted by LLM (Gemini 2.5 Flash):**
| Field | Purpose |
|-------|---------|
| Job title | Primary identifier |
| Company name | Who's hiring |
| Location | City, state, country |
| Salary/compensation | Range if shown on page |
| Remote/hybrid/on-site | Work arrangement |
| Job type | Full-time, contract, part-time, internship |
| Full job description | Complete JD text — the #1 thing that disappears when listings expire |
| Requirements/qualifications | Extracted as a bullet-point list |
| Posted date | When the listing was posted |
| Closing date | Application deadline — used for reminders |

**Auto-captured by extension:**
| Field | Purpose |
|-------|---------|
| Source URL | Link back to original listing |
| Capture date | When you saved it |
| Trigger type | apply_click, manual_save, or resume_upload |
| Platform | Auto-detected from URL (linkedin, indeed, greenhouse, etc.) |
| Resume filename | Which CV you uploaded during the application |

**User-editable (from dashboard):**
| Field | Purpose |
|-------|---------|
| Status | saved → applied → interview → rejected → offer |
| Notes | Free text — "Spoke to recruiter, follow up Thursday" |
| Applied date | Auto-set when status changes to applied, or set manually |

---

### 3. Resume Filename Capture

When you upload a resume on an application form, JobSnap captures the **filename** (e.g., `Koushik_CV_Google_2026.pdf`).

**How it works:**
- Content script watches all `input[type="file"]` elements on job sites
- On file selection, captures the filename
- If a job is already saved for this URL → attaches the filename to it
- If no job saved yet → triggers a full capture (JD + resume filename together)
- MutationObserver watches for dynamically loaded file inputs (modal forms etc.)

**Why this matters:**
- "Which version of my CV did I send to Goldman?" → it's right there in the dashboard
- Tracks exactly what you submitted to each company

---

### 4. Auto-Applied Detection

JobSnap automatically detects when you've submitted an application and moves the job status from "saved" to "applied".

**Detection methods:**
| Method | What it checks |
|--------|---------------|
| **URL patterns** | Detects `/thanks`, `/confirmation`, `/applied`, `/success` in the URL |
| **Page text** | Scans for "application sent", "thank you for applying", "application submitted" |
| **LinkedIn modal** | Watches for the "Application Sent" modal via MutationObserver |
| **Generic modals** | Checks any `[role="dialog"]` for success text patterns |

**Smart matching:**
- If the thank-you page URL differs from the JD URL (common on external ATS), it finds the most recently saved job on that domain and marks it as applied
- Auto-sets `appliedAt` timestamp
- Shows toast: "Applied! [title] @ [company]"

---

### 5. Deadline Tracking & Reminders

**Core idea:** The LLM extracts closing/deadline dates. The extension reminds you before they expire.

**Closing Date Extraction:**
- LLM prompt looks for: "closing date", "deadline", "apply by", "last date", "expires"
- Stored as `closingDate` in YYYY-MM-DD format

**Chrome Notifications:**
- **7 days before deadline** → "7 Days Left — [title] at [company]"
- **24 hours before deadline** → "Deadline Tomorrow! Apply now!"
- Only for jobs with status = "saved" (applied jobs don't need reminders)
- Click notification → opens the original listing URL
- Checks every hour via `chrome.alarms` API
- Tracks which reminders have been sent to avoid duplicates

**Badge Count:**
- Extension icon shows red badge with count of jobs expiring within 7 days
- Clears when no jobs are expiring

**Dashboard color coding:**
| Days left | Color | Visual |
|-----------|-------|--------|
| 0-1 days | Red | Urgent text + red border on card |
| 2-3 days | Orange | Warning text + red left border |
| 4-7 days | Yellow | Caution text |
| 7+ days | Gray | Normal |
| Expired | Dark gray | Dimmed |

**Sort by Deadline:** Toggle in dashboard to put urgent jobs on top.

---

### 6. Dashboard (Side Panel)

Full job management dashboard accessible via "Open Dashboard" button in popup.

**List View:**
- Stats bar: count per status (saved / applied / interview / rejected / offer)
- Search: full-text search across title, company, description
- Status filters: click to filter by any status
- Sort: by recent or by deadline
- Job cards: title, company, location, salary, deadline countdown, status badge
- Color-coded deadline urgency

**Detail View (click a job):**
- Full job title, company, location, salary, remote/on-site, job type
- Deadline card with countdown
- Status buttons: click to change (saved → applied → interview → etc.)
- Resume filename (if captured)
- Notes: free-text field
- Dates: captured, applied, posted
- Requirements: bullet-point list
- Full job description: complete JD text
- Link: open original listing
- Delete: remove the job

---

## Features (To Build)

### 7. Job Market Insights (Premium)

**Core idea:** Analyze 20-50 saved JDs to surface patterns in your job search.

**What it shows:**
1. **Top 5 Skills** — most frequently mentioned skills across your saved jobs
2. **Experience Buckets** — 0-2 yrs, 2-5 yrs, 5-10 yrs, 10-15 yrs, 15+ yrs distribution
3. **Location Breakdown** — top cities/regions you're looking at
4. **Salary Ranges** — 5 buckets based on listed compensation
5. **Work Arrangement** — remote vs hybrid vs on-site ratio

**How it works:**
- "Generate Insights" button in dashboard
- Sends batch of JD descriptions to Gemini Flash
- Single LLM call with concatenated/summarized JDs
- Token cost: ~50 JDs x ~2000 tokens = ~100K tokens ≈ $0.015 per analysis

### 8. Interview Auditor (Premium)

**Core idea:** Compare saved JD + your resume filename to generate interview prep.

**What it generates:**
1. Top 3 "hidden" requirements (things implied but not stated)
2. 3 tailored interview questions they'll likely ask
3. A follow-up email template

**When it triggers:**
- User clicks "Get Interview Intel" on a saved job
- Or auto-offered when status changes to "interview"

### Paywall Strategy
- **Free tier:** unlimited saves, dashboard, reminders, search, resume tracking, auto-applied detection — all local
- **Premium:** Insights + Interview Auditor — the LLM batch analysis calls
- Monetization gate: basic capture is free, intelligence is premium

---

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
- **LLM API** → Gemini 2.5 Flash (primary). Haiku or GPT as alternatives.
- **API key** → user provides their own key, stored in `chrome.storage.local`
- **Storage** → IndexedDB locally, zero cloud dependency

---

## Supported Job Sites (content script auto-loads)

LinkedIn, Indeed, Greenhouse, Lever, Workday, Glassdoor, Seek, SmartRecruiters, Jobvite, iCIMS, ApplyToJob, Recruitee.

Plus **any website** via the manual "Save This Job" button (uses `chrome.scripting.executeScript`).
