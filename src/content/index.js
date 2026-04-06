import { attachTriggers } from './triggers.js';
import { showToast } from './toast.js';
import { LOG_PREFIX } from '../utils/constants.js';

console.log(LOG_PREFIX, 'Content script loaded on:', window.location.href);

let lastCapturedUrl = null;
let pendingResumeFilename = null;
let appliedDetected = false;

// --- Main capture function ---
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

      // If we have a resume filename, attach it to the existing job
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

    const pageText = document.body.innerText || '';
    console.log(LOG_PREFIX, 'Sending page text to LLM (' + pageText.length + ' chars)');

    const payload = {
      pageText,
      url: currentUrl,
      trigger: triggerType,
    };

    // Attach resume filename if we have one
    if (pendingResumeFilename) {
      payload.resumeFilename = pendingResumeFilename;
      pendingResumeFilename = null;
    }

    const response = await chrome.runtime.sendMessage({
      type: 'EXTRACT_AND_SAVE',
      payload,
    });

    if (response.type === 'SAVE_CONFIRMED') {
      lastCapturedUrl = currentUrl;
      showToast(response.payload.job.title, response.payload.job.company);
    } else if (response.type === 'NOT_A_JOB') {
      console.log(LOG_PREFIX, 'LLM says this is not a job listing');
    } else if (response.type === 'NO_API_KEY') {
      console.warn(LOG_PREFIX, 'No API key set — open JobSnap popup to configure');
    } else if (response.type === 'DUPLICATE_FOUND') {
      lastCapturedUrl = currentUrl;
      console.log(LOG_PREFIX, 'Duplicate caught at save time');
    } else if (response.type === 'ERROR') {
      console.warn(LOG_PREFIX, 'Capture error:', response.payload.error);
    }
  } catch (err) {
    console.warn(LOG_PREFIX, 'Capture failed:', err);
  }
}

// --- Resume upload handler ---
function onResumeDetected(filename) {
  pendingResumeFilename = filename;
  console.log(LOG_PREFIX, 'Resume filename stored:', filename);

  // Also try to attach to an existing job for this URL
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

  // If job hasn't been captured yet, trigger a capture now
  if (currentUrl !== lastCapturedUrl) {
    captureJob('resume_upload');
  }
}

// --- Auto-applied detection handler ---
function onAppliedDetected(source) {
  if (appliedDetected) return;
  appliedDetected = true;

  console.log(LOG_PREFIX, 'Application success detected via:', source);

  // Try to mark the most recent job for this URL as "applied"
  const currentUrl = window.location.href;

  // First try exact URL match
  chrome.runtime.sendMessage({
    type: 'MARK_APPLIED_BY_URL',
    payload: { url: currentUrl },
  }).then((res) => {
    if (res.type === 'JOB_UPDATED') {
      console.log(LOG_PREFIX, 'Job auto-marked as applied:', res.payload.job.title);
      showToast('Applied!', res.payload.job.title + ' @ ' + res.payload.job.company);
    } else if (res.type === 'NOT_FOUND') {
      // The thank-you page URL is different from the JD URL
      // Try to mark the most recently saved job as applied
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

// Attach all triggers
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
