"""SQLite persistence layer for SignalDesk AI."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from .config import get_settings
from .schemas import MarketShockEvent, PortfolioUpdateRequest, ResearchRun, RiskLimit, PortfolioHoldingInput


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Database:
    """Lightweight SQLite store for research runs, market shocks, and paper portfolio state."""

    def __init__(self, db_path: str | None = None) -> None:
        self.db_path = db_path or get_settings().database_path
        Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self.init_schema()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(self.db_path, timeout=10.0)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def init_schema(self) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS research_runs (
                    run_id TEXT PRIMARY KEY,
                    ticker TEXT NOT NULL,
                    company_name TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    status TEXT NOT NULL,
                    mode TEXT NOT NULL,
                    shock_event_id TEXT,
                    payload_json TEXT NOT NULL
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_runs_ticker_created ON research_runs (ticker, created_at DESC)"
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS market_shock_events (
                    event_id TEXT PRIMARY KEY,
                    ticker TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    disposition TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS portfolios (
                    portfolio_id TEXT PRIMARY KEY,
                    updated_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                )
                """
            )
            # Ensure default paper portfolio exists
            row = conn.execute(
                "SELECT portfolio_id FROM portfolios WHERE portfolio_id = ?",
                ("default",),
            ).fetchone()
            if row is None:
                default_portfolio = PortfolioUpdateRequest(
                    name="SignalDesk Paper Portfolio",
                    starting_capital=1_000_000.0,
                    holdings=[
                        PortfolioHoldingInput(
                            ticker="TCS.NS",
                            name="Tata Consultancy Services Limited",
                            sector="Information Technology",
                            quantity=40,
                            average_cost=3850.0,
                        ),
                        PortfolioHoldingInput(
                            ticker="HDFCBANK.NS",
                            name="HDFC Bank Limited",
                            sector="Financial Services",
                            quantity=110,
                            average_cost=1620.0,
                        ),
                        PortfolioHoldingInput(
                            ticker="RELIANCE.NS",
                            name="Reliance Industries Limited",
                            sector="Energy",
                            quantity=90,
                            average_cost=1280.0,
                        ),
                    ],
                    risk_limits=RiskLimit(
                        max_position_weight_pct=25.0,
                        max_sector_weight_pct=40.0,
                        max_drawdown_pct=15.0,
                    ),
                )
                conn.execute(
                    "INSERT INTO portfolios (portfolio_id, updated_at, payload_json) VALUES (?, ?, ?)",
                    ("default", _utc_now(), default_portfolio.model_dump_json()),
                )

    def save_research_run(self, run: ResearchRun) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO research_runs
                (run_id, ticker, company_name, created_at, status, mode, shock_event_id, payload_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    run.run_id,
                    run.ticker,
                    run.company_name,
                    run.created_at,
                    run.status,
                    run.mode,
                    run.shock_event_id,
                    run.model_dump_json(),
                ),
            )

    def get_research_run(self, run_id: str) -> ResearchRun | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT payload_json FROM research_runs WHERE run_id = ?",
                (run_id,),
            ).fetchone()
        if not row:
            return None
        return ResearchRun.model_validate_json(row["payload_json"])

    def list_research_runs(self, ticker: str | None = None, limit: int = 20) -> list[ResearchRun]:
        with self._connect() as conn:
            if ticker:
                rows = conn.execute(
                    """
                    SELECT payload_json FROM research_runs
                    WHERE ticker = ?
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (ticker.upper(), limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT payload_json FROM research_runs
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (limit,),
                ).fetchall()
        return [ResearchRun.model_validate_json(r["payload_json"]) for r in rows]

    def save_shock_event(self, event: MarketShockEvent) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO market_shock_events
                (event_id, ticker, created_at, disposition, payload_json)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    event.event_id,
                    event.ticker,
                    event.created_at,
                    event.verification.disposition,
                    event.model_dump_json(),
                ),
            )

    def list_shock_events(self, ticker: str | None = None, limit: int = 20) -> list[MarketShockEvent]:
        with self._connect() as conn:
            if ticker:
                rows = conn.execute(
                    """
                    SELECT payload_json FROM market_shock_events
                    WHERE ticker = ?
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (ticker.upper(), limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT payload_json FROM market_shock_events
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (limit,),
                ).fetchall()
        return [MarketShockEvent.model_validate_json(r["payload_json"]) for r in rows]

    def get_portfolio(self, portfolio_id: str = "default") -> tuple[PortfolioUpdateRequest, str]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT payload_json, updated_at FROM portfolios WHERE portfolio_id = ?",
                (portfolio_id,),
            ).fetchone()
        if not row:
            raise KeyError(f"Portfolio '{portfolio_id}' not found")
        return PortfolioUpdateRequest.model_validate_json(row["payload_json"]), str(row["updated_at"])

    def save_portfolio(
        self, portfolio: PortfolioUpdateRequest, portfolio_id: str = "default"
    ) -> str:
        updated_at = _utc_now()
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO portfolios (portfolio_id, updated_at, payload_json)
                VALUES (?, ?, ?)
                """,
                (portfolio_id, updated_at, json.dumps(portfolio.model_dump())),
            )
        return updated_at
