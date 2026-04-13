import React, { useEffect, useState } from 'react';

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const deadline = new Date(dateStr + 'T23:59:59');
  const now = new Date();
  return Math.ceil((deadline - now) / (1000 * 60 * 60 * 24));
}

function deadlineLabel(dateStr) {
  const days = daysUntil(dateStr);
  if (days === null) return null;
  if (days < 0) return 'Expired';
  if (days === 0) return 'Today!';
  if (days === 1) return 'Tomorrow!';
  return `${days} days left`;
}

function deadlineColor(dateStr) {
  const days = daysUntil(dateStr);
  if (days === null) return '';
  if (days < 0) return 'text-gray-600';
  if (days <= 1) return 'text-red-400';
  if (days <= 3) return 'text-orange-400';
  if (days <= 7) return 'text-yellow-400';
  return 'text-gray-400';
}

function NotesField({ value, onSave }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div>
      <label className="text-xs text-gray-500 block mb-1">Notes</label>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => { if (text !== value) onSave(text); }}
        placeholder="Add notes... e.g. recruiter contact, follow-up date"
        className="w-full bg-[#16213e] border border-gray-700 rounded-md p-2 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-[#e94560] min-h-[80px] resize-y"
      />
    </div>
  );
}

export default function App() {
  const [jobs, setJobs] = useState([]);
  const [selectedJob, setSelectedJob] = useState(null);
  const [stats, setStats] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState('capturedAt');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadJobs();
    loadStats();
  }, [statusFilter, sortBy]);

  async function loadJobs() {
    setLoading(true);
    const filters = { sortBy, sortOrder: 'desc' };
    if (statusFilter !== 'all') filters.status = statusFilter;
    const res = await chrome.runtime.sendMessage({ type: 'GET_ALL', payload: { filters } });
    if (res.type === 'JOBS_RESULT') {
      let jobList = res.payload.jobs;
      // Client-side sort by deadline if selected
      if (sortBy === 'closingDate') {
        jobList = [...jobList].sort((a, b) => {
          if (!a.closingDate && !b.closingDate) return 0;
          if (!a.closingDate) return 1;
          if (!b.closingDate) return -1;
          return a.closingDate.localeCompare(b.closingDate);
        });
      }
      setJobs(jobList);
    }
    setLoading(false);
  }

  async function loadStats() {
    const res = await chrome.runtime.sendMessage({ type: 'GET_STATS', payload: {} });
    if (res.type === 'STATS_RESULT') setStats(res.payload.stats);
  }

  async function searchJobs(query) {
    if (!query.trim()) return loadJobs();
    const res = await chrome.runtime.sendMessage({ type: 'SEARCH_JOBS', payload: { query } });
    if (res.type === 'JOBS_RESULT') {
      let results = res.payload.jobs;
      if (statusFilter !== 'all') {
        results = results.filter((j) => j.status === statusFilter);
      }
      setJobs(results);
    }
  }

  async function updateJob(id, fields) {
    const res = await chrome.runtime.sendMessage({ type: 'UPDATE_JOB', payload: { id, fields } });
    if (res.type === 'JOB_UPDATED') {
      setSelectedJob(res.payload.job);
      loadJobs();
      loadStats();
    }
  }

  async function deleteJob(id) {
    await chrome.runtime.sendMessage({ type: 'DELETE_JOB', payload: { id } });
    setSelectedJob(null);
    loadJobs();
    loadStats();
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

  const statuses = ['saved', 'applied', 'interview', 'rejected', 'offer'];
  const statusColors = {
    saved: 'bg-gray-600',
    applied: 'bg-blue-600',
    interview: 'bg-yellow-600',
    rejected: 'bg-red-600',
    offer: 'bg-green-600',
  };

  // --- Detail View ---
  if (selectedJob) {
    const dlLabel = deadlineLabel(selectedJob.closingDate);
    const dlColor = deadlineColor(selectedJob.closingDate);

    return (
      <div className="bg-[#1a1a2e] text-white min-h-screen">
        <div className="sticky top-0 bg-[#16213e] px-4 py-3 border-b border-gray-700 flex items-center gap-3">
          <button onClick={() => setSelectedJob(null)} className="text-gray-400 hover:text-white text-sm">
            &larr; Back
          </button>
          <span className="text-xs text-gray-500">{selectedJob.platform}</span>
        </div>

        <div className="px-4 py-4 space-y-4">
          {/* Title & Company */}
          <div>
            <h1 className="text-xl font-bold">{selectedJob.title || 'Untitled'}</h1>
            <p className="text-[#e94560] text-sm mt-1">{selectedJob.company || 'Unknown company'}</p>
            <div className="flex flex-wrap gap-2 mt-2 text-xs text-gray-400">
              {selectedJob.location && <span>{selectedJob.location}</span>}
              {selectedJob.jobType && <span>· {selectedJob.jobType}</span>}
              {selectedJob.remote !== null && <span>· {selectedJob.remote ? 'Remote' : 'On-site'}</span>}
            </div>
            {selectedJob.salary && (
              <p className="text-[#4ecca3] text-sm mt-1">{selectedJob.salary}</p>
            )}
          </div>

          {/* Deadline */}
          {selectedJob.closingDate && (
            <div className={`flex items-center gap-2 px-3 py-2 rounded-md border ${
              daysUntil(selectedJob.closingDate) <= 3
                ? 'border-red-800 bg-red-900/20'
                : 'border-gray-700 bg-[#16213e]'
            }`}>
              <span className="text-xs text-gray-400">Deadline:</span>
              <span className={`text-sm font-medium ${dlColor}`}>
                {new Date(selectedJob.closingDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
              </span>
              <span className={`text-xs ml-auto ${dlColor}`}>{dlLabel}</span>
            </div>
          )}

          {/* Status */}
          <div>
            <label className="text-xs text-gray-500 block mb-1">Status</label>
            <div className="flex gap-1.5 flex-wrap">
              {statuses.map((s) => (
                <button
                  key={s}
                  onClick={() => {
                    const fields = { status: s };
                    if (s === 'applied' && !selectedJob.appliedAt) fields.appliedAt = new Date().toISOString();
                    updateJob(selectedJob.id, fields);
                  }}
                  className={`px-2.5 py-1 rounded text-xs capitalize transition-colors ${
                    selectedJob.status === s
                      ? statusColors[s] + ' text-white'
                      : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Notes */}
          <NotesField
            value={selectedJob.notes || ''}
            onSave={(notes) => updateJob(selectedJob.id, { notes })}
          />

          {/* Resume */}
          {selectedJob.resumeFilename && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-gray-700 bg-[#16213e]">
              <span className="text-xs text-gray-400">Resume sent:</span>
              <span className="text-sm text-[#4ecca3]">{selectedJob.resumeFilename}</span>
            </div>
          )}

          {/* Dates */}
          <div className="flex flex-wrap gap-4 text-xs text-gray-500">
            <span>Captured: {new Date(selectedJob.capturedAt).toLocaleDateString()}</span>
            {selectedJob.appliedAt && <span>Applied: {new Date(selectedJob.appliedAt).toLocaleDateString()}</span>}
            {selectedJob.postedDate && <span>Posted: {selectedJob.postedDate}</span>}
            <span>Via: {selectedJob.trigger}</span>
          </div>

          {/* Requirements */}
          {selectedJob.requirements && selectedJob.requirements.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold mb-2">Requirements</h3>
              <ul className="space-y-1">
                {selectedJob.requirements.map((req, i) => (
                  <li key={i} className="text-sm text-gray-300 flex gap-2">
                    <span className="text-gray-600 select-none">•</span>
                    <span>{req}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Description */}
          {selectedJob.description && (
            <div>
              <h3 className="text-sm font-semibold mb-2">Job Description</h3>
              <div className="text-sm text-gray-300 whitespace-pre-wrap leading-relaxed">
                {selectedJob.description}
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-2 border-t border-gray-800">
            <a
              href={selectedJob.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-[#4ecca3] hover:underline"
            >
              Open original listing &rarr;
            </a>
            <button
              onClick={() => { if (confirm('Delete this job?')) deleteJob(selectedJob.id); }}
              className="text-xs text-red-400 hover:text-red-300 ml-auto"
            >
              Delete
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- List View ---
  return (
    <div className="bg-[#1a1a2e] text-white min-h-screen">
      {/* Header */}
      <div className="sticky top-0 bg-[#16213e] px-4 py-3 border-b border-gray-700">
        <h1 className="text-lg font-bold text-[#e94560]">JobSnap</h1>
      </div>

      {/* Stats */}
      {stats && (
        <div className="flex gap-3 px-4 py-2 border-b border-gray-800 text-xs">
          {statuses.map((s) => (
            <span key={s} className="text-gray-400">
              <span className={`inline-block w-2 h-2 rounded-full mr-1 ${statusColors[s]}`} />
              {stats[s] || 0} {s}
            </span>
          ))}
        </div>
      )}

      {/* Search + Sort */}
      <div className="px-4 py-2 border-b border-gray-800 flex gap-2">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            searchJobs(e.target.value);
          }}
          placeholder="Search jobs..."
          className="flex-1 bg-[#16213e] border border-gray-700 rounded-md px-3 py-1.5 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-[#e94560]"
        />
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="bg-[#16213e] border border-gray-700 rounded-md px-2 py-1.5 text-xs text-gray-400 focus:outline-none"
        >
          <option value="capturedAt">Recent</option>
          <option value="closingDate">Deadline</option>
        </select>
      </div>

      {/* Filters */}
      <div className="flex gap-1.5 px-4 py-2 border-b border-gray-800 overflow-x-auto">
        <button
          onClick={() => setStatusFilter('all')}
          className={`px-2.5 py-1 rounded text-xs whitespace-nowrap ${
            statusFilter === 'all' ? 'bg-[#e94560] text-white' : 'bg-gray-800 text-gray-400'
          }`}
        >
          All
        </button>
        {statuses.map((s) => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            className={`px-2.5 py-1 rounded text-xs capitalize whitespace-nowrap ${
              statusFilter === s ? statusColors[s] + ' text-white' : 'bg-gray-800 text-gray-400'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Job List */}
      <div className="px-4">
        {loading && <p className="text-gray-500 text-sm py-6 text-center">Loading...</p>}

        {!loading && jobs.length === 0 && (
          <p className="text-gray-500 text-sm py-6 text-center">No jobs found.</p>
        )}

        {!loading &&
          jobs.map((job) => {
            const dlLabel = deadlineLabel(job.closingDate);
            const dlColor = deadlineColor(job.closingDate);
            const isUrgent = job.closingDate && daysUntil(job.closingDate) >= 0 && daysUntil(job.closingDate) <= 3;

            return (
              <div
                key={job.id}
                onClick={() => setSelectedJob(job)}
                className={`py-3 border-b border-gray-800 cursor-pointer hover:bg-[#16213e] -mx-4 px-4 transition-colors ${
                  isUrgent ? 'border-l-2 border-l-red-500' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium truncate">{job.title || 'Untitled'}</div>
                    <div className="text-xs text-gray-400 truncate mt-0.5">
                      {job.company || 'Unknown'}
                      {job.location ? ` · ${job.location}` : ''}
                    </div>
                    {job.salary && <div className="text-xs text-[#4ecca3] mt-0.5">{job.salary}</div>}
                    {dlLabel && (
                      <div className={`text-[11px] mt-0.5 ${dlColor}`}>
                        {dlLabel}
                        {job.closingDate && ` · ${new Date(job.closingDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] capitalize ${statusColors[job.status]} text-white`}>
                      {job.status}
                    </span>
                    <span className="text-[10px] text-gray-600">{timeAgo(job.capturedAt)}</span>
                  </div>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
