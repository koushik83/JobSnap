# Privacy Policy — JobSnap Chrome Extension

**Last updated:** April 13, 2026

## Overview

JobSnap is a Chrome extension that helps you save and organize job listings as you browse. Your privacy is important to us. This policy explains what data JobSnap collects, how it's used, and where it's stored.

## Data Collection

### What we collect
- **Job listing page text**: When you save a job (manually or via apply click), the visible text content of the webpage is temporarily sent to our server for AI-powered extraction of job details (title, company, salary, location, etc.).
- **Job data**: Extracted job information (title, company, location, salary, description, requirements, deadlines) is stored locally on your device.
- **Resume filenames**: If you upload a resume during a job application, the filename (not the file itself) is stored locally to help you track which resume you sent where.
- **Application status**: Your notes, status updates (saved, applied, interview, etc.), and timestamps are stored locally.

### What we do NOT collect
- We do NOT collect your name, email, or any personal identity information.
- We do NOT collect your resume file contents — only the filename.
- We do NOT collect your browsing history beyond the specific job pages you save.
- We do NOT use cookies or tracking pixels.
- We do NOT collect analytics or telemetry data.
- We do NOT sell, share, or transfer any data to third parties.

## Data Storage

All job data is stored **locally on your device** using your browser's IndexedDB storage. No job data is stored on our servers.

When you save a job, the visible page text is sent to our processing server for AI extraction. This text is processed in real-time and is **not stored on the server** after the extraction is complete.

## Third-Party Services

JobSnap uses Google Gemini (via a server-side proxy) to extract structured job data from page text. The page text sent for processing is subject to [Google's API Terms of Service](https://policies.google.com/terms) and [Google's Privacy Policy](https://policies.google.com/privacy). No personal information is included in these API calls — only the visible text content of job listing pages.

## Permissions Explained

| Permission | Why it's needed |
|-----------|----------------|
| `storage` | Store your API preferences and notification state locally |
| `sidePanel` | Display the job dashboard in Chrome's side panel |
| `alarms` | Check for approaching job application deadlines hourly |
| `activeTab` | Read page content when you click "Save This Job" manually |
| `scripting` | Inject the capture script on pages not in the default site list |
| `notifications` | Alert you when job application deadlines are approaching |
| Host permissions (job sites) | Automatically detect and capture jobs on supported job boards |

## Data Deletion

You can delete any saved job from the dashboard at any time. To remove all JobSnap data:
1. Right-click the JobSnap icon and select "Remove from Chrome"
2. Or go to `chrome://extensions/`, find JobSnap, and click "Remove"

Uninstalling the extension permanently deletes all stored data.

## Changes to This Policy

We may update this privacy policy from time to time. Changes will be reflected in the "Last updated" date at the top of this page.

## Contact

If you have questions about this privacy policy, please open an issue at our GitHub repository or contact us at the email listed on the Chrome Web Store listing.
