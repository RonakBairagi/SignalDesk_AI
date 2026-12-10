"""SQLite persistence layer for SignalDesk AI."""

from __future__ import annotations

import json
import logging
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from pydantic import ValidationError

from .config import get_settings
from .schemas import (
    MarketShockEvent,
    PortfolioHoldingInput,
    PortfolioTransactionRecord,
    PortfolioUpdateRequest,
    ResearchRun,
    RiskLimit,
)

logger = logging.getLogger(__name__)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _default_portfolio_payload() -> PortfolioUpdateRequest:
    return PortfolioUpdateRequest(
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


class Database:
    """Lightweight SQLite store for research runs, market shocks, paper portfolio, and transactions."""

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
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS portfolio_transactions (
                    tx_id TEXT PRIMARY KEY,
                    portfolio_id TEXT NOT NULL,
                    ticker TEXT NOT NULL,
                    side TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    payload_json TEXT NOT NULL
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_tx_portfolio_created ON portfolio_transactions (portfolio_id, created_at DESC)"
            )
            # Atomic default seed (safe under concurrent serverless cold starts)
            conn.execute(
                "INSERT OR IGNORE INTO portfolios (portfolio_id, updated_at, payload_json) VALUES (?, ?, ?)",
                ("default", _utc_now(), _default_portfolio_payload().model_dump_json()),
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
        try:
            return ResearchRun.model_validate_json(row["payload_json"])
        except ValidationError as exc:
            logger.warning("Skipping corrupt research_run %s: %s", run_id, type(exc).__name__)
            return None

    def list_research_runs(self, ticker: str | None = None, limit: int = 20) -> list[ResearchRun]:
        with self._connect() as conn:
            if ticker:
                rows = conn.execute(
                    """
                    SELECT run_id, payload_json FROM research_runs
                    WHERE ticker = ?
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (ticker.upper(), limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT run_id, payload_json FROM research_runs
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (limit,),
                ).fetchall()
        runs: list[ResearchRun] = []
        for r in rows:
            try:
                runs.append(ResearchRun.model_validate_json(r["payload_json"]))
            except ValidationError as exc:
                logger.warning("Skipping incompatible stored run %s: %s", r["run_id"], type(exc).__name__)
        return runs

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
                    SELECT event_id, payload_json FROM market_shock_events
                    WHERE ticker = ?
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (ticker.upper(), limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT event_id, payload_json FROM market_shock_events
                    ORDER BY created_at DESC LIMIT ?
                    """,
                    (limit,),
                ).fetchall()
        events: list[MarketShockEvent] = []
        for r in rows:
            try:
                events.append(MarketShockEvent.model_validate_json(r["payload_json"]))
            except ValidationError as exc:
                logger.warning("Skipping incompatible shock event %s: %s", r["event_id"], type(exc).__name__)
        return events

    def get_portfolio(self, portfolio_id: str = "default") -> tuple[PortfolioUpdateRequest, str]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT payload_json, updated_at FROM portfolios WHERE portfolio_id = ?",
                (portfolio_id,),
            ).fetchone()
            if not row:
                now_iso = _utc_now()
                default_p = _default_portfolio_payload()
                conn.execute(
                    "INSERT OR IGNORE INTO portfolios (portfolio_id, updated_at, payload_json) VALUES (?, ?, ?)",
                    (portfolio_id, now_iso, default_p.model_dump_json()),
                )
                return default_p, now_iso
        try:
            return PortfolioUpdateRequest.model_validate_json(row["payload_json"]), str(row["updated_at"])
        except ValidationError:
            return _default_portfolio_payload(), str(row["updated_at"])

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

    def save_transaction(self, tx: PortfolioTransactionRecord) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO portfolio_transactions
                (tx_id, portfolio_id, ticker, side, created_at, payload_json)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    tx.tx_id,
                    tx.portfolio_id,
                    tx.ticker,
                    tx.side,
                    tx.created_at,
                    tx.model_dump_json(),
                ),
            )

    def list_transactions(
        self, portfolio_id: str = "default", limit: int = 50
    ) -> list[PortfolioTransactionRecord]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT tx_id, payload_json FROM portfolio_transactions
                WHERE portfolio_id = ?
                ORDER BY created_at DESC LIMIT ?
                """,
                (portfolio_id, limit),
            ).fetchall()
        out: list[PortfolioTransactionRecord] = []
        for r in rows:
            try:
                out.append(PortfolioTransactionRecord.model_validate_json(r["payload_json"]))
            except ValidationError as exc:
                logger.warning("Skipping incompatible tx %s: %s", r["tx_id"], type(exc).__name__)
        return out
