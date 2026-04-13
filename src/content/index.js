import { attachTriggers } from './triggers.js';
import { showToast } from './toast.js';
import { LOG_PREFIX } from '../utils/constants.js';

// Guard against double-injection (manifest match + popup injection)
// Version tag ensures new builds always run even if old script set the flag
const JOBSNAP_VERSION = 2;
if (window.__jobsnap_loaded !== JOBSNAP_VERSION) {
window.__jobsnap_loaded = JOBSNAP_VERSION;

console.log(LOG_PREFIX, 'Content script loaded on:', window.location.href);

let lastCapturedUrl = null;
let pendingResumeFilename = null;
let appliedDetected = false;

// --- Main capture function (staging approach) ---
async function captureJob(triggerType) {
  const currentUrl = window.location.href;

  if (currentUrl === lastCapturedUrl && triggerType !== 'resume_upload') {
    console.log(LOG_PREFIX, 'Already captured this URL, skipping');
    return;
  }

  try {
    const dupCheck = await chrome.runtime.sendMessage({
      type: 'CHECK_DUPLICATE',
      payload: { url: currentUrl },
    });

    if (dupCheck.type === 'DUPLICATE_FOUND') {
      console.log(LOG_PREFIX, 'Duplicate detected, skipping capture');
      lastCapturedUrl = currentUrl;

      if (pendingResumeFilename) {
        await chrome.runtime.sendMessage({
          type: 'UPDATE_JOB_BY_URL',
          payload: { url: currentUrl, fields: { resumeFilename: pendingResumeFilename } },
        });
        console.log(LOG_PREFIX, 'Resume attached to existing job:', pendingResumeFilename);
        showToast('Resume linked', pendingResumeFilename);
        pendingResumeFilename = null;
      }
      return;
    }

    // STAGE 1: Grab page text instantly and send to background for async processing
    const pageText = document.body.innerText || '';
    console.log(LOG_PREFIX, 'Staging page text (' + pageText.length + ' chars)');

    // Show immediate feedback
    showToast('Capturing...', 'Extracting job details');
    lastCapturedUrl = currentUrl;

    const payload = {
      pageText,
      url: currentUrl,
      trigger: triggerType,
    };

    if (pendingResumeFilename) {
      payload.resumeFilename = pendingResumeFilename;
      pendingResumeFilename = null;
    }

    // Fire and forget — don't await the LLM call
    chrome.runtime.sendMessage({
      type: 'EXTRACT_AND_SAVE',
      payload,
    }).then((response) => {
      if (response.type === 'SAVE_CONFIRMED') {
        const job = response.payload.job;
        const prefix = job.status === 'applied' ? 'Applied!' : 'Saved';
        showToast(prefix + ' ' + (job.title || ''), job.company);
      } else if (response.type === 'NOT_A_JOB') {
        lastCapturedUrl = null; // Allow retry
        console.log(LOG_PREFIX, 'LLM says this is not a job listing');
      } else if (response.type === 'NO_API_KEY') {
        lastCapturedUrl = null;
        showToast('Setup needed', 'Add your API key in the popup');
      } else if (response.type === 'DUPLICATE_FOUND') {
        console.log(LOG_PREFIX, 'Duplicate caught at save time');
      } else if (response.type === 'ERROR') {
        lastCapturedUrl = null;
        console.warn(LOG_PREFIX, 'Capture error:', response.payload.error);
      }
    }).catch((err) => {
      lastCapturedUrl = null;
      console.warn(LOG_PREFIX, 'Capture failed:', err);
    });

  } catch (err) {
    console.warn(LOG_PREFIX, 'Capture failed:', err);
  }
}

// --- Resume upload handler ---
function onResumeDetected(filename) {
  pendingResumeFilename = filename;
  console.log(LOG_PREFIX, 'Resume filename stored:', filename);

  const currentUrl = window.location.href;
  chrome.runtime.sendMessage({
    type: 'UPDATE_JOB_BY_URL',
    payload: { url: currentUrl, fields: { resumeFilename: filename } },
  }).then((res) => {
    if (res.type === 'JOB_UPDATED') {
      console.log(LOG_PREFIX, 'Resume attached to existing job');
      showToast('Resume linked', filename);
    }
  }).catch(() => {});

  if (currentUrl !== lastCapturedUrl) {
    captureJob('resume_upload');
  }
}

// --- Auto-applied detection handler ---
function onAppliedDetected(source) {
  if (appliedDetected) return;
  appliedDetected = true;

  console.log(LOG_PREFIX, 'Application success detected via:', source);

  const currentUrl = window.location.href;

  chrome.runtime.sendMessage({
    type: 'MARK_APPLIED_BY_URL',
    payload: { url: currentUrl },
  }).then((res) => {
    if (res.type === 'JOB_UPDATED') {
      console.log(LOG_PREFIX, 'Job auto-marked as applied:', res.payload.job.title);
      showToast('Applied!', res.payload.job.title + ' @ ' + res.payload.job.company);
    } else if (res.type === 'NOT_FOUND') {
      chrome.runtime.sendMessage({
        type: 'MARK_RECENT_APPLIED',
        payload: { domain: new URL(currentUrl).hostname },
      }).then((res2) => {
        if (res2.type === 'JOB_UPDATED') {
          console.log(LOG_PREFIX, 'Most recent job on this domain marked as applied:', res2.payload.job.title);
          showToast('Applied!', res2.payload.job.title + ' @ ' + res2.payload.job.company);
        }
      }).catch(() => {});
    }
  }).catch(() => {});
}

// Attach all triggers — apply click detection + resume upload + success detection
const { rearm } = attachTriggers(captureJob, onResumeDetected, onAppliedDetected);

// Listen for manual save from popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'MANUAL_SAVE') {
    rearm();
    captureJob('manual_save');
    sendResponse({ type: 'OK' });
  }
  return true;
});

} // end guard against double-injection
