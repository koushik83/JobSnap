import { LOG_PREFIX } from '../utils/constants.js';

// Generic apply button selectors that work across job sites
const APPLY_SELECTORS = [
  'button[aria-label*="Apply" i]',
  'button[aria-label*="apply" i]',
  'a[aria-label*="Apply" i]',
  'button[data-control-name*="apply"]',
  '.jobs-apply-button',
  'a[href*="apply"]',
];

// Patterns that indicate a "thank you" / application submitted page
const SUCCESS_URL_PATTERNS = [
  /\/thanks/i, /\/thank-you/i, /\/confirmation/i,
  /\/applied/i, /\/success/i, /\/complete/i,
  /submissionConfirmation/i, /applicationSubmitted/i,
];

const SUCCESS_TEXT_PATTERNS = [
  /application.{0,20}(sent|submitted|received|complete)/i,
  /thank you for (applying|your application)/i,
  /you.{0,10}(applied|submitted)/i,
  /application.{0,10}success/i,
];

export function attachTriggers(onTrigger, onResumeDetected, onAppliedDetected) {
  let fired = false;
  const cleanups = [];

  function fire(triggerType) {
    if (fired) return;
    fired = true;
    console.log(LOG_PREFIX, 'Trigger fired:', triggerType);
    onTrigger(triggerType);
  }

  function rearm() {
    fired = false;
  }

  // --- Apply click (mousedown to capture before redirect) ---
  function attachClickListeners() {
    for (const selector of APPLY_SELECTORS) {
      try {
        const buttons = document.querySelectorAll(selector);
        buttons.forEach((btn) => {
          if (btn.__jobsnap_bound) return;
          const text = (btn.textContent || '').toLowerCase();
          if (!text.includes('apply') && !btn.getAttribute('aria-label')?.toLowerCase().includes('apply')) return;
          btn.__jobsnap_bound = true;
          const handler = () => fire('apply_click');
          btn.addEventListener('mousedown', handler);
          cleanups.push(() => btn.removeEventListener('mousedown', handler));
        });
      } catch (e) {
        // Some selectors may not be valid in all browsers
      }
    }
  }

  attachClickListeners();

  const applyObserver = new MutationObserver(() => {
    attachClickListeners();
    watchForFileInputs();
    checkForSuccessState();
  });
  applyObserver.observe(document.body, { childList: true, subtree: true });
  cleanups.push(() => applyObserver.disconnect());

  // --- Resume file upload detection ---
  function watchForFileInputs() {
    const fileInputs = document.querySelectorAll('input[type="file"]');
    fileInputs.forEach((input) => {
      if (input.__jobsnap_file_bound) return;
      input.__jobsnap_file_bound = true;
      const handler = (e) => {
        const files = e.target.files;
        if (files && files.length > 0) {
          const filename = files[0].name;
          console.log(LOG_PREFIX, 'Resume upload detected:', filename);
          onResumeDetected(filename);
        }
      };
      input.addEventListener('change', handler);
      cleanups.push(() => input.removeEventListener('change', handler));
    });
  }

  watchForFileInputs();

  // --- "Application Sent" / Thank You detection ---
  function checkForSuccessState() {
    // Check URL
    const url = window.location.href;
    for (const pattern of SUCCESS_URL_PATTERNS) {
      if (pattern.test(url)) {
        console.log(LOG_PREFIX, 'Success URL detected:', url);
        onAppliedDetected('success_url');
        return;
      }
    }

    // Check page text for success patterns
    const bodyText = document.body.innerText || '';
    // Only check first 2000 chars to avoid scanning entire page
    const topText = bodyText.substring(0, 2000);
    for (const pattern of SUCCESS_TEXT_PATTERNS) {
      if (pattern.test(topText)) {
        console.log(LOG_PREFIX, 'Success text detected on page');
        onAppliedDetected('success_text');
        return;
      }
    }

    // LinkedIn specific: "Application sent" modal
    const linkedInSent = document.querySelector(
      '.artdeco-modal [class*="application-sent"], ' +
      '.artdeco-modal [class*="applied"], ' +
      '[data-test-modal-id="applied-modal"]'
    );
    if (linkedInSent) {
      console.log(LOG_PREFIX, 'LinkedIn "Application Sent" modal detected');
      onAppliedDetected('linkedin_modal');
      return;
    }

    // Generic: look for visible "Application Sent" / "Thank you" text in modals/dialogs
    const modals = document.querySelectorAll('[role="dialog"], [role="alertdialog"], .modal, [class*="modal"]');
    for (const modal of modals) {
      const modalText = (modal.innerText || '').substring(0, 500);
      for (const pattern of SUCCESS_TEXT_PATTERNS) {
        if (pattern.test(modalText)) {
          console.log(LOG_PREFIX, 'Success modal detected');
          onAppliedDetected('success_modal');
          return;
        }
      }
    }
  }

  // Check on initial load too
  setTimeout(checkForSuccessState, 2000);

  function cleanup() {
    for (const fn of cleanups) fn();
    cleanups.length = 0;
  }

  return { cleanup, rearm };
}
