# JobSnap Marketing Agent — Technical Spec

A focused, automated weekly marketing agent for JobSnap. Runs once a week, scans the internet for opportunities, generates ready-to-post content, and writes a report. You spend 30 min/week executing instead of 5 hours thinking.

---

## Why This Exists

Marketing for a solo dev is painful. The work is repetitive and predictable:
- Find Reddit threads where people complain about losing job listings
- Write helpful replies (mention JobSnap only when natural)
- Write Twitter posts rotating through value props
- Check Chrome Web Store reviews for feedback and bugs
- Track install growth week over week

An agent can do all of this. You just review the output and click post.

### What the agent does
- All the thinking, writing, research, and drafting you hate
- Scans Reddit, Twitter, and Chrome Web Store automatically
- Generates ready-to-post content in your voice
- Tracks state so it doesn't repeat itself week to week
- Flags anything that needs your human judgment

### What you still do
- Copy-paste posts (authenticity matters — post from your account)
- Record one 30-sec screen recording per week (agent can write the script)
- Reply to Reddit threads in your own voice (agent gives you drafts)
- Make budget decisions on paid ads
- Vet partnership opportunities the agent surfaces

---

## Architecture

**Stack:** TypeScript + Anthropic SDK (`@anthropic-ai/sdk`) with a tool-use agent loop.

**No frameworks.** No LangChain, no Mastra, no extra abstractions. Just the SDK + a while loop that handles `tool_use` blocks until the model returns `end_turn`.

**Model:** `claude-sonnet-4-6` (claude-sonnet-4-6) — fast, cheap, good at writing.

**Runtime:** Bun or tsx — run TypeScript directly, no build step.

**Single entrypoint:** `npm run agent` runs the full weekly cycle and writes a report to `reports/week-{ISO_WEEK}.md`.

---

## Project Structure

```
marketing-agent/
├── src/
│   ├── index.ts              # CLI entrypoint — loads env, kicks off agent
│   ├── agent.ts              # Main agent loop (tool-use while loop)
│   ├── tools/
│   │   ├── index.ts          # Tool registry, definitions, and dispatcher
│   │   ├── reddit.ts         # Reddit search via public JSON API
│   │   ├── twitter.ts        # Twitter search via Nitter scrape
│   │   ├── cws.ts            # Chrome Web Store reviews + install count
│   │   └── writeReport.ts    # Writes the final markdown report + updates state
│   └── prompts/
│       └── system.ts         # System prompt — loads MARKETING.md from repo
├── reports/                  # Generated weekly reports (git-tracked)
│   └── .gitkeep
├── state/
│   └── last-run.json         # Tracks what we've already seen (dedup across weeks)
├── package.json
├── tsconfig.json
├── .env.example              # ANTHROPIC_API_KEY, CWS_EXTENSION_ID
└── README.md
```

---

## Agent Loop

The agent runs autonomously for the full cycle in one invocation. Max **15 iterations** as a safety cap.

```
while (response.stop_reason !== "end_turn" && iterations < 15) {
    // Extract tool_use blocks from response
    // Execute each tool call
    // Feed results back to the model
    // Model decides what to do next
}
```

### Execution order (the model decides, but this is the expected flow):

1. **Reddit scan** — call `search_reddit` across 4 subreddits, pick top 5 most relevant threads where someone is genuinely complaining about a problem JobSnap solves
2. **Draft Reddit replies** — for each picked thread, call `write_draft` with a reply written in a helpful, non-spammy voice. Mention JobSnap only if natural.
3. **Twitter scan** — call `search_twitter` for default queries, pick top 3 relevant tweets
4. **Generate Twitter posts** — create 3 original posts based on the marketing plan's value props. Rotate angles each week (check `state/last-run.json` to avoid repeating).
5. **CWS check** — call `fetch_cws_reviews`, summarize sentiment, flag bugs/feature requests
6. **Write report** — call `write_report` with all sections assembled

---

## Tool Definitions

### 1. `search_reddit`

Searches Reddit via public JSON API — no auth needed.

```typescript
// Input
{
  subreddit: string,    // "jobs" | "cscareerquestions" | "recruitinghell" | "resumes"
  query: string,        // search query
  time_filter: string,  // "week" | "month"
  limit: number         // max results (default 10)
}

// Implementation
// GET https://www.reddit.com/r/{subreddit}/search.json?q={query}&t={time_filter}&limit={limit}&restrict_sr=1
// Parse JSON response, extract: title, url, selftext (snippet), num_comments, score, created_utc

// Output
{
  posts: [
    {
      title: string,
      url: string,
      body_snippet: string,    // first 300 chars of selftext
      comment_count: number,
      upvotes: number,
      age_hours: number,
      subreddit: string
    }
  ]
}
```

**Default queries to rotate:**
- "lost job listing"
- "job application tracker"
- "can't find job I applied to"
- "keeping track of applications"
- "job listing disappeared"
- "job search organization"
- "too many applications"

### 2. `search_twitter`

Searches Twitter via Nitter RSS/scraping — no API key needed.

```typescript
// Input
{
  query: string,        // search query
  max_results: number   // default 10
}

// Implementation
// Scrape https://nitter.net/search?q={query}&f=tweets
// Parse HTML for tweet text, author, date, engagement
// Fallback: use a different Nitter instance if primary is down

// Output
{
  tweets: [
    {
      author: string,
      text: string,
      url: string,
      date: string,
      likes: number,
      retweets: number
    }
  ]
}
```

**Default queries:**
- "lost job listing"
- "job tracker extension"
- "applied to so many jobs cant remember"
- "job listing expired"
- "job search chrome extension"

### 3. `fetch_cws_reviews`

Scrapes Chrome Web Store page for install count, rating, and reviews.

```typescript
// Input
{
  extension_id: string  // from .env (CWS_EXTENSION_ID)
}

// Implementation
// Fetch https://chromewebstore.google.com/detail/{extension_id}
// Parse: install count, average rating, review count
// Fetch review section for recent reviews
// Diff against state/last-run.json to identify new reviews since last run

// Output
{
  installs: number,
  rating: number,
  review_count: number,
  installs_delta: number,       // change since last run
  review_count_delta: number,
  new_reviews: [
    {
      author: string,
      rating: number,
      text: string,
      date: string
    }
  ]
}
```

### 4. `write_draft`

Saves a content draft to be included in the final report.

```typescript
// Input
{
  channel: "reddit_reply" | "reddit_post" | "twitter_post" | "twitter_reply",
  content: string,       // the actual draft text
  context: string        // why this was written (thread URL, value prop angle, etc.)
}

// Implementation
// Appends to an in-memory drafts array (not persisted until write_report)
// Returns confirmation

// Output
{
  saved: true,
  draft_count: number    // total drafts so far
}
```

### 5. `write_report`

Writes the final markdown report and updates state.

```typescript
// Input
{
  summary: string,              // agent's summary of the week
  needs_judgment: string[],     // things the agent wasn't sure about
}

// Implementation
// 1. Assembles all drafts from write_draft calls
// 2. Combines with CWS data
// 3. Writes to reports/week-{ISO_WEEK}.md
// 4. Updates state/last-run.json with:
//    - last_run_date
//    - last_install_count, last_review_count
//    - twitter_angles_used (to avoid repetition)
//    - reddit_threads_replied (URLs, to avoid re-targeting)

// Output
{
  report_path: string,
  state_updated: true
}
```

---

## System Prompt

The system prompt loads `MARKETING.md` from the JobSnap repo and injects it verbatim. Structure:

```typescript
// src/prompts/system.ts
import { readFileSync } from 'fs';
import { resolve } from 'path';

const marketingPlan = readFileSync(
  resolve(__dirname, '../../../MARKETING.md'),  // path relative to marketing-agent/src/prompts/
  'utf-8'
);

export const SYSTEM_PROMPT = `
You are JobSnap's marketing agent. You run once a week to scan the internet
for opportunities, generate ready-to-post content, and write a report for
the founder.

## Your personality
- Helpful, not salesy. You genuinely want to help job seekers.
- You write like a real person, not a brand account.
- You NEVER sound like a bot or a corporate marketing team.
- If mentioning JobSnap in a Reddit reply, it should feel like a friend
  recommending something — not an ad. Most replies should just be helpful
  without mentioning JobSnap at all.

## Rules
- Free tier is the hook. Never push premium in community posts.
- Don't be spammy. Quality over quantity. 5 great replies > 20 generic ones.
- Rotate Twitter angles each week — check last-run state to avoid repeating.
- Flag anything you're unsure about in the "Needs your judgment" section.
- All failures should be logged in the report, never crash the agent.

## MARKETING PLAN — your source of truth

${marketingPlan}
`;
```

---

## Agent Loop Implementation

```typescript
// src/agent.ts
import Anthropic from '@anthropic-ai/sdk';
import { SYSTEM_PROMPT } from './prompts/system';
import { toolDefinitions, dispatchTool } from './tools';

const MAX_ITERATIONS = 15;

export async function runAgent() {
  const client = new Anthropic();
  const messages: Anthropic.MessageParam[] = [];

  // Initial user message kicks off the cycle
  messages.push({
    role: 'user',
    content: `Run the full weekly marketing cycle for JobSnap. Today is ${new Date().toISOString().split('T')[0]}.
    
Scan Reddit and Twitter for relevant conversations, check Chrome Web Store
for new reviews and install numbers, generate content drafts, and write the
weekly report. Go.`
  });

  let iterations = 0;

  while (iterations < MAX_ITERATIONS) {
    iterations++;

    const response = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      tools: toolDefinitions,
      messages,
    });

    // Add assistant response to conversation
    messages.push({ role: 'assistant', content: response.content });

    // If the model is done, exit
    if (response.stop_reason === 'end_turn') {
      console.log(`Agent finished in ${iterations} iterations.`);
      break;
    }

    // Process tool calls
    if (response.stop_reason === 'tool_use') {
      const toolResults: Anthropic.ToolResultBlockParam[] = [];

      for (const block of response.content) {
        if (block.type === 'tool_use') {
          console.log(`Calling tool: ${block.name}`);
          try {
            const result = await dispatchTool(block.name, block.input);
            toolResults.push({
              type: 'tool_result',
              tool_use_id: block.id,
              content: JSON.stringify(result),
            });
          } catch (err) {
            toolResults.push({
              type: 'tool_result',
              tool_use_id: block.id,
              content: `Error: ${err instanceof Error ? err.message : String(err)}`,
              is_error: true,
            });
          }
        }
      }

      messages.push({ role: 'user', content: toolResults });
    }
  }

  if (iterations >= MAX_ITERATIONS) {
    console.warn('Agent hit max iterations safety cap.');
  }
}
```

---

## Report Format

```markdown
# JobSnap Marketing Agent — Week {N} ({Mon DD} - {Mon DD}, {YYYY})

## This week's numbers
- Installs: X (+Y from last week)
- Rating: X.X (Y reviews, +Z new)

## New CWS reviews
[Summarized, with any bugs/feature requests flagged]

## Reddit threads to reply to (5)
For each:
- **Thread:** [title](url) — r/subreddit — X upvotes, Y comments
- **Why relevant:** [one line explanation]
- **Draft reply:**
\```
[ready to copy-paste reply]
\```

## Twitter posts to publish (3)
\```
[post 1 — copy-paste ready]
\```
Angle: [which value prop this targets]

\```
[post 2]
\```
Angle: [...]

\```
[post 3]
\```
Angle: [...]

## Trending Twitter conversations (3)
For each:
- **Tweet:** [text] by @author
- **Draft reply:**
\```
[reply]
\```

## Needs your judgment
- [Anything the agent wasn't sure about]
- [E.g., "Found a career coach with 50K followers — worth reaching out?"]
- [E.g., "This Reddit thread is about a competitor — should we engage?"]
```

---

## State Management

`state/last-run.json` tracks what we've already seen to avoid repetition:

```json
{
  "last_run_date": "2026-04-12",
  "last_install_count": 142,
  "last_review_count": 12,
  "last_rating": 4.6,
  "twitter_angles_used": [
    "jd_disappears",
    "resume_tracking",
    "deadline_reminders"
  ],
  "reddit_threads_seen": [
    "https://reddit.com/r/jobs/comments/abc123",
    "https://reddit.com/r/cscareerquestions/comments/def456"
  ]
}
```

---

## Environment Variables

```env
# .env.example
ANTHROPIC_API_KEY=sk-ant-...
CWS_EXTENSION_ID=your-extension-id-from-chrome-web-store
```

---

## Package Setup

```json
{
  "name": "jobsnap-marketing-agent",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "agent": "tsx src/index.ts",
    "dry-run": "DRY_RUN=1 tsx src/index.ts"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "^0.39.0",
    "zod": "^3.24.0",
    "dotenv": "^16.5.0"
  },
  "devDependencies": {
    "tsx": "^4.19.0",
    "typescript": "^5.7.0",
    "@types/node": "^22.0.0"
  }
}
```

---

## Constraints & Error Handling

- **Max 15 iterations** — safety cap on the agent loop
- **All API calls wrapped in try/catch** — failures get logged in the report, never crash the agent
- **Use zod for tool input validation** — malformed inputs get caught early
- **Rate limiting** — Reddit JSON API has no auth but has rate limits. Add 2-second delay between requests.
- **Nitter fallback** — Nitter instances go down frequently. Try 3 instances before giving up.
- **Idempotent** — running twice in the same week overwrites the same report file, doesn't create duplicates
- **Dry run mode** — `npm run dry-run` runs the agent but doesn't write files. Prints report to stdout.

---

## Future Enhancements (not now)

- Schedule via cron or GitHub Actions (run every Monday 9 AM)
- Slack/Discord notification when report is ready
- Auto-post tweets via Twitter API (when you get API access)
- LinkedIn post generation
- Blog post drafting (SEO content)
- Competitor monitoring (track other job tracker extensions)
