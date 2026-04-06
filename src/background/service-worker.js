import { init, put, getByUrl, getAll, get, update, del, search, getStats } from '../storage/index.js';
import { extractJobWithLLM } from '../utils/llm.js';
import { LOG_PREFIX } from '../utils/constants.js';

chrome.runtime.onInstalled.addListener(async () => {
  console.log(LOG_PREFIX, 'Extension installed');
  await init();
  // Set up deadline check alarm — runs every hour
  chrome.alarms.create('check-deadlines', { periodInMinutes: 60 });
  // Run immediately on install too
  checkDeadlines();
});

// Also set up alarm on startup (service worker can restart)
chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create('check-deadlines', { periodInMinutes: 60 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'check-deadlines') {
    checkDeadlines();
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse);
  return true;
});

async function getApiKey() {
  const result = await chrome.storage.local.get('gemini_api_key');
  return result.gemini_api_key || null;
}

function detectPlatform(url) {
  if (/linkedin\.com/i.test(url)) return 'linkedin';
  if (/indeed\.com/i.test(url)) return 'indeed';
  if (/greenhouse\.io/i.test(url)) return 'greenhouse';
  if (/lever\.co/i.test(url)) return 'lever';
  if (/workday/i.test(url)) return 'workday';
  if (/glassdoor/i.test(url)) return 'glassdoor';
  if (/seek\.com/i.test(url)) return 'seek';
  return 'other';
}

// --- Deadline reminders ---
async function checkDeadlines() {
  try {
    await init();
    const jobs = await getAll({ status: 'saved', limit: 500 });
    const now = new Date();
    let urgentCount = 0;

    for (const job of jobs) {
      if (!job.closingDate) continue;

      const deadline = new Date(job.closingDate + 'T23:59:59');
      const daysLeft = Math.ceil((deadline - now) / (1000 * 60 * 60 * 24));

      if (daysLeft < 0) continue; // already passed

      // Check if we already sent this reminder
      const remindersKey = `reminder_${job.id}`;
      const sent = (await chrome.storage.local.get(remindersKey))[remindersKey] || {};

      if (daysLeft <= 1 && !sent.day1) {
        // 24 hours or less
        await sendNotification(
          `urgent_${job.id}`,
          'Deadline Tomorrow!',
          `"${job.title}" at ${job.company} closes tomorrow. Apply now!`,
          job.url
        );
        await chrome.storage.local.set({ [remindersKey]: { ...sent, day1: true } });
        urgentCount++;
      } else if (daysLeft <= 7 && !sent.day7) {
        // 7 days or less
        await sendNotification(
          `week_${job.id}`,
          `${daysLeft} Days Left`,
          `"${job.title}" at ${job.company} closes in ${daysLeft} days.`,
          job.url
        );
        await chrome.storage.local.set({ [remindersKey]: { ...sent, day7: true } });
        urgentCount++;
      }
    }

    // Update badge with count of jobs expiring within 7 days
    const expiringJobs = jobs.filter((j) => {
      if (!j.closingDate) return false;
      const daysLeft = Math.ceil((new Date(j.closingDate + 'T23:59:59') - now) / (1000 * 60 * 60 * 24));
      return daysLeft >= 0 && daysLeft <= 7;
    });

    if (expiringJobs.length > 0) {
      chrome.action.setBadgeText({ text: String(expiringJobs.length) });
      chrome.action.setBadgeBackgroundColor({ color: '#e94560' });
    } else {
      chrome.action.setBadgeText({ text: '' });
    }

    console.log(LOG_PREFIX, 'Deadline check complete:', expiringJobs.length, 'expiring soon');
  } catch (err) {
    console.warn(LOG_PREFIX, 'Deadline check error:', err);
  }
}

async function sendNotification(id, title, message, url) {
  chrome.notifications.create(id, {
    type: 'basic',
    iconUrl: 'assets/icon-128.png',
    title,
    message,
    priority: 2,
  });
}

// Open job URL when notification is clicked
chrome.notifications.onClicked.addListener((notificationId) => {
  // Extract job ID from notification ID (format: "urgent_<jobId>" or "week_<jobId>")
  const jobId = notificationId.replace(/^(urgent_|week_)/, '');
  if (jobId) {
    init().then(() => get(jobId)).then((job) => {
      if (job?.url) chrome.tabs.create({ url: job.url });
    });
  }
});

async function handleMessage(message, sender) {
  try {
    await init();

    switch (message.type) {
      case 'EXTRACT_AND_SAVE': {
        const { pageText, url, trigger } = message.payload;

        const apiKey = await getApiKey();
        if (!apiKey) {
          return { type: 'NO_API_KEY' };
        }

        const existing = await getByUrl(url);
        if (existing) {
          return { type: 'DUPLICATE_FOUND', payload: { existingJob: existing } };
        }

        const result = await extractJobWithLLM(pageText, apiKey);

        if (!result.success) {
          return { type: 'ERROR', payload: { error: result.error } };
        }

        if (!result.data) {
          return { type: 'NOT_A_JOB' };
        }

        const extracted = result.data;

        const job = {
          id: crypto.randomUUID(),
          platform: detectPlatform(url),
          url,
          capturedAt: new Date().toISOString(),
          trigger,
          title: extracted.title || null,
          company: extracted.company || null,
          location: extracted.location || null,
          salary: extracted.salary || null,
          jobType: extracted.jobType || null,
          remote: extracted.remote ?? null,
          description: extracted.description || null,
          requirements: extracted.requirements || null,
          postedDate: extracted.postedDate || null,
          closingDate: extracted.closingDate || null,
          rawHTML: null,
          resumeFilename: message.payload.resumeFilename || null,
          status: 'saved',
          notes: '',
          appliedAt: null,
          followUpAt: null,
          screenshot: null,
        };

        const saved = await put(job);
        console.log(LOG_PREFIX, 'Job saved:', saved.title, '@', saved.company, 'deadline:', saved.closingDate);

        // Update badge and check deadlines after save
        checkDeadlines();

        return { type: 'SAVE_CONFIRMED', payload: { job: saved } };
      }

      case 'CHECK_DUPLICATE': {
        const existing = await getByUrl(message.payload.url);
        if (existing) {
          return { type: 'DUPLICATE_FOUND', payload: { existingJob: existing } };
        }
        return { type: 'NOT_DUPLICATE' };
      }

      case 'GET_RECENT': {
        const jobs = await getAll({ limit: message.payload.limit || 5, sortBy: 'capturedAt', sortOrder: 'desc' });
        return { type: 'JOBS_RESULT', payload: { jobs } };
      }

      case 'GET_ALL': {
        const jobs = await getAll(message.payload.filters || {});
        return { type: 'JOBS_RESULT', payload: { jobs } };
      }

      case 'GET_JOB': {
        const job = await get(message.payload.id);
        return { type: 'JOB_RESULT', payload: { job } };
      }

      case 'UPDATE_JOB': {
        const updated = await update(message.payload.id, message.payload.fields);
        // Re-check deadlines in case status changed from saved to applied
        checkDeadlines();
        return { type: 'JOB_UPDATED', payload: { job: updated } };
      }

      case 'DELETE_JOB': {
        // Clean up reminder tracking
        const remindersKey = `reminder_${message.payload.id}`;
        await chrome.storage.local.remove(remindersKey);
        await del(message.payload.id);
        checkDeadlines();
        return { type: 'JOB_DELETED', payload: { id: message.payload.id } };
      }

      case 'SEARCH_JOBS': {
        const jobs = await search(message.payload.query);
        return { type: 'JOBS_RESULT', payload: { jobs } };
      }

      case 'GET_STATS': {
        const stats = await getStats();
        return { type: 'STATS_RESULT', payload: { stats } };
      }

      case 'SAVE_API_KEY': {
        await chrome.storage.local.set({ gemini_api_key: message.payload.key });
        return { type: 'API_KEY_SAVED' };
      }

      case 'GET_API_KEY': {
        const key = await getApiKey();
        return { type: 'API_KEY_RESULT', payload: { hasKey: !!key } };
      }

      case 'UPDATE_JOB_BY_URL': {
        const { url, fields } = message.payload;
        const existing = await getByUrl(url);
        if (!existing) return { type: 'NOT_FOUND' };
        const updated = await update(existing.id, fields);
        return { type: 'JOB_UPDATED', payload: { job: updated } };
      }

      case 'MARK_APPLIED_BY_URL': {
        const existing = await getByUrl(message.payload.url);
        if (!existing) return { type: 'NOT_FOUND' };
        if (existing.status === 'applied') return { type: 'JOB_UPDATED', payload: { job: existing } };
        const updated = await update(existing.id, {
          status: 'applied',
          appliedAt: new Date().toISOString(),
        });
        console.log(LOG_PREFIX, 'Auto-marked as applied:', updated.title);
        checkDeadlines();
        return { type: 'JOB_UPDATED', payload: { job: updated } };
      }

      case 'MARK_RECENT_APPLIED': {
        // Find the most recently saved job from this domain
        const { domain } = message.payload;
        const allJobs = await getAll({ limit: 20, sortBy: 'capturedAt', sortOrder: 'desc' });
        const match = allJobs.find((j) => {
          if (j.status !== 'saved') return false;
          try { return new URL(j.url).hostname.includes(domain) || domain.includes(new URL(j.url).hostname); }
          catch { return false; }
        });
        if (!match) return { type: 'NOT_FOUND' };
        const updated = await update(match.id, {
          status: 'applied',
          appliedAt: new Date().toISOString(),
        });
        console.log(LOG_PREFIX, 'Auto-marked recent job as applied:', updated.title);
        checkDeadlines();
        return { type: 'JOB_UPDATED', payload: { job: updated } };
      }

      default:
        console.warn(LOG_PREFIX, 'Unknown message type:', message.type);
        return { type: 'ERROR', payload: { error: 'Unknown message type' } };
    }
  } catch (err) {
    console.warn(LOG_PREFIX, 'Message handler error:', err);
    return { type: 'ERROR', payload: { error: err.message } };
  }
}
