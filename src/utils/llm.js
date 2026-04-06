import { LOG_PREFIX } from './constants.js';

const EXTRACTION_PROMPT = `You are a job listing parser. Analyze the following webpage text and determine if it contains a job listing/description.

If this is an application form, login page, search results list without a selected job, or any non-job-listing page, respond with exactly: {"is_job_listing": false}

If this IS a job listing or job description page, extract the following and respond with JSON only (no markdown, no explanation):

{
  "is_job_listing": true,
  "title": "exact job title",
  "company": "company name",
  "location": "city, state/country",
  "salary": "salary range if shown, or null",
  "jobType": "Full-time, Part-time, Contract, or Internship, or null",
  "remote": true/false/null,
  "description": "the full job description text",
  "requirements": ["requirement 1", "requirement 2", ...] or null,
  "postedDate": "date if visible, or null",
  "closingDate": "application deadline/closing date in YYYY-MM-DD format, or null"
}

Rules:
- Return ONLY valid JSON, no other text
- Use null for any field you cannot find
- For description, include the complete text, not a summary
- For requirements, extract as an array of strings if they are listed, otherwise null
- remote should be true for Remote, false for On-site, null if unclear. Hybrid = false.
- For closingDate, look for phrases like "closing date", "deadline", "apply by", "last date", "expires". Convert to YYYY-MM-DD format. If no deadline is mentioned, use null.

PAGE TEXT:
`;

// Return { success, data, error }
export async function extractJobWithLLM(pageText, apiKey) {
  const trimmedText = pageText.substring(0, 10000);

  try {
    console.log(LOG_PREFIX, 'Calling Gemini Flash API...');

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: EXTRACTION_PROMPT + trimmedText }
              ]
            }
          ],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 4096,
            responseMimeType: 'application/json',
          }
        })
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      console.warn(LOG_PREFIX, 'Gemini API error:', response.status, errText);
      return { success: false, data: null, error: `API error ${response.status}: ${errText.substring(0, 200)}` };
    }

    const data = await response.json();
    console.log(LOG_PREFIX, 'Gemini raw response:', JSON.stringify(data).substring(0, 500));

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!text) {
      const blockReason = data.candidates?.[0]?.finishReason || data.promptFeedback?.blockReason || 'unknown';
      console.warn(LOG_PREFIX, 'Gemini returned empty. Reason:', blockReason);
      return { success: false, data: null, error: 'Empty response from Gemini: ' + blockReason };
    }

    console.log(LOG_PREFIX, 'Gemini text response:', text.substring(0, 300));

    const parsed = JSON.parse(text);

    if (!parsed.is_job_listing) {
      console.log(LOG_PREFIX, 'Gemini says this is not a job listing');
      return { success: true, data: null, error: null };
    }

    console.log(LOG_PREFIX, 'Gemini extracted:', parsed.title, '@', parsed.company);
    return { success: true, data: parsed, error: null };
  } catch (err) {
    console.warn(LOG_PREFIX, 'LLM extraction failed:', err);
    return { success: false, data: null, error: err.message };
  }
}
