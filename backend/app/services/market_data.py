"""Replaceable market-data adapter with yfinance implementation and strict freshness checks."""

from __future__ import annotations

import logging
import os
import re
import tempfile
import time
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import yfinance as yf

from ..schemas import (
    Company,
    CompanyResearchBundle,
    EvidenceSource,
    FreshnessStatus,
    MarketDataPoint,
    PriceBar,
)

logger = logging.getLogger(__name__)

TICKER_PATTERN = re.compile(r"^(\^NSEI|\^BSESN|[A-Z0-9&\-]{1,18}(\.(NS|BO))?)$")

SUPPORTED_COMPANIES: list[Company] = [
    Company(
        ticker="TCS.NS",
        name="Tata Consultancy Services Limited",
        exchange="NSE",
        sector="Information Technology",
        industry="IT Services & Consulting",
        summary="Indian multinational IT services and consulting company headquartered in Mumbai.",
    ),
    Company(
        ticker="RELIANCE.NS",
        name="Reliance Industries Limited",
        exchange="NSE",
        sector="Energy",
        industry="Oil, Gas, Retail & Digital Services",
        summary="Diversified Indian conglomerate spanning energy, petrochemicals, retail, and telecom (Jio).",
    ),
    Company(
        ticker="HDFCBANK.NS",
        name="HDFC Bank Limited",
        exchange="NSE",
        sector="Financial Services",
        industry="Private Sector Banking",
        summary="Major Indian private sector bank offering retail, wholesale, and treasury banking.",
    ),
    Company(
        ticker="INFY.NS",
        name="Infosys Limited",
        exchange="NSE",
        sector="Information Technology",
        industry="IT Services & Consulting",
        summary="Global digital services and consulting enterprise headquartered in Bengaluru.",
    ),
    Company(
        ticker="ICICIBANK.NS",
        name="ICICI Bank Limited",
        exchange="NSE",
        sector="Financial Services",
        industry="Private Sector Banking",
        summary="Leading Indian private-sector bank with retail, corporate, and digital banking operations.",
    ),
    Company(
        ticker="BHARTIARTL.NS",
        name="Bharti Airtel Limited",
        exchange="NSE",
        sector="Communication Services",
        industry="Telecommunications",
        summary="Indian multinational telecommunications services company operating across mobile and broadband.",
    ),
    Company(
        ticker="ITC.NS",
        name="ITC Limited",
        exchange="NSE",
        sector="Consumer Defensive",
        industry="FMCG, Hotels & Agri-Business",
        summary="Diversified Indian enterprise across FMCG, paperboards, agribusiness, and hospitality.",
    ),
    Company(
        ticker="LT.NS",
        name="Larsen & Toubro Limited",
        exchange="NSE",
        sector="Industrials",
        industry="Engineering & Construction",
        summary="Indian multinational EPC projects, infrastructure, hi-tech manufacturing, and services conglomerate.",
    ),
    Company(
        ticker="SUNPHARMA.NS",
        name="Sun Pharmaceutical Industries Limited",
        exchange="NSE",
        sector="Healthcare",
        industry="Specialty & Generic Pharmaceuticals",
        summary="India's largest pharmaceutical company with domestic and international specialty generics.",
    ),
    Company(
        ticker="TATAMOTORS.NS",
        name="Tata Motors Limited",
        exchange="NSE",
        sector="Consumer Cyclical",
        industry="Automobiles & Commercial Vehicles",
        summary="Indian automotive manufacturer spanning passenger vehicles, EVs, commercial vehicles, and JLR.",
    ),
    Company(
        ticker="WIPRO.NS",
        name="Wipro Limited",
        exchange="NSE",
        sector="Information Technology",
        industry="IT Services & Consulting",
        summary="Global information technology, consulting, and business process services company.",
    ),
    Company(
        ticker="SBIN.NS",
        name="State Bank of India",
        exchange="NSE",
        sector="Financial Services",
        industry="Public Sector Banking",
        summary="India's largest public-sector commercial bank by assets and branch network.",
    ),
]

COMPANY_INDEX: dict[str, Company] = {c.ticker: c for c in SUPPORTED_COMPANIES}

YFINANCE_ATTRIBUTION = "Yahoo Finance via yfinance (unofficial third-party feed; not an official NSE/BSE exchange API)"
YFINANCE_LIMITATION = (
    "Data is retrieved via yfinance for educational research only. Quotes and fundamentals may be delayed, "
    "incomplete, or unavailable outside exchange hours, and must not be treated as a live NSE/BSE order-book feed."
)


def normalize_ticker(raw_ticker: str) -> str:
    """Normalize and validate an Indian equity ticker symbol."""
    cleaned = raw_ticker.strip().upper()
    if not TICKER_PATTERN.match(cleaned):
        raise ValueError(
            "Invalid ticker format. Use an NSE/BSE ticker such as TCS.NS, RELIANCE.NS, or TATAMOTORS.BO."
        )
    if "." not in cleaned and not cleaned.startswith("^"):
        cleaned = f"{cleaned}.NS"
    return cleaned


def is_valid_http_url(url: str | None) -> bool:
    """Validate URL format safely without making external requests."""
    if not url or not isinstance(url, str):
        return False
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return False
    return parsed.scheme in {"http", "https"} and bool(parsed.netloc)


def classify_observation_freshness(observation_iso: str | None, retrieval_dt: datetime) -> FreshnessStatus:
    """Classify freshness conservatively from observation timestamp; never claim live NSE feed."""
    if not observation_iso:
        return "unavailable"
    try:
        obs_dt = datetime.fromisoformat(observation_iso.replace("Z", "+00:00"))
        if obs_dt.tzinfo is None:
            obs_dt = obs_dt.replace(tzinfo=timezone.utc)
        age_hours = (retrieval_dt - obs_dt).total_seconds() / 3600.0
        if age_hours <= 48:
            # Daily bar / Yahoo quote is at best delayed/historical EOD, never advertised as real-time NSE feed
            return "delayed"
        if age_hours <= 24 * 14:
            return "historical"
        return "stale"
    except ValueError:
        return "historical"


class MarketDataAdapter(ABC):
    """Abstract interface allowing replacement of yfinance with an authorized market data provider."""

    adapter_name: str = "abstract"

    @abstractmethod
    def get_supported_companies(self) -> list[Company]:
        raise NotImplementedError

    @abstractmethod
    def fetch_company_research(self, ticker: str, period: str = "6mo") -> CompanyResearchBundle:
        raise NotImplementedError

    @abstractmethod
    def fetch_latest_close(self, ticker: str) -> tuple[float | None, str | None, str | None]:
        """Return (price_inr, observation_timestamp, sector_if_known)."""
        raise NotImplementedError


def configure_yfinance_cache() -> str | None:
    """Point yfinance TzCache/CookieCache/ISINCache to a writable temp folder for serverless runtimes."""
    candidates = []
    if os.getenv("VERCEL") or os.getenv("VERCEL_ENV"):
        candidates.append("/tmp/py-yfinance")
    candidates.append(str(Path(tempfile.gettempdir()) / "py-yfinance"))

    for path_str in candidates:
        try:
            Path(path_str).mkdir(parents=True, exist_ok=True)
            if os.access(path_str, os.W_OK):
                if hasattr(yf, "set_cache_location"):
                    yf.set_cache_location(path_str)
                return path_str
        except OSError:
            continue
    return None


class YFinanceMarketDataAdapter(MarketDataAdapter):
    """Market data adapter backed by Yahoo Finance via yfinance."""

    adapter_name = "yfinance"

    def __init__(self, cache_ttl_seconds: int = 120) -> None:
        self.cache_ttl_seconds = cache_ttl_seconds
        self._cache: dict[tuple[str, str], tuple[float, CompanyResearchBundle]] = {}
        self.yfinance_cache_dir = configure_yfinance_cache()

    def get_supported_companies(self) -> list[Company]:
        return list(SUPPORTED_COMPANIES)

    def fetch_latest_close(self, ticker: str) -> tuple[float | None, str | None, str | None]:
        normalized = normalize_ticker(ticker)
        bundle = self.fetch_company_research(normalized, period="1mo")
        if bundle.latest_price and isinstance(bundle.latest_price.value, (int, float)):
            return (
                float(bundle.latest_price.value),
                bundle.latest_price.observation_timestamp,
                bundle.company.sector,
            )
        return None, None, bundle.company.sector

    def fetch_company_research(self, ticker: str, period: str = "6mo") -> CompanyResearchBundle:
        normalized = normalize_ticker(ticker)
        cache_key = (normalized, period)
        now_monotonic = time.monotonic()
        cached = self._cache.get(cache_key)
        if cached and (now_monotonic - cached[0]) < self.cache_ttl_seconds:
            return cached[1]

        retrieval_dt = datetime.now(timezone.utc)
        retrieval_iso = retrieval_dt.isoformat()
        base_company = COMPANY_INDEX.get(
            normalized,
            Company(
                ticker=normalized,
                name=normalized,
                exchange="BSE" if normalized.endswith(".BO") else "NSE",
                sector="Unknown",
                is_supported_default=False,
            ),
        )

        warnings: list[str] = []
        price_bars: list[PriceBar] = []
        metrics: list[MarketDataPoint] = []
        sources: list[EvidenceSource] = []
        latest_price_point: MarketDataPoint | None = None
        company = base_company.model_copy()

        try:
            yf_ticker = yf.Ticker(normalized)
            hist = yf_ticker.history(period=period, interval="1d", auto_adjust=False)

            if hist is not None and not hist.empty:
                for idx, row in hist.iterrows():
                    try:
                        close_val = float(row["Close"])
                    except (KeyError, TypeError, ValueError):
                        continue
                    date_str = idx.strftime("%Y-%m-%d") if hasattr(idx, "strftime") else str(idx)[:10]
                    price_bars.append(
                        PriceBar(
                            date=date_str,
                            open=round(float(row["Open"]), 2) if "Open" in row and row["Open"] == row["Open"] else None,
                            high=round(float(row["High"]), 2) if "High" in row and row["High"] == row["High"] else None,
                            low=round(float(row["Low"]), 2) if "Low" in row and row["Low"] == row["Low"] else None,
                            close=round(close_val, 2),
                            volume=int(row["Volume"]) if "Volume" in row and row["Volume"] == row["Volume"] else None,
                        )
                    )

                if price_bars:
                    last_bar = price_bars[-1]
                    obs_iso = f"{last_bar.date}T15:30:00+05:30"
                    freshness = classify_observation_freshness(obs_iso, retrieval_dt)
                    latest_price_point = MarketDataPoint(
                        instrument_id=normalized,
                        metric="last_close_price",
                        label="Latest Daily Close",
                        value=last_bar.close,
                        unit="INR",
                        source=YFINANCE_ATTRIBUTION,
                        observation_timestamp=obs_iso,
                        retrieval_timestamp=retrieval_iso,
                        data_period="1d_close",
                        freshness_status=freshness,
                        note="Daily close bar; not a real-time tick feed.",
                    )
                    metrics.append(latest_price_point)

                    if len(price_bars) >= 2:
                        first_close = price_bars[0].close
                        if first_close > 0:
                            period_ret = round(((last_bar.close - first_close) / first_close) * 100.0, 2)
                            metrics.append(
                                MarketDataPoint(
                                    instrument_id=normalized,
                                    metric="period_price_change_pct",
                                    label=f"{period.upper()} Price Return",
                                    value=period_ret,
                                    unit="%",
                                    source=YFINANCE_ATTRIBUTION,
                                    observation_timestamp=obs_iso,
                                    retrieval_timestamp=retrieval_iso,
                                    data_period=period,
                                    freshness_status="historical",
                                )
                            )

                    sources.append(
                        EvidenceSource(
                            source_id="SRC-MKT-PRICE",
                            title=f"{normalized} Historical Daily Price Series ({period})",
                            url=f"https://finance.yahoo.com/quote/{normalized}",
                            url_valid=True,
                            publisher="Yahoo Finance (yfinance)",
                            publication_date=last_bar.date,
                            retrieval_timestamp=retrieval_iso,
                            source_type="market_data",
                            retrieval_status="retrieved",
                            excerpt=(
                                f"Latest retrieved daily close for {normalized} on {last_bar.date} is "
                                f"INR {last_bar.close:.2f} over {len(price_bars)} trading sessions ({period})."
                            ),
                            limitations=[
                                "Unofficial Yahoo Finance feed via yfinance; delayed/EOD historical bars, not live NSE tick data."
                            ],
                        )
                    )
            else:
                warnings.append(f"No historical price bars returned by yfinance for {normalized}.")

            # Attempt to retrieve company profile & fundamental snapshot
            info: dict[str, Any] = {}
            try:
                raw_info = yf_ticker.info
                if isinstance(raw_info, dict):
                    info = raw_info
            except Exception as exc:  # noqa: BLE001
                logger.warning("yfinance info lookup failed for %s: %s", normalized, exc)
                warnings.append("Fundamental metadata unavailable from yfinance at retrieval time.")

            if info:
                company = Company(
                    ticker=normalized,
                    name=str(info.get("longName") or info.get("shortName") or base_company.name),
                    exchange="BSE" if normalized.endswith(".BO") else "NSE",
                    sector=str(info.get("sector") or base_company.sector),
                    industry=str(info.get("industry") or base_company.industry or "") or None,
                    currency=str(info.get("currency") or "INR"),
                    summary=str(info.get("longBusinessSummary") or base_company.summary or "")[:600] or None,
                    is_supported_default=base_company.is_supported_default,
                )
                obs_ts = latest_price_point.observation_timestamp if latest_price_point else retrieval_iso
                fundamental_specs = [
                    ("marketCap", "market_cap", "Market Capitalization", "INR"),
                    ("trailingPE", "trailing_pe", "Trailing P/E Ratio", "x"),
                    ("forwardPE", "forward_pe", "Forward P/E Ratio", "x"),
                    ("priceToBook", "price_to_book", "Price / Book", "x"),
                    ("returnOnEquity", "roe", "Return on Equity", "ratio"),
                    ("debtToEquity", "debt_to_equity", "Debt / Equity", "%"),
                    ("dividendYield", "dividend_yield", "Dividend Yield", "ratio"),
                    ("fiftyTwoWeekHigh", "high_52w", "52-Week High", "INR"),
                    ("fiftyTwoWeekLow", "low_52w", "52-Week Low", "INR"),
                ]
                extracted_summary_parts: list[str] = []
                for info_key, metric_key, label, unit in fundamental_specs:
                    val = info.get(info_key)
                    if isinstance(val, (int, float)) and val == val:
                        display_val: float = round(float(val), 4) if unit == "ratio" else round(float(val), 2)
                        if unit == "ratio":
                            display_val = round(float(val) * 100.0, 2)
                            unit_out = "%"
                        else:
                            unit_out = unit
                        metrics.append(
                            MarketDataPoint(
                                instrument_id=normalized,
                                metric=metric_key,
                                label=label,
                                value=display_val,
                                unit=unit_out,
                                source=YFINANCE_ATTRIBUTION,
                                observation_timestamp=obs_ts,
                                retrieval_timestamp=retrieval_iso,
                                data_period="snapshot",
                                freshness_status="delayed",
                            )
                        )
                        extracted_summary_parts.append(f"{label}: {display_val} {unit_out}")

                if extracted_summary_parts:
                    sources.append(
                        EvidenceSource(
                            source_id="SRC-MKT-FUND",
                            title=f"{company.name} ({normalized}) Fundamental Snapshot",
                            url=f"https://finance.yahoo.com/quote/{normalized}/key-statistics",
                            url_valid=True,
                            publisher="Yahoo Finance (yfinance)",
                            publication_date=retrieval_iso[:10],
                            retrieval_timestamp=retrieval_iso,
                            source_type="market_data",
                            retrieval_status="retrieved",
                            excerpt="; ".join(extracted_summary_parts[:6]),
                            limitations=[
                                "Snapshot ratios depend on third-party aggregator coverage and may lag official NSE/BSE quarterly filings."
                            ],
                        )
                    )

            # Attempt to retrieve recent news items with original URLs
            raw_news: list[dict[str, Any]] = []
            try:
                news_val = yf_ticker.news
                if isinstance(news_val, list):
                    raw_news = news_val[:6]
            except Exception as exc:  # noqa: BLE001
                logger.warning("yfinance news lookup failed for %s: %s", normalized, exc)
                warnings.append("Recent news feed unavailable from yfinance.")

            for idx, item in enumerate(raw_news, start=1):
                content = item.get("content") if isinstance(item.get("content"), dict) else item
                title = str(content.get("title") or "").strip()
                if not title:
                    continue
                canonical = content.get("canonicalUrl") if isinstance(content.get("canonicalUrl"), dict) else {}
                click_through = content.get("clickThroughUrl") if isinstance(content.get("clickThroughUrl"), dict) else {}
                url = str(
                    canonical.get("url")
                    or click_through.get("url")
                    or item.get("link")
                    or ""
                ).strip() or None
                provider_obj = content.get("provider") if isinstance(content.get("provider"), dict) else {}
                publisher = str(
                    provider_obj.get("displayName")
                    or item.get("publisher")
                    or "Unknown Publisher"
                ).strip()
                pub_date = content.get("pubDate") or item.get("providerPublishTime")
                if isinstance(pub_date, (int, float)):
                    pub_date_str = datetime.fromtimestamp(pub_date, tz=timezone.utc).isoformat()
                elif pub_date:
                    pub_date_str = str(pub_date)
                else:
                    pub_date_str = None
                summary_text = str(content.get("summary") or content.get("description") or "").strip()
                url_ok = is_valid_http_url(url)
                sources.append(
                    EvidenceSource(
                        source_id=f"SRC-NEWS-{idx}",
                        title=title,
                        url=url if url_ok else None,
                        url_valid=url_ok,
                        publisher=publisher,
                        publication_date=pub_date_str,
                        retrieval_timestamp=retrieval_iso,
                        source_type="news",
                        retrieval_status="retrieved" if summary_text else "metadata_only",
                        excerpt=summary_text[:500] if summary_text else None,
                        limitations=[
                            "Headline/summary only via Yahoo Finance RSS; full article text was not fetched or independently fact-checked."
                        ],
                    )
                )

        except Exception as exc:  # noqa: BLE001
            logger.warning("Market data retrieval error for %s: %s", normalized, exc)
            warnings.append(
                f"Market data provider error while querying {normalized}: live/historical quotes could not be retrieved."
            )

        if price_bars and metrics:
            data_status = "available"
            overall_freshness = latest_price_point.freshness_status if latest_price_point else "historical"
        elif price_bars or metrics or sources:
            data_status = "partial"
            overall_freshness = latest_price_point.freshness_status if latest_price_point else "historical"
        else:
            data_status = "unavailable"
            overall_freshness = "unavailable"
            warnings.append(
                "No market price or fundamental records were retrieved. Analysis must explicitly disclose missing market data."
            )

        # Always add curated exchange reference note if we know the company (so links to official NSE/BSE portals exist without pretending we scraped filings)
        nse_symbol = normalized.replace(".NS", "").replace(".BO", "")
        sources.append(
            EvidenceSource(
                source_id="SRC-REF-NSE",
                title=f"NSE India Corporate Filings Portal — {nse_symbol}",
                url=f"https://www.nseindia.com/get-quotes/equity?symbol={nse_symbol}",
                url_valid=True,
                publisher="National Stock Exchange of India (Reference Portal)",
                publication_date=None,
                retrieval_timestamp=retrieval_iso,
                source_type="curated_reference",
                retrieval_status="metadata_only",
                excerpt=None,
                limitations=[
                    "External reference link only; SignalDesk AI did not scrape live NSE filings in this request."
                ],
            )
        )

        bundle = CompanyResearchBundle(
            company=company,
            retrieved_at=retrieval_iso,
            data_status=data_status,
            freshness_status=overall_freshness,
            source_attribution=YFINANCE_ATTRIBUTION,
            source_limitation_note=YFINANCE_LIMITATION,
            period=period,
            latest_price=latest_price_point,
            metrics=metrics,
            price_history=price_bars,
            sources=sources,
            warnings=warnings,
        )
        self._cache[cache_key] = (now_monotonic, bundle)
        return bundle
