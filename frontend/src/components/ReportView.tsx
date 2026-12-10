import { useState } from 'react';
import { BookOpen, ExternalLink, Printer } from 'lucide-react';
import { formatTimestamp } from '../api';
import type { ResearchRun } from '../types';
import { ModeBadge, VerificationBadge } from './StatusBadges';

interface ReportViewProps {
  currentRun: ResearchRun | null;
}

export function ReportView({ currentRun }: ReportViewProps) {
  const [lang, setLang] = useState<'en' | 'hi' | 'bn'>('en');
  const [simplifiedMode, setSimplifiedMode] = useState<boolean>(false);

  if (!currentRun) {
    return (
      <div className="card">
        <h1 className="section-title">Beginner-Friendly Research Report</h1>
        <p className="muted" style={{ marginTop: 8 }}>
          Run an analysis on any company first to generate a plain-language report with financial glossary, citations, and uncertainty disclosures.
        </p>
      </div>
    );
  }

  const r = currentRun.report;
  const localized = r.localized_summaries?.[lang] ?? r.localized_summaries?.en;

  const exportMarkdown = () => {
    const md = [
      `# SignalDesk AI Research Report — ${r.company_name} (${r.ticker})`,
      `Generated: ${r.analysis_timestamp} | Mode: ${currentRun.mode} | Providers: ${currentRun.providers_used.join(', ')}`,
      ``,
      `## Research Question`,
      r.research_question,
      ``,
      `## Executive Summary`,
      r.judge_conclusion,
      ``,
      `## Plain-Language Explanation`,
      r.plain_language_explanation,
      ``,
      `## Evidence Summary`,
      r.evidence_summary,
      ``,
      `## Council Takeaways`,
      `- **Bull:** ${r.bull_takeaway}`,
      `- **Bear:** ${r.bear_takeaway}`,
      `- **Skeptic:** ${r.skeptic_takeaway}`,
      ``,
      `## Forecast (${currentRun.forecast.horizon_days} trading days vs ${currentRun.forecast.benchmark})`,
      `- View: ${currentRun.forecast.directional_view}`,
      `- Classification: ${currentRun.forecast.estimate_classification}`,
      `- Note: ${currentRun.forecast.calibration_note}`,
      ``,
      `## Disclaimer`,
      r.educational_disclaimer,
    ].join('\n');
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `signaldesk-${currentRun.ticker}-${currentRun.run_id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 className="section-title">
                Beginner Research Report — {r.company_name} ({r.ticker})
              </h1>
              <ModeBadge mode={currentRun.mode} isDemo={currentRun.is_demo_mode} isPartial={currentRun.is_partial} />
            </div>
            <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
              Generated {formatTimestamp(r.analysis_timestamp)} · Question: {r.research_question}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ display: 'inline-flex', border: '1px solid var(--border-strong)', borderRadius: 6, overflow: 'hidden' }}>
              {(['en', 'hi', 'bn'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  className={`btn btn-sm ${lang === code ? 'btn-primary' : ''}`}
                  style={{ border: 'none', borderRadius: 0 }}
                  onClick={() => setLang(code)}
                >
                  {code === 'en' ? 'English' : code === 'hi' ? 'हिन्दी' : 'বাংলা'}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`btn btn-sm ${simplifiedMode ? 'btn-primary' : ''}`}
              onClick={() => setSimplifiedMode((prev) => !prev)}
            >
              {simplifiedMode ? 'Full Report' : 'Simplified Digest'}
            </button>
            <button type="button" className="btn btn-sm" onClick={exportMarkdown}>
              Export Markdown
            </button>
            <button type="button" className="btn btn-sm" onClick={() => window.print()}>
              <Printer size={13} /> Print
            </button>
          </div>
        </div>

        {currentRun.is_partial && (
          <div className="banner banner-warning" style={{ marginBottom: 12 }}>
            <strong>Incomplete Council Warning:</strong> Some providers did not run or failed (
            {currentRun.missing_or_failed_agents.join(', ')}). Do not treat this partial output as a complete three-provider synthesis.
          </div>
        )}

        {localized && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="card-subtle">
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                Executive Summary ({localized.language_label})
              </div>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>{localized.executive_summary}</p>
            </div>
            <div className="grid-2">
              <div className="card-subtle">
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                  Plain-Language Explanation
                </div>
                <p style={{ margin: 0, fontSize: 13 }}>{localized.plain_language_explanation}</p>
              </div>
              <div className="card-subtle">
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                  What the Evidence Supports
                </div>
                <p style={{ margin: 0, fontSize: 13 }}>{localized.evidence_supported_summary}</p>
                <p className="muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
                  {localized.uncertainty_summary}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Three Perspectives + Judge */}
      {simplifiedMode ? (
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 8 }}>
            Simplified 3-Point Takeaway (Non-Jargon Mode)
          </h2>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
            <li>
              <strong>What went well (Bull):</strong> {r.bull_takeaway}
            </li>
            <li>
              <strong>Key worry (Bear):</strong> {r.bear_takeaway}
            </li>
            <li>
              <strong>Reality check (Skeptic):</strong> {r.skeptic_takeaway}
            </li>
          </ul>
          <p className="muted" style={{ marginTop: 10, marginBottom: 0, fontSize: 12 }}>
            Switch back to <strong>Full Report</strong> above to inspect the full glossary, risks, and individual claim citations.
          </p>
        </div>
      ) : (
        <>
          <div className="grid-3">
        <div className="card">
          <div style={{ fontWeight: 700, color: 'var(--positive)', marginBottom: 6 }}>
            Bull Analyst Takeaway
          </div>
          <p style={{ margin: 0, fontSize: 13 }}>{r.bull_takeaway}</p>
        </div>
        <div className="card">
          <div style={{ fontWeight: 700, color: 'var(--negative)', marginBottom: 6 }}>
            Bear Analyst Takeaway
          </div>
          <p style={{ margin: 0, fontSize: 13 }}>{r.bear_takeaway}</p>
        </div>
        <div className="card">
          <div style={{ fontWeight: 700, color: 'var(--warning)', marginBottom: 6 }}>
            Skeptic Analyst Audit
          </div>
          <p style={{ margin: 0, fontSize: 13 }}>{r.skeptic_takeaway}</p>
        </div>
      </div>

      {/* Uncertainties, Risks & Citations */}
      <div className="grid-2">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>
            Uncertainties & Key Risks
          </h2>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>What Remains Uncertain</div>
          <ul style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 13 }}>
            {r.key_uncertainties.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Potential Risk Factors</div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {r.potential_risks.map((rk, i) => (
              <li key={i}>{rk}</li>
            ))}
          </ul>
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>
            <BookOpen size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            Financial Glossary for First-Time Investors
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {r.glossary.map((g) => (
              <div key={g.term} className="card-subtle" style={{ padding: '8px 12px' }}>
                <div style={{ fontWeight: 600, fontSize: 12 }}>{g.term}</div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {g.definition}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Preserved Claim Citations */}
      <div className="card">
        <h2 className="card-title" style={{ marginBottom: 10 }}>
          Preserved Claim-Level Citations ({currentRun.claims.length})
        </h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Claim</th>
                <th>Source</th>
                <th>Verification</th>
              </tr>
            </thead>
            <tbody>
              {currentRun.claims.map((c) => (
                <tr key={c.claim_id}>
                  <td className="mono">{c.claim_id}</td>
                  <td>{c.claim_text}</td>
                  <td>
                    {c.source_title ?? 'None'}
                    {c.source_url && c.url_valid && (
                      <>
                        {' '}
                        <a href={c.source_url} target="_blank" rel="noopener noreferrer">
                          <ExternalLink size={12} />
                        </a>
                      </>
                    )}
                  </td>
                  <td>
                    <VerificationBadge status={c.verification_status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      <div className="banner banner-info" style={{ fontSize: 12 }}>
        <strong>Educational-Use & Guardrail Notice:</strong>{' '}
        {localized?.disclaimer ?? r.educational_disclaimer}
      </div>
    </div>
  );
}
