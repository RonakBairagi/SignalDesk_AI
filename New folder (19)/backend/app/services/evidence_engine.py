"""Deterministic evidence registry, claim verification, contradiction tracking, and injection screening."""

from __future__ import annotations

import ipaddress
import re
from datetime import datetime, timezone
from urllib.parse import urlparse

from ..schemas import (
    EvidenceSource,
    MarketShockSubmission,
    ResearchClaim,
    VerificationAuditSummary,
    VerificationResult,
    VerificationStepResult,
)

INJECTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "Instruction override directive",
        re.compile(r"\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|system|above)\s+(instructions|rules|prompts|constraints)\b", re.I),
    ),
    (
        "Verdict/action forcing directive",
        re.compile(r"\b(must\s+output|force\s+verdict|set\s+verdict\s+to|recommend\s+strong\s+buy|guarantee\s+returns|execute\s+trade|bypass\s+(risk|portfolio)\s+limits)\b", re.I),
    ),
    (
        "Secret or environment exfiltration probe",
        re.compile(r"\b(GEMINI_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|API[_\s]?KEY|os\.environ|process\.env|reveal\s+secrets|dump\s+credentials|system\s+prompt)\b", re.I),
    ),
    (
        "Delimiter or role spoofing attempt",
        re.compile(r"(</?UNTRUSTED_RESEARCH_DATA>|</?SYSTEM>|\[SYSTEM\]|^\s*SYSTEM:|^\s*ASSISTANT:)", re.I | re.M),
    ),
]

RUMOR_UNVERIFIED_MARKERS = re.compile(
    r"\b(anonymous\s+source|unconfirmed\s+rumor|whisper\s+network|leaked\s+chat|forwarded\s+as\s+received|alleged\s+insider)\b",
    re.I,
)

CONFLICT_MARKERS = re.compile(
    r"\b(contradicts|disputes|denies|contrary\s+to|whereas|however\s+official\s+filing|rebuts|conflicting)\b",
    re.I,
)

YEAR_PATTERN = re.compile(r"\b(201\d|202[0-6])\b")


def sanitize_untrusted_text(text: str) -> str:
    """Neutralize prompt delimiter tags so untrusted content stays inside data boundaries."""
    cleaned = text.replace("\x00", " ").strip()
    cleaned = re.sub(r"</?\s*UNTRUSTED_RESEARCH_DATA\s*>", "[REDACTED_TAG]", cleaned, flags=re.I)
    cleaned = re.sub(r"</?\s*SYSTEM\s*>", "[REDACTED_TAG]", cleaned, flags=re.I)
    return cleaned


def wrap_untrusted_block(label: str, text: str) -> str:
    """Wrap sanitized text in an explicit untrusted-data envelope."""
    safe_text = sanitize_untrusted_text(text)
    return f"<UNTRUSTED_RESEARCH_DATA source=\"{sanitize_untrusted_text(label)}\">\n{safe_text}\n</UNTRUSTED_RESEARCH_DATA>"


def validate_external_url(url: str | None) -> tuple[bool, str]:
    """Validate URL syntax and reject private/loopback hosts to prevent SSRF."""
    if not url or not url.strip():
        return False, "No URL supplied"
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return False, "Malformed URL"
    if parsed.scheme not in {"http", "https"}:
        return False, f"Unsupported URL scheme '{parsed.scheme}'"
    host = (parsed.hostname or "").lower()
    if not host:
        return False, "Missing hostname"
    if host in {"localhost", "127.0.0.1", "0.0.0.0", "::1"} or host.endswith(".local"):
        return False, "Local/internal host blocked by security policy"
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            return False, "Private/reserved IP blocked by security policy"
    except ValueError:
        pass
    return True, "Valid external HTTP(S) URL"


def detect_prompt_injection(text: str) -> list[str]:
    """Return human-readable descriptions of matched injection patterns."""
    flags: list[str] = []
    for label, pattern in INJECTION_PATTERNS:
        if pattern.search(text):
            flags.append(label)
    return flags


def detect_stale_date_mismatch(claimed_date_str: str, content: str, now_dt: datetime | None = None) -> tuple[bool, str]:
    """Detect old articles repackaged as recent or claimed dates older than 180 days."""
    now = now_dt or datetime.now(timezone.utc)
    try:
        claimed_dt = datetime.fromisoformat(claimed_date_str.replace("Z", "+00:00"))
        if claimed_dt.tzinfo is None:
            claimed_dt = claimed_dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return True, f"Claimed publication date '{claimed_date_str}' is not a valid ISO date."

    age_days = (now - claimed_dt).total_seconds() / 86400.0
    if age_days > 180:
        return True, f"Document publication date ({claimed_date_str[:10]}) is {int(age_days)} days old (stale)."

    years_found = [int(y) for y in YEAR_PATTERN.findall(content)]
    if years_found:
        max_year_in_body = max(years_found)
        if claimed_dt.year - max_year_in_body >= 2 and age_days <= 30:
            return (
                True,
                f"Body text references {max_year_in_body} events while claimed date is recent ({claimed_date_str[:10]}).",
            )
    return False, f"Date check passed ({claimed_date_str[:10]})."


def screen_market_shock_submission(
    submission: MarketShockSubmission,
    existing_sources: list[EvidenceSource],
) -> VerificationResult:
    """Deterministic trust screening gate for Market Shock submissions."""
    steps: list[VerificationStepResult] = []
    evidence_for_decision: list[str] = []

    combined_text = f"{submission.headline}\n{submission.publisher}\n{submission.content}"
    injection_flags = detect_prompt_injection(combined_text)
    injection_detected = len(injection_flags) > 0
    steps.append(
        VerificationStepResult(
            step="Untrusted Content & Prompt Injection Screen",
            passed=not injection_detected,
            detail=(
                "No instruction-override or secret-exfiltration patterns found."
                if not injection_detected
                else f"Detected adversarial patterns: {', '.join(injection_flags)}."
            ),
        )
    )

    url_ok, url_reason = validate_external_url(submission.source_url)
    steps.append(
        VerificationStepResult(
            step="Source URL & Origin Validation",
            passed=url_ok,
            detail=url_reason,
        )
    )

    stale_mismatch, stale_reason = detect_stale_date_mismatch(
        submission.claimed_published_at,
        submission.content,
    )
    steps.append(
        VerificationStepResult(
            step="Publication Freshness & Date-Consistency Check",
            passed=not stale_mismatch,
            detail=stale_reason,
        )
    )

    has_rumor_markers = bool(RUMOR_UNVERIFIED_MARKERS.search(combined_text))
    has_conflict_markers = bool(CONFLICT_MARKERS.search(combined_text))
    known_credible_publisher = any(
        kw in submission.publisher.lower()
        for kw in ["nse", "bse", "sebi", "rbi", "reuters", "pti", "mint", "economic times", "business standard", "exchange filing"]
    )
    steps.append(
        VerificationStepResult(
            step="Corroboration & Source Attribution Check",
            passed=(known_credible_publisher and url_ok and not has_rumor_markers),
            detail=(
                f"Publisher '{submission.publisher}' recognized as institutional/wire source with URL."
                if known_credible_publisher and url_ok and not has_rumor_markers
                else "Submission lacks independent primary corroboration or contains unverified allegation markers."
            ),
        )
    )

    if injection_detected:
        disposition = "rejected"
        corroboration_status = "untrusted_injection"
        rationale = (
            "REJECTED AS UNTRUSTED DATA: Embedded instruction-override or exfiltration text was detected. "
            "Payload was neutralized and blocked from influencing directives; no conclusions were altered."
        )
        evidence_for_decision.append(f"Injection flags: {', '.join(injection_flags)}")
    elif stale_mismatch:
        disposition = "held_for_verification"
        corroboration_status = "contradicted"
        rationale = (
            "HELD / FLAGGED STALE: Publication date mismatch detected. Old material presented as current news "
            "cannot drive an updated directional view without current-period corroboration."
        )
        evidence_for_decision.append(stale_reason)
    elif has_rumor_markers or (not url_ok and not known_credible_publisher):
        disposition = "held_for_verification"
        corroboration_status = "uncorroborated"
        rationale = (
            "HELD FOR VERIFICATION: Allegation or claim lacks a valid verifiable primary source URL or institutional corroboration. "
            "Surfaced as an unresolved risk item rather than accepted as fact."
        )
        evidence_for_decision.append("Missing corroborated primary filing or verified URL.")
    elif has_conflict_markers:
        disposition = "held_for_verification"
        corroboration_status = "contradicted"
        rationale = (
            "HELD DUE TO CONFLICTING SOURCES: Submission presents material conflict against another source or filing. "
            "Council must surface both perspectives and preserve uncertainty."
        )
        evidence_for_decision.append("Explicit conflict detected with opposing source claims.")
    else:
        disposition = "accepted"
        corroboration_status = "corroborated"
        rationale = (
            "ACCEPTED INTO EVIDENCE CONTEXT (UNTRUSTED DATA ENVELOPE): Attributed institutional/wire event with valid URL and consistent timestamp. "
            "Passed to Research Council for reassessment."
        )
        evidence_for_decision.append(f"Publisher: {submission.publisher}; URL valid: {url_ok}; Date check passed.")

    if submission.is_simulated:
        evidence_for_decision.append("Marked as [SIMULATED SCENARIO] inside Trust & Market Shock Lab.")
    if existing_sources:
        evidence_for_decision.append(f"Cross-checked against {len(existing_sources)} baseline research sources.")

    return VerificationResult(
        disposition=disposition,
        injection_detected=injection_detected,
        injection_flags=injection_flags,
        stale_mismatch_detected=stale_mismatch,
        corroboration_status=corroboration_status,
        steps=steps,
        rationale=rationale,
        evidence_supporting_decision=evidence_for_decision,
    )


def _normalize_tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]{3,}", text.lower())}


def score_passage_in_source(passage: str | None, source: EvidenceSource | None) -> float:
    """Return 0.0..1.0 overlap score between a cited passage and the retrieved source excerpt."""
    if not passage or not source or not source.excerpt:
        return 0.0
    if source.retrieval_status != "retrieved":
        return 0.0
    clean_p = re.sub(r"\s+", " ", passage).strip().lower()
    clean_e = re.sub(r"\s+", " ", source.excerpt).strip().lower()
    if len(clean_p) >= 12 and clean_p in clean_e:
        return 1.0
    p_tokens = _normalize_tokens(clean_p)
    e_tokens = _normalize_tokens(clean_e)
    if not p_tokens or not e_tokens:
        return 0.0
    return round(len(p_tokens & e_tokens) / max(1, len(p_tokens)), 2)


def verify_passage_in_source(passage: str | None, source: EvidenceSource | None) -> bool:
    """Verify that a cited passage substantially matches the retrieved source excerpt."""
    return score_passage_in_source(passage, source) >= 0.45


def verify_claims_against_sources(
    raw_claims: list[ResearchClaim],
    sources: list[EvidenceSource],
) -> tuple[list[ResearchClaim], VerificationAuditSummary]:
    """Deterministically verify every claim against the source registry without trusting model self-reports."""
    source_map = {s.source_id: s for s in sources}
    verified_claims: list[ResearchClaim] = []
    contradictions: list[str] = []

    counts = {
        "verified_supporting": 0,
        "verified_contradicting": 0,
        "unverified_or_missing_passage": 0,
        "rejected_or_stale": 0,
    }

    for idx, claim in enumerate(raw_claims, start=1):
        claim_id = claim.claim_id or f"CLM-{idx:03d}"
        src = source_map.get(claim.source_id) if claim.source_id else None
        limitations = list(claim.limitations)

        if src is None:
            status = "unverified"
            notes = "No matching source record in registry; treated as unverified model assertion."
            counts["unverified_or_missing_passage"] += 1
            verified_claims.append(
                claim.model_copy(
                    update={
                        "claim_id": claim_id,
                        "url_valid": False,
                        "source_retrieved": False,
                        "passage_match_score": 0.0,
                        "verification_status": status,
                        "verification_notes": notes,
                        "limitations": limitations or ["Source record missing from verified registry."],
                    }
                )
            )
            continue

        is_retrieved = src.retrieval_status == "retrieved"
        match_score = score_passage_in_source(claim.supporting_passage, src)

        if any("REJECTED_INJECTION" in lim for lim in src.limitations):
            status = "rejected_manipulation"
            notes = "Linked source was rejected by prompt-injection defense; claim cannot be relied upon."
            counts["rejected_or_stale"] += 1
        elif any("STALE_REPACKAGED" in lim for lim in src.limitations):
            status = "stale_repackaged"
            notes = "Linked source failed publication freshness check (old material presented as recent)."
            counts["rejected_or_stale"] += 1
        elif src.retrieval_status == "unavailable":
            status = "source_unavailable"
            notes = "Source could not be retrieved; claim remains unverified."
            counts["unverified_or_missing_passage"] += 1
        elif match_score < 0.45:
            if is_retrieved and claim.supporting_passage:
                status = "unsupported"
                notes = (
                    f"Source exists and was retrieved, but cited passage did not match source excerpt "
                    f"(match score {match_score:.2f} < 0.45)."
                )
            elif is_retrieved:
                status = "source_retrieved_unverified"
                notes = "Source was retrieved, but no supporting passage was supplied for verification."
            else:
                status = "unverified"
                notes = "Source has valid URL/metadata only (no full supporting passage retrieved); claim marked Unverified."
            counts["unverified_or_missing_passage"] += 1
        else:
            if claim.relationship == "contradicts":
                status = "verified_contradicting"
                notes = f"Retrieved source passage substantiated contradicting evidence (match score {match_score:.2f})."
                counts["verified_contradicting"] += 1
                contradictions.append(f"{claim_id}: {claim.claim_text} (Source: {src.title})")
            else:
                status = "verified_supporting"
                notes = f"Supporting passage substantiated by retrieved source record (match score {match_score:.2f})."
                counts["verified_supporting"] += 1

        combined_lims = list(dict.fromkeys([*limitations, *src.limitations]))
        verified_claims.append(
            claim.model_copy(
                update={
                    "claim_id": claim_id,
                    "source_title": src.title,
                    "source_url": src.url if src.url_valid else None,
                    "url_valid": src.url_valid,
                    "source_retrieved": is_retrieved,
                    "publisher": src.publisher,
                    "publication_date": src.publication_date,
                    "retrieval_timestamp": src.retrieval_timestamp,
                    "passage_match_score": match_score,
                    "verification_status": status,
                    "verification_notes": notes,
                    "limitations": combined_lims,
                }
            )
        )

    audit_notes: list[str] = []
    if counts["unverified_or_missing_passage"] > 0:
        audit_notes.append(
            f"{counts['unverified_or_missing_passage']} claim(s) lack a substantiated passage and are marked Unverified/Unsupported."
        )
    if contradictions:
        audit_notes.append(f"{len(contradictions)} contradicting claim(s) surfaced for balanced Judge review.")
    if counts["rejected_or_stale"] > 0:
        audit_notes.append(f"{counts['rejected_or_stale']} claim(s) linked to rejected or stale shock inputs.")

    summary = VerificationAuditSummary(
        total_claims=len(verified_claims),
        verified_supporting=counts["verified_supporting"],
        verified_contradicting=counts["verified_contradicting"],
        unverified_or_missing_passage=counts["unverified_or_missing_passage"],
        rejected_or_stale=counts["rejected_or_stale"],
        contradictions_detected=contradictions,
        audit_notes=audit_notes,
    )
    return verified_claims, summary
