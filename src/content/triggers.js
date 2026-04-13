import { LOG_PREFIX } from '../utils/constants.js';

// Platform-specific selectors — trusted, bind without text checks
const PLATFORM_SELECTORS = [
  // LinkedIn
  '.jobs-apply-button',
  '.jobs-apply-button--top-card',
  '[data-control-name="jobdetails_topcard_inapply"]',
  // Indeed
  '#indeedApplyButton',
  '.indeed-apply-button',
  '[data-indeed-apply-button]',
  '#applyButtonLinkContainer a',
  'button[id*="indeedApply"]',
  // Greenhouse
  '#submit_app',
  '#submit-app',
  'a.postings-btn',
  // Lever
  '.posting-btn-submit',
  // Workday
  'button[data-automation-id*="apply" i]',
  '[data-automation-id="applyButton"]',
  '[data-automation-id="bottom-apply-button"]',
  // Glassdoor
  'button[data-test="applyButton"]',
  // SmartRecruiters
  'button.js-apply-btn',
  'a.apply-btn',
  // Generic ATS classes (specific enough to trust)
  'button.apply-button',
  'a.apply-button',
  '.btn-apply',
  '#apply-button',
];

// Generic selectors — broader, require text verification
const GENERIC_SELECTORS = [
  'button[aria-label*="Apply" i]',
  'a[aria-label*="Apply" i]',
  'button[data-control-name*="apply"]',
  'a[href*="apply"]',
  'input[type="submit"]',
  'button[type="submit"]',
];

// Patterns that indicate a "thank you" / application submitted page
const SUCCESS_URL_PATTERNS = [
  /\/thanks/i, /\/thank-you/i, /\/confirmation/i,
  /\/applied/i, /\/success/i, /\/complete/i,
  /submissionConfirmation/i, /applicationSubmitted/i,
];

const SUCCESS_TEXT_PATTERNS = [
  /application.{0,20}(sent|submitted|received|complete|confirmed)/i,
  /thank you for (applying|your application|your interest|your submission)/i,
  /you.{0,10}(applied|submitted)/i,
  /application.{0,10}success/i,
  /your application has been/i,
  /we.{0,10}received your application/i,
  /application.{0,10}(is )?under review/i,
  /you have successfully applied/i,
];

export function attachTriggers(onTrigger, onResumeDetected, onAppliedDetected) {
  let firedForUrl = null; // Track which URL we fired for, not just a boolean
  const cleanups = [];

  function fire(triggerType) {
    const currentUrl = window.location.href;
    if (firedForUrl === currentUrl) return; // Already captured this URL
    firedForUrl = currentUrl;
    console.log(LOG_PREFIX, 'Trigger fired:', triggerType);
    onTrigger(triggerType);
  }

  function rearm() {
    firedForUrl = null;
  }

  // Auto-rearm when URL changes (LinkedIn split-pane navigation)
  let lastUrl = window.location.href;
  const urlChecker = setInterval(() => {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      firedForUrl = null; // Reset for new job listing
      console.log(LOG_PREFIX, 'URL changed, triggers rearmed');
    }
  }, 1000);
  cleanups.push(() => clearInterval(urlChecker));

  // --- Apply click (mousedown to capture before redirect) ---
  function attachClickListeners() {
    const APPLY_KEYWORDS = [
      'apply', 'submit application', 'submit your application',
      'submit candidacy', 'submit resume', 'submit cv',
      'i\'m interested', 'express interest',
    ];

    // Platform-specific selectors — bind directly, no text check needed
    for (const selector of PLATFORM_SELECTORS) {
      try {
        document.querySelectorAll(selector).forEach((btn) => {
          if (btn.__jobsnap_bound) return;
          btn.__jobsnap_bound = true;
          const handler = () => fire('apply_click');
          btn.addEventListener('mousedown', handler);
          cleanups.push(() => btn.removeEventListener('mousedown', handler));
        });
      } catch (e) {}
    }

    // Generic selectors — require text/aria-label to contain an apply keyword
    for (const selector of GENERIC_SELECTORS) {
      try {
        document.querySelectorAll(selector).forEach((btn) => {
          if (btn.__jobsnap_bound) return;
          const text = (btn.textContent || btn.value || '').replace(/\s+/g, ' ').toLowerCase();
          const aria = (btn.getAttribute('aria-label') || '').replace(/\s+/g, ' ').toLowerCase();
          const combined = text + ' ' + aria;
          if (!APPLY_KEYWORDS.some((kw) => combined.includes(kw))) return;
          btn.__jobsnap_bound = true;
          const handler = () => fire('apply_click');
          btn.addEventListener('mousedown', handler);
          cleanups.push(() => btn.removeEventListener('mousedown', handler));
        });
      } catch (e) {}
    }

    // Also match ANY button/link with apply-related text
    // Uses regex for flexible matching — catches "Apply for this role", "Apply now",
    // "Submit application", "Quick apply", "Join our team", etc.
    const APPLY_TEXT_REGEX = new RegExp([
      /^(easy |quick |one[- ]click |save and )?apply\b/.source,        // apply, easy apply, quick apply, apply now, apply for this role/job/position
      /^submit (your )?(application|candidacy|resume|cv)\b/.source,    // submit application, submit candidacy, submit resume
      /^continue (to |your )?(apply|application)/.source,              // continue to apply, continue application
      /^start (your )?(application|applying)/.source,                  // start application
      /^(i'm interested|express interest)$/.source,                    // interest-based
      /^(join (our |the )?(team|company)|join us)$/.source,            // join our team, join us
      /^request referral$/.source,                                     // linkedin referral
      /^apply (online|here|today|via)/.source,                         // apply online, apply here, apply today
    ].join('|'), 'i');
    document.querySelectorAll('button, a[role="button"], a.btn, a.button, input[type="submit"], input[type="button"], [role="button"], div[class*="apply" i], span[class*="apply" i]').forEach((btn) => {
      if (btn.__jobsnap_bound) return;
      // Normalize whitespace — LinkedIn buttons have nested spans with newlines
      const text = (btn.textContent || btn.value || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const ariaLabel = (btn.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (APPLY_TEXT_REGEX.test(text) || APPLY_TEXT_REGEX.test(ariaLabel)) {
        btn.__jobsnap_bound = true;
        console.log(LOG_PREFIX, 'Bound apply button:', (btn.textContent || btn.value || '').trim());
        const handler = () => fire('apply_click');
        btn.addEventListener('mousedown', handler);
        cleanups.push(() => btn.removeEventListener('mousedown', handler));
      }
    });
  }

  attachClickListeners();

  const applyObserver = new MutationObserver(() => {
    attachClickListeners();
    watchForFileInputs();
    // Only check for success state after an apply click has happened
    if (firedForUrl) checkForSuccessState();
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

  // Don't auto-check on page load — causes false positives on LinkedIn
  // where "Applied" text appears next to previously applied jobs.

  function cleanup() {
    for (const fn of cleanups) fn();
    cleanups.length = 0;
  }

  return { cleanup, rearm };
}
