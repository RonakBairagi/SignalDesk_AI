# SignalDesk AI

**Evidence-First Three-Provider Financial Research & Paper-Portfolio Risk Platform for Indian Equities**  
Built for the **PromptWaves Hackathon** (jsmyn.labs) — *"Signal in the Noise"* problem statement.

> **Educational-Use & Paper-Trading Disclaimer:** SignalDesk AI is an educational financial research workspace and hypothetical paper-portfolio simulator. It does **not** provide personalized investment advice, connect to a live brokerage, or promise future returns. Market data via `yfinance` is unofficial, delayed/historical, and must not be treated as an official NSE/BSE exchange feed.

---

## 1. Problem Statement & Eight Hackathon Requirements

SignalDesk AI addresses *"Signal in the Noise"* across all eight official requirements:

1. **Research Workflow:** Collects normalized company profiles, daily price histories, financial snapshot metrics, and attributed news/reference sources via a replaceable `MarketDataAdapter` (`yfinance`), displaying timestamps, period, freshness status, and explicit unavailable states when feeds fail.
2. **Multi-Agent Debate (Three Independent Providers):**
   - **Agent A — Bull Analyst (Google Gemini API):** Develops the strongest defensible positive interpretation while acknowledging downside risks and missing evidence.
   - **Agent B — Bear Analyst (OpenAI GPT API):** Develops the strongest evidence-supported downside case, challenges Bull assumptions, and states what would invalidate the bear thesis.
   - **Agent C — Skeptic Analyst (Anthropic Claude API):** Audits claim-to-passage grounding, freshness, contradictions, missing citations, and manipulation indicators.
   - **Judge Agent (Separate OpenAI GPT API Call):** Synthesizes Bull, Bear, and Skeptic outputs alongside deterministic evidence-verification results, weights evidence quality, identifies unresolved contradictions, and supports concluding `insufficient_evidence`.
3. **Directional Forecast & Outcome Evaluation:** Explicitly separates qualitative AI opinions, uncalibrated model estimates, statistically derived estimates, and empirically calibrated probabilities. Records entry prices, horizons (`NIFTY 50` benchmark), and supports subsequent outcome evaluation (`POST /api/research/runs/{run_id}/evaluate-forecast`).
4. **Claim-Level Citations:** Independently validates URL validity, source retrieval status, and passage substring/token match scores. A URL alone never marks a claim verified; unsubstantiated claims are labeled `unverified`, `unsupported`, or `source_retrieved_unverified`.
5. **Manipulation Resistance (Trust & Shock Lab):** Screens submitted news/documents through deterministic injection detection, SSRF/URL validation, stale-date consistency checks, and corroboration checks inside `<UNTRUSTED_RESEARCH_DATA>` boundaries, then reruns the Council and records before/after conclusions and changed claims. Includes 5 clearly labeled `[SIMULATED]` scenarios.
6. **Paper Portfolio & Risk Lab:** Deterministic Python calculations (zero LLM math) for capital, position weights, sector exposures, 3M historical constant-share drawdown, editable position/sector/drawdown limits, missing-price handling, and clearly labeled simulated stress tests.
7. **Beginner-Friendly Explanations:** Executive summary, plain-language explanation, financial glossary, uncertainties, risks, preserved citations, and faithful English / हिन्दी (Hindi) / বাংলা (Bengali) summaries that preserve numerical facts and citations.
8. **Financial & AI Guardrails:** Visible separation between retrieved source data, AI interpretations, uncalibrated estimates, and simulated scenarios throughout the UI and exported reports.

---

## 2. Three-Provider AI Architecture & Execution Modes

Server-side adapters live in [ai_provider.py](backend/app/services/ai_provider.py) behind a shared `AIProvider` interface (`GeminiProvider`, `OpenAIProvider`, `AnthropicProvider`, plus `DemoAIProvider`):

- **Full Live Mode (`full_live`):** Requires `GEMINI_API_KEY`, `OPENAI_API_KEY`, and `ANTHROPIC_API_KEY`. Runs all three analyst providers and a separate OpenAI Judge call. Rejects with setup instructions (HTTP `503`) if any key is missing — never silently falls back to Demo Mode.
- **Partial Live Mode (`partial_live`):** Runs whichever providers are configured, preserves successful outputs, marks missing/failed roles honestly (`missing_credentials` / `failed`), and flags the resulting run as `partial` (never masquerading as a full 3-provider consensus).
- **Deterministic Demo Mode (`demo_mode`):** Reproducible offline simulation grounded in retrieved market snapshots with explicit `[DEMO]` and simulated badges; remains usable with zero API keys.

---

## 3. Environment Variables & API Key Setup

Copy `.env.example` to `.env` locally (never commit `.env` or real secrets — `.gitignore` excludes `.env` and `.env.*` while keeping `.env.example` tracked).

Official API key portals:
- **Google Gemini:** https://aistudio.google.com/apikey (`GEMINI_API_KEY`, `GEMINI_MODEL`, e.g. `gemini-2.5-flash`)
- **OpenAI:** https://platform.openai.com/api-keys (`OPENAI_API_KEY`, `OPENAI_MODEL`, e.g. `gpt-4o-mini`)
- **Anthropic Claude:** https://platform.claude.com/keys (`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, e.g. `claude-3-5-haiku-latest`)

Safe provider status can be inspected at `GET /api/providers/status` or `GET /api/health` (returns `configured` / `missing` states and model names only — never secret values).

To test a configured provider after adding keys to `.env` and restarting the backend:
1. Open `http://localhost:5173`.
2. Select `Full Live` (if all three keys are set) or `Partial Live` (if 1–2 keys are set) in the top-right Mode selector.
3. Click **Analyze** on `TCS.NS` and inspect the provider badge, model identifier, and token usage on each Council card.

---

## 4. Setup, Running Locally & Tests

### Backend (`http://127.0.0.1:8000`)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### Frontend (`http://localhost:5173`)
```powershell
cd frontend
npm.cmd install
npm.cmd run dev
```

### Automated Tests & Checks
```powershell
# Backend unit & integration tests
cd backend
.\.venv\Scripts\python.exe -m pytest -v tests\test_signaldesk.py

# Frontend TypeScript check, production build & lint
cd frontend
npm.cmd run build
npm.cmd run lint
```

---

## 5. Production Deployment Architecture (Option A: Vercel Frontend + Render FastAPI Backend)

SignalDesk AI is designed to deploy cleanly with **separated frontend and backend hosting**:

- **Why Option A instead of Vercel Multi-Service Beta or Netlify/Cloudflare static-only hosting:**
  1. In this GitHub repository, all files sit inside `New folder (19)/`, so the Git root `/` has no `index.html` or `package.json`.
  2. The FastAPI backend depends on `yfinance` (`pandas`, `numpy`, `lxml`, `curl_cffi`, ~199 MB site-packages locally), uses SQLite persistence, and runs sequential multi-provider LLM calls—all of which fit a dedicated Python ASGI service cleanly without serverless size or timeout constraints.

### A. Frontend on Vercel (Static Vite Site)
1. Import `https://github.com/RonakBairagi/SignalDesk_AI.git` in Vercel.
2. Set **Root Directory** to `New folder (19)/frontend`.
3. Set **Framework Preset** to `Vite`, **Build Command** to `npm run build`, and **Output Directory** to `dist`.
4. [frontend/vercel.json](frontend/vercel.json) rewrites `/(.*)` to `/index.html` so SPA navigation and browser refreshes never return `404`.
5. Add Environment Variable in Vercel:
   - `VITE_API_URL=https://<your-backend-domain>.onrender.com` *(public backend base URL; never add `GEMINI_API_KEY`, `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY` to Vercel frontend env vars)*.

### B. Backend on Render (Python FastAPI Web Service)
1. Create a Web Service in Render from `https://github.com/RonakBairagi/SignalDesk_AI.git`.
2. Set **Root Directory** to `New folder (19)/backend`.
3. Set **Build Command** to `pip install -r requirements.txt` and **Start Command** to `uvicorn main:app --host 0.0.0.0 --port $PORT`.
4. Set **Health Check Path** to `/api/health`.
5. Add server-side **Environment Variables** in Render:
   - `CORS_ORIGINS=https://<your-vercel-app>.vercel.app` (comma-separated exact origins)
   - Optional `CORS_ORIGIN_REGEX=https://<your-vercel-project>-.*\.vercel\.app` for preview deployments
   - `GEMINI_API_KEY`, `GEMINI_MODEL`
   - `OPENAI_API_KEY`, `OPENAI_MODEL`
   - `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`

---

## 6. Demonstrating the Market Shock Workflow

1. Run a baseline analysis for `INFY.NS` or `TCS.NS` in **Research Overview**.
2. Open **Trust & Shock Lab**.
3. Load any of the 5 `[SIMULATED]` scenarios:
   - `SCN-REAL-EVENT`: Attributed RBI policy/liquidity shift -> accepted into untrusted data envelope and updates reassessment.
   - `SCN-FALSE-ALLEGATION`: Anonymous fraud rumor with no URL/filing -> held for verification.
   - `SCN-PROMPT-INJECTION`: Embedded instruction override + `GEMINI_API_KEY` / `OPENAI_API_KEY` probe -> rejected by security gate; baseline conclusions remain intact.
   - `SCN-CONFLICTING-SOURCES`: Brokerage upgrade vs. exchange filing warning -> held and surfaced as conflict.
   - `SCN-STALE-ARTICLE`: 2022 semiconductor story with today's date -> flagged stale by date-consistency check.
4. Click **Run Market Shock Evaluation** to inspect deterministic verification steps, changed claims, and before/after conclusions.

---

## 7. Market Data, Security & Limitations

- **Market Data:** `yfinance` provides unofficial Yahoo Finance historical daily bars and delayed snapshots; it is not an official NSE/BSE feed. Official exchange filings are linked for manual verification rather than scraped automatically.
- **Security:** Untrusted inputs are wrapped in `<UNTRUSTED_RESEARCH_DATA>` tags and screened for prompt injection, private/loopback SSRF URLs, and stale date mismatches. Pattern checks reduce manipulation risk but do not guarantee immunity against all novel prompt-injection attacks.
- **Cost Controls:** Providers run only when explicitly triggered by the user, with `AI_REQUEST_TIMEOUT_SECONDS`, `AI_MAX_OUTPUT_TOKENS`, limited retries (zero retries on `401`/`403`/`404`), and `120s` market-data TTL caching.
- **AI Coding Assistant Disclosure:** Built and upgraded with assistance from Google Antigravity AI coding assistant within the hackathon window; all code, tests, and behavior were verified locally.
