import React, { useEffect, useState } from 'react';

export default function Popup() {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hasApiKey, setHasApiKey] = useState(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null);

  useEffect(() => {
    // Check API key and load recent jobs
    Promise.all([
      chrome.runtime.sendMessage({ type: 'GET_API_KEY', payload: {} }),
      chrome.runtime.sendMessage({ type: 'GET_RECENT', payload: { limit: 5 } }),
    ])
      .then(([keyRes, jobsRes]) => {
        setHasApiKey(keyRes.payload.hasKey);
        if (jobsRes.type === 'JOBS_RESULT') {
          setJobs(jobsRes.payload.jobs);
        }
      })
      .catch((err) => console.warn('[JobSnap]', err))
      .finally(() => setLoading(false));
  }, []);

  async function saveApiKey() {
    if (!apiKeyInput.trim()) return;
    await chrome.runtime.sendMessage({
      type: 'SAVE_API_KEY',
      payload: { key: apiKeyInput.trim() },
    });
    setHasApiKey(true);
    setApiKeyInput('');
  }

  async function manualSave() {
    setSaving(true);
    setSaveStatus(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url) {
        setSaveStatus('No active tab');
        setSaving(false);
        return;
      }

      // Grab page text directly via scripting API — works on ANY site
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => document.body.innerText,
      });

      const pageText = results?.[0]?.result;
      if (!pageText || pageText.length < 50) {
        setSaveStatus('Could not read page');
        setSaving(false);
        return;
      }

      setSaveStatus('Extracting with AI...');

      const response = await chrome.runtime.sendMessage({
        type: 'EXTRACT_AND_SAVE',
        payload: {
          pageText,
          url: tab.url,
          trigger: 'manual_save',
        },
      });

      if (response.type === 'SAVE_CONFIRMED') {
        const jobsRes = await chrome.runtime.sendMessage({ type: 'GET_RECENT', payload: { limit: 5 } });
        if (jobsRes.type === 'JOBS_RESULT') setJobs(jobsRes.payload.jobs);
        setSaveStatus('Saved: ' + (response.payload.job.title || 'Job captured'));
        setTimeout(() => setSaveStatus(null), 3000);
      } else if (response.type === 'NOT_A_JOB') {
        setSaveStatus('Not a job listing');
      } else if (response.type === 'NO_API_KEY') {
        setSaveStatus('Set your API key first');
      } else if (response.type === 'DUPLICATE_FOUND') {
        setSaveStatus('Already saved');
      } else {
        setSaveStatus('Error: ' + (response.payload?.error || 'Unknown'));
      }
    } catch (err) {
      setSaveStatus('Error: ' + err.message);
    } finally {
      setSaving(false);
    }
  }

  function timeAgo(iso) {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  }

  return (
    <div className="w-[360px] bg-[#1a1a2e] text-white min-h-[200px]">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-700">
        <span className="text-lg font-bold text-[#e94560]">JobSnap</span>
        <button
          onClick={manualSave}
          disabled={saving || !hasApiKey}
          className="text-xs bg-[#e94560] hover:bg-[#c73e54] disabled:bg-gray-600 px-3 py-1.5 rounded-md transition-colors"
        >
          {saving ? 'Saving...' : 'Save This Job'}
        </button>
      </div>

      {/* Status message */}
      {saveStatus && (
        <div className="px-4 py-1.5 bg-[#16213e] text-xs text-center text-gray-300">
          {saveStatus}
        </div>
      )}

      {/* API Key setup */}
      {hasApiKey === false && (
        <div className="px-4 py-3 border-b border-gray-700 bg-[#16213e]">
          <p className="text-xs text-gray-300 mb-2">Enter your Gemini API key to get started:</p>
          <div className="flex gap-2">
            <input
              type="password"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="AIza..."
              className="flex-1 text-xs bg-[#1a1a2e] border border-gray-600 rounded px-2 py-1.5 text-white placeholder-gray-500 focus:outline-none focus:border-[#e94560]"
            />
            <button
              onClick={saveApiKey}
              className="text-xs bg-[#4ecca3] hover:bg-[#3db890] px-3 py-1.5 rounded transition-colors text-black font-medium"
            >
              Save
            </button>
          </div>
        </div>
      )}

      {/* Job list */}
      <div className="px-4 py-2">
        {loading && (
          <p className="text-gray-400 text-sm py-4 text-center">Loading...</p>
        )}
        {!loading && jobs.length === 0 && (
          <div className="py-6 text-center">
            <p className="text-gray-400 text-sm">No jobs captured yet.</p>
            <p className="text-gray-500 text-xs mt-1">
              Browse a job listing and click "Save This Job"
            </p>
          </div>
        )}
        {!loading &&
          jobs.map((job) => (
            <div key={job.id} className="py-2 border-b border-gray-800 last:border-0">
              <div className="text-sm font-medium truncate">
                {job.title || 'Untitled'}
              </div>
              <div className="flex items-center justify-between mt-0.5">
                <span className="text-xs text-gray-400 truncate">
                  {job.company || 'Unknown company'}
                  {job.location ? ` \u00B7 ${job.location}` : ''}
                </span>
                <span className="text-xs text-gray-500 whitespace-nowrap ml-2">
                  {timeAgo(job.capturedAt)}
                </span>
              </div>
              {job.salary && (
                <div className="text-xs text-[#4ecca3] mt-0.5">{job.salary}</div>
              )}
            </div>
          ))}
      </div>

      {/* Footer */}
      <div className="px-4 py-2 border-t border-gray-700">
        {jobs.length > 0 && (
          <p className="text-xs text-gray-500 text-center mb-2">
            {jobs.length} recent capture{jobs.length !== 1 ? 's' : ''}
          </p>
        )}
        <button
          onClick={() => chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT })}
          className="w-full text-xs bg-[#16213e] hover:bg-[#1f2b47] border border-gray-700 px-3 py-2 rounded-md transition-colors text-gray-300"
        >
          Open Dashboard
        </button>
      </div>
    </div>
  );
}
