import { LOG_PREFIX } from './constants.js';

// TODO: Replace with your deployed Cloudflare Worker URL
const PROXY_URL = 'https://jobsnap-proxy.koushik83.workers.dev/extract';

// Return { success, data, error }
export async function extractJobWithLLM(pageText) {
  const trimmedText = pageText.substring(0, 10000);

  try {
    console.log(LOG_PREFIX, 'Calling extraction proxy...');

    const response = await fetch(PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageText: trimmedText }),
    });

    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      const errMsg = result.error || `HTTP ${response.status}`;
      console.warn(LOG_PREFIX, 'Proxy error:', errMsg);
      return { success: false, data: null, error: errMsg };
    }

    const result = await response.json();

    if (!result.success) {
      console.warn(LOG_PREFIX, 'Proxy returned error:', result.error);
      return { success: false, data: null, error: result.error };
    }

    if (!result.data) {
      console.log(LOG_PREFIX, 'Proxy says this is not a job listing');
      return { success: true, data: null, error: null };
    }

    console.log(LOG_PREFIX, 'Extracted:', result.data.title, '@', result.data.company);
    return { success: true, data: result.data, error: null };
  } catch (err) {
    console.warn(LOG_PREFIX, 'LLM extraction failed:', err);
    return { success: false, data: null, error: err.message };
  }
}
