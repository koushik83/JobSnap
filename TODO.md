# JobSnap — TODO

## Priority 1: Centralized API Key via Proxy

Right now users must provide their own Gemini API key. For production, we need a proxy so it just works out of the box.

### Tasks
1. **Build a proxy endpoint** (Cloudflare Worker or Vercel Edge Function)
   - Receives page text from the extension
   - Calls Gemini 2.5 Flash with YOUR API key (server-side, never exposed)
   - Returns extracted job data to the extension
   - ~30 lines of code, free tier covers ~100k req/day

2. **Update `src/utils/llm.js`** to call the proxy URL instead of Gemini directly
   - Remove the `apiKey` parameter
   - Point fetch to your proxy endpoint

3. **Remove API key UI from popup**
   - Remove the API key input from `src/popup/Popup.jsx`
   - Remove `SAVE_API_KEY` / `GET_API_KEY` message handlers from `src/background/service-worker.js`
   - Remove `getApiKey()` helper

4. **CRITICAL: Auth on the proxy**
   - Without auth, anyone can find your proxy URL (it's in the extension source code, which is public) and spam it — blowing up your Gemini bill
   - Options:
     - **Extension ID verification**: check `Origin` header matches your Chrome extension ID (`chrome-extension://<id>`). Simple but can be spoofed.
     - **Signed token**: generate a short-lived token in the extension, verify on the server. Harder to abuse.
     - **Rate limiting per IP**: set a per-IP cap (e.g., 50 requests/hour). Stops bulk abuse even if auth is bypassed.
     - **Usage-based API key**: give each installed extension a unique token on first launch, track usage per token, revoke if abused.
   - **Recommendation**: Start with Extension ID check + per-IP rate limiting. Add token-based auth later if abuse happens.
   - **Do NOT skip this.** Your Gemini API key = your credit card. An unprotected proxy is an open wallet.

5. **Cost monitoring**
   - Set up billing alerts on Google Cloud for Gemini API usage
   - Add a hard spending cap
   - Log request counts on the proxy for visibility

---

## Priority 2: Known Bugs

- [ ] Notes textarea in dashboard fires `updateJob` on every keystroke — needs debounce or onBlur
- [ ] Search doesn't respect active status filter — returns all matches regardless
- [ ] `timeAgo()` duplicated in Popup.jsx and App.jsx — extract to shared util
- [ ] No React error boundary — crash in sidepanel/popup shows blank white screen
- [ ] Dead constant `TRIGGER_SCROLL_PERCENT` in constants.js — remove

---

## Priority 3: Premium Features (see features.md)

- [ ] Job Market Insights — analyze saved JDs for skill/salary/location patterns
- [ ] Interview Auditor — compare JD + resume for interview prep
- [ ] Export to CSV
- [ ] Premium gate via ExtensionPay (Stripe)

---

## Priority 4: Chrome Web Store Prep

- [ ] Privacy policy (all data local except page text sent to Gemini via proxy)
- [ ] Chrome Web Store listing description + screenshots
- [ ] Production build + test on clean Chrome profile
- [ ] Review permissions justification for store submission
