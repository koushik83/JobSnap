import { TOAST_DURATION_MS, LOG_PREFIX } from '../utils/constants.js';

let currentToast = null;

export function showToast(title, company) {
  if (currentToast && typeof currentToast.remove === 'function') {
    currentToast.remove();
  }
  currentToast = null;

  const host = document.createElement('div');
  host.id = 'jobsnap-toast-host';
  const shadow = host.attachShadow({ mode: 'closed' });

  shadow.innerHTML = `
    <style>
      .toast {
        position: fixed;
        top: 20px;
        right: 20px;
        z-index: 999999;
        background: #1a1a2e;
        color: #fff;
        padding: 14px 20px;
        border-radius: 10px;
        box-shadow: 0 4px 20px rgba(0,0,0,0.3);
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        font-size: 14px;
        line-height: 1.4;
        max-width: 320px;
        transform: translateX(120%);
        transition: transform 0.3s ease;
        border-left: 4px solid #e94560;
      }
      .toast.show {
        transform: translateX(0);
      }
      .toast-check {
        color: #4ecca3;
        font-weight: bold;
        margin-right: 6px;
      }
      .toast-subtitle {
        color: #aaa;
        font-size: 12px;
        margin-top: 4px;
      }
    </style>
    <div class="toast" id="toast">
      <div><span class="toast-check">\u2713</span> Saved to JobSnap</div>
      <div class="toast-subtitle">${escapeHtml(title || '')}${company ? ' @ ' + escapeHtml(company) : ''}</div>
    </div>
  `;

  document.body.appendChild(host);
  currentToast = host;

  // Trigger slide-in
  requestAnimationFrame(() => {
    shadow.getElementById('toast').classList.add('show');
  });

  setTimeout(() => {
    const el = shadow.getElementById('toast');
    if (el) el.classList.remove('show');
    setTimeout(() => {
      host.remove();
      if (currentToast === host) currentToast = null;
    }, 300);
  }, TOAST_DURATION_MS);

  console.log(LOG_PREFIX, 'Toast shown:', title);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
