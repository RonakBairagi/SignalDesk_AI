"""Deterministic Paper Portfolio and Risk Lab calculations (no LLM arithmetic)."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
import uuid

from ..schemas import (
    LimitBreach,
    PortfolioEvaluation,
    PortfolioHoldingComputed,
    PortfolioHoldingInput,
    PortfolioPerformancePoint,
    PortfolioTransactionInput,
    PortfolioTransactionRecord,
    PortfolioUpdateRequest,
    SectorExposure,
    StressTestResult,
    StressTestScenarioInput,
)
from .market_data import COMPANY_INDEX, MarketDataAdapter, normalize_ticker


def compute_series_max_drawdown_pct(equity_series: list[float]) -> float | None:
    """Calculate maximum peak-to-trough percentage drawdown on a chronological equity series."""
    if len(equity_series) < 2:
        return None
    peak = equity_series[0]
    if peak <= 0:
        return None
    max_dd = 0.0
    for val in equity_series[1:]:
        if val > peak:
            peak = val
        elif peak > 0:
            dd = ((peak - val) / peak) * 100.0
            if dd > max_dd:
                max_dd = dd
    return round(max_dd, 2)


def evaluate_portfolio(
    portfolio_id: str,
    request: PortfolioUpdateRequest,
    updated_at: str,
    market_adapter: MarketDataAdapter | None = None,
    transactions: list[PortfolioTransactionRecord] | None = None,
) -> PortfolioEvaluation:
    """Evaluate holdings, weights, sector concentration, historical drawdown, and risk-limit breaches."""
    holdings_computed: list[PortfolioHoldingComputed] = []
    missing_price_tickers: list[str] = []
    warnings: list[str] = []

    total_cost_basis = 0.0
    priced_market_total = 0.0
    any_missing_price = False

    # Optional price history map for deterministic historical drawdown across priced holdings
    date_close_maps: dict[str, dict[str, float]] = {}

    for h in request.holdings:
        ticker = normalize_ticker(h.ticker)
        known_co = COMPANY_INDEX.get(ticker)
        display_name = h.name or (known_co.name if known_co else ticker)
        sector = h.sector if h.sector and h.sector != "Unknown" else (known_co.sector if known_co else "Unknown")

        cost_basis = round(h.quantity * h.average_cost, 2)
        total_cost_basis += cost_basis

        price: float | None = h.market_price
        price_source = "manual" if price is not None else "unavailable"
        price_ts: str | None = None

        if price is None and market_adapter is not None:
            try:
                fetched_price, fetched_ts, fetched_sector = market_adapter.fetch_latest_close(ticker)
                if fetched_price is not None:
                    price = fetched_price
                    price_source = "market_data"
                    price_ts = fetched_ts
                if sector == "Unknown" and fetched_sector:
                    sector = fetched_sector
                bundle = market_adapter.fetch_company_research(ticker, period="3mo")
                if bundle.price_history:
                    date_close_maps[ticker] = {bar.date: bar.close for bar in bundle.price_history}
            except Exception:  # noqa: BLE001
                # Market adapter failure must never crash portfolio evaluation
                pass

        if price is None:
            any_missing_price = True
            missing_price_tickers.append(ticker)
            market_val = None
            unrealized_pnl = None
            unrealized_pnl_pct = None
        else:
            market_val = round(h.quantity * price, 2)
            priced_market_total += market_val
            unrealized_pnl = round(market_val - cost_basis, 2)
            unrealized_pnl_pct = round((unrealized_pnl / cost_basis) * 100.0, 2) if cost_basis > 0 else None

        holdings_computed.append(
            PortfolioHoldingComputed(
                ticker=ticker,
                name=display_name,
                sector=sector,
                quantity=h.quantity,
                average_cost=h.average_cost,
                market_price=price,
                price_source=price_source,  # type: ignore[arg-type]
                price_timestamp=price_ts,
                cost_basis=cost_basis,
                market_value=market_val,
                weight_of_capital_pct=None,
                weight_of_invested_pct=None,
                unrealized_pnl=unrealized_pnl,
                unrealized_pnl_pct=unrealized_pnl_pct,
                position_limit_breached=False,
            )
        )

    total_cost_basis = round(total_cost_basis, 2)
    cash_balance = round(request.starting_capital - total_cost_basis, 2)
    breaches: list[LimitBreach] = []

    if cash_balance < 0:
        warnings.append(
            f"Total cost basis (INR {total_cost_basis:,.2f}) exceeds starting capital (INR {request.starting_capital:,.2f})."
        )
        breaches.append(
            LimitBreach(
                rule="capital_exceeded",
                target="Total Cost Basis",
                actual_pct=round((total_cost_basis / request.starting_capital) * 100.0, 2),
                limit_pct=100.0,
                explanation="Cost basis of simulated holdings exceeds configured starting capital (negative cash balance).",
            )
        )

    total_market_value = round(priced_market_total, 2) if not any_missing_price else None
    total_equity = round(cash_balance + priced_market_total, 2) if not any_missing_price else None
    denominator_for_capital = total_equity if (total_equity and total_equity > 0) else request.starting_capital

    sector_totals: dict[str, float] = defaultdict(float)
    final_holdings: list[PortfolioHoldingComputed] = []

    for hc in holdings_computed:
        if hc.market_value is not None:
            w_cap = round((hc.market_value / denominator_for_capital) * 100.0, 2)
            w_inv = round((hc.market_value / priced_market_total) * 100.0, 2) if priced_market_total > 0 else 0.0
            breached = w_cap > request.risk_limits.max_position_weight_pct
            if breached:
                breaches.append(
                    LimitBreach(
                        rule="position_limit",
                        target=hc.ticker,
                        actual_pct=w_cap,
                        limit_pct=request.risk_limits.max_position_weight_pct,
                        explanation=(
                            f"{hc.ticker} position weight ({w_cap:.2f}% of equity) exceeds max position limit "
                            f"({request.risk_limits.max_position_weight_pct:.2f}%)."
                        ),
                    )
                )
            sector_totals[hc.sector] += hc.market_value
        else:
            w_cap = None
            w_inv = None
            breached = False

        final_holdings.append(
            hc.model_copy(
                update={
                    "weight_of_capital_pct": w_cap,
                    "weight_of_invested_pct": w_inv,
                    "position_limit_breached": breached,
                }
            )
        )

    sector_exposures: list[SectorExposure] = []
    for sector_name, sec_val in sorted(sector_totals.items(), key=lambda x: x[1], reverse=True):
        w_cap = round((sec_val / denominator_for_capital) * 100.0, 2)
        w_inv = round((sec_val / priced_market_total) * 100.0, 2) if priced_market_total > 0 else 0.0
        sec_breached = w_cap > request.risk_limits.max_sector_weight_pct
        if sec_breached:
            breaches.append(
                LimitBreach(
                    rule="sector_limit",
                    target=sector_name,
                    actual_pct=w_cap,
                    limit_pct=request.risk_limits.max_sector_weight_pct,
                    explanation=(
                        f"Sector '{sector_name}' exposure ({w_cap:.2f}% of equity) exceeds max sector limit "
                        f"({request.risk_limits.max_sector_weight_pct:.2f}%)."
                    ),
                )
            )
        sector_exposures.append(
            SectorExposure(
                sector=sector_name,
                market_value=round(sec_val, 2),
                weight_of_capital_pct=w_cap,
                weight_of_invested_pct=w_inv,
                sector_limit_breached=sec_breached,
            )
        )

    # Calculate 3-month historical portfolio drawdown and equity series if all holdings have historical series
    historical_dd: float | None = None
    performance_series: list[PortfolioPerformancePoint] = []
    if not final_holdings:
        drawdown_note = "No holdings in portfolio; historical drawdown is 0.00%."
        historical_dd = 0.0
    elif any_missing_price or any(h.ticker not in date_close_maps for h in final_holdings):
        drawdown_note = (
            "Historical drawdown unavailable because one or more holdings lack retrieved historical price series."
        )
    else:
        common_dates = sorted(
            set.intersection(*(set(date_close_maps[h.ticker].keys()) for h in final_holdings))
        )
        if len(common_dates) >= 2:
            equity_curve: list[float] = []
            for d in common_dates:
                inv = round(sum(h.quantity * date_close_maps[h.ticker][d] for h in final_holdings), 2)
                eq = round(cash_balance + inv, 2)
                equity_curve.append(eq)
                performance_series.append(
                    PortfolioPerformancePoint(
                        date=d,
                        equity=eq,
                        invested_value=inv,
                        cash_balance=round(cash_balance, 2),
                    )
                )
            historical_dd = compute_series_max_drawdown_pct(equity_curve)
            drawdown_note = (
                f"Computed across {len(common_dates)} overlapping historical trading sessions (3M yfinance closes) "
                "assuming constant current share quantities."
            )
            if historical_dd is not None and historical_dd > request.risk_limits.max_drawdown_pct:
                breaches.append(
                    LimitBreach(
                        rule="drawdown_limit",
                        target="3M Historical Backcast",
                        actual_pct=historical_dd,
                        limit_pct=request.risk_limits.max_drawdown_pct,
                        explanation=(
                            f"3M constant-share historical drawdown ({historical_dd:.2f}%) exceeds threshold "
                            f"({request.risk_limits.max_drawdown_pct:.2f}%)."
                        ),
                    )
                )
        else:
            drawdown_note = "Insufficient overlapping historical dates across holdings to compute drawdown."

    if missing_price_tickers:
        warnings.append(
            f"Market prices unavailable for: {', '.join(missing_price_tickers)}. Totals marked unavailable rather than fabricated."
        )

    total_unrealized = (
        round(priced_market_total - total_cost_basis, 2) if not any_missing_price else None
    )
    total_unrealized_pct = (
        round((total_unrealized / total_cost_basis) * 100.0, 2)
        if (total_unrealized is not None and total_cost_basis > 0)
        else None
    )

    limitations = [
        "Paper portfolio only: no live brokerage integration or order routing.",
        "Historical drawdown (when available) assumes static share quantities and ignores dividends, slippage, and taxes.",
        "Market prices come from unofficial yfinance daily closes or user-supplied overrides.",
    ]

    return PortfolioEvaluation(
        portfolio_id=portfolio_id,
        name=request.name,
        is_paper_only=True,
        currency="INR",
        starting_capital=request.starting_capital,
        total_cost_basis=total_cost_basis,
        total_market_value=total_market_value,
        cash_balance=cash_balance,
        total_equity=total_equity,
        total_unrealized_pnl=total_unrealized,
        total_unrealized_pnl_pct=total_unrealized_pct,
        historical_drawdown_pct=historical_dd,
        drawdown_basis_note=drawdown_note,
        holdings=final_holdings,
        sector_exposures=sector_exposures,
        risk_limits=request.risk_limits,
        breaches=breaches,
        performance_series=performance_series,
        transactions=list(transactions or []),
        missing_price_tickers=missing_price_tickers,
        warnings=warnings,
        limitations=limitations,
        updated_at=updated_at,
    )


def execute_portfolio_transaction(
    portfolio: PortfolioUpdateRequest,
    tx_input: PortfolioTransactionInput,
) -> tuple[PortfolioUpdateRequest, PortfolioTransactionRecord]:
    """Deterministically apply a simulated BUY or SELL trade to a paper portfolio."""
    ticker = normalize_ticker(tx_input.ticker)
    known_co = COMPANY_INDEX.get(ticker)
    qty = round(float(tx_input.quantity), 4)
    price = round(float(tx_input.price), 2)
    notional = round(qty * price, 2)

    current_cost_basis = sum(h.quantity * h.average_cost for h in portfolio.holdings)
    cash_available = round(portfolio.starting_capital - current_cost_basis, 2)

    holdings_list = list(portfolio.holdings)
    existing_idx = next(
        (idx for idx, h in enumerate(holdings_list) if normalize_ticker(h.ticker) == ticker),
        None,
    )

    if tx_input.side == "BUY":
        if notional > cash_available + 0.01:
            raise ValueError(
                f"Insufficient simulated cash (INR {cash_available:,.2f} available, "
                f"INR {notional:,.2f} required to buy {qty:g} {ticker})."
            )
        if existing_idx is not None:
            old = holdings_list[existing_idx]
            new_qty = round(old.quantity + qty, 4)
            new_avg = round(((old.quantity * old.average_cost) + notional) / new_qty, 2)
            holdings_list[existing_idx] = old.model_copy(
                update={
                    "quantity": new_qty,
                    "average_cost": new_avg,
                    "market_price": None,  # Reset manual override so live market adapter can refresh
                }
            )
        else:
            resolved_sector = (
                tx_input.sector
                if tx_input.sector and tx_input.sector != "Unknown"
                else (known_co.sector if known_co else "Unknown")
            )
            holdings_list.append(
                PortfolioHoldingInput(
                    ticker=ticker,
                    name=known_co.name if known_co else ticker,
                    sector=resolved_sector,
                    quantity=qty,
                    average_cost=price,
                    market_price=None,
                )
            )
    elif tx_input.side == "SELL":
        if existing_idx is None:
            raise ValueError(f"Cannot sell {ticker}: no existing position held in paper portfolio.")
        old = holdings_list[existing_idx]
        if qty > old.quantity + 1e-6:
            raise ValueError(
                f"Insufficient {ticker} shares to sell (held: {old.quantity:g}, requested: {qty:g})."
            )
        remaining = round(old.quantity - qty, 4)
        # Realized PnL proceeds adjust starting_capital cash pool when selling relative to cost basis
        realized_pnl = round((price - old.average_cost) * qty, 2)
        new_starting_capital = max(1000.0, round(portfolio.starting_capital + realized_pnl, 2))
        if remaining <= 1e-6:
            holdings_list.pop(existing_idx)
        else:
            holdings_list[existing_idx] = old.model_copy(update={"quantity": remaining})
        portfolio = portfolio.model_copy(update={"starting_capital": new_starting_capital})

    updated_portfolio = portfolio.model_copy(update={"holdings": holdings_list})
    tx_record = PortfolioTransactionRecord(
        tx_id=f"TX-{uuid.uuid4().hex[:10].upper()}",
        portfolio_id="default",
        ticker=ticker,
        side=tx_input.side,
        quantity=qty,
        price=price,
        total_amount=notional,
        created_at=datetime.now(timezone.utc).isoformat(),
        note=tx_input.note.strip() if tx_input.note else None,
    )
    return updated_portfolio, tx_record


def simulate_stress_test(
    evaluation: PortfolioEvaluation,
    scenario: StressTestScenarioInput,
) -> StressTestResult:
    """Run a deterministic hypothetical stress test with explicit simulated assumptions."""
    assumptions = [
        f"[SIMULATED SCENARIO] Broad equity shock applied uniformly: {scenario.broad_market_shock_pct:+.2f}%.",
    ]
    if scenario.target_sector and scenario.sector_extra_shock_pct != 0:
        assumptions.append(
            f"[SIMULATED SCENARIO] Additional sector shock on '{scenario.target_sector}': {scenario.sector_extra_shock_pct:+.2f}%."
        )
    assumptions.append("Cash balance assumed unchanged (0% return during shock). Transaction costs and margin calls excluded.")

    baseline_equity = evaluation.cash_balance
    stressed_equity = evaluation.cash_balance
    missing_tickers: list[str] = []
    stressed_positions: list[tuple[str, str, float]] = []

    for h in evaluation.holdings:
        if h.market_value is None:
            missing_tickers.append(h.ticker)
            continue
        baseline_equity += h.market_value
        total_shock_pct = scenario.broad_market_shock_pct
        if scenario.target_sector and h.sector.lower() == scenario.target_sector.lower():
            total_shock_pct += scenario.sector_extra_shock_pct
        factor = max(0.0, 1.0 + (total_shock_pct / 100.0))
        stressed_val = h.market_value * factor
        stressed_equity += stressed_val
        stressed_positions.append((h.ticker, h.sector, stressed_val))

    if missing_tickers:
        assumptions.append(
            f"Excluded holdings lacking market prices ({', '.join(missing_tickers)}) from stressed equity calculation."
        )

    baseline_equity = round(baseline_equity, 2)
    stressed_equity = round(stressed_equity, 2)
    impact_inr = round(stressed_equity - baseline_equity, 2)
    impact_pct = round((impact_inr / baseline_equity) * 100.0, 2) if baseline_equity > 0 else 0.0

    # Drawdown from higher of starting capital or baseline equity
    ref_peak = max(evaluation.starting_capital, baseline_equity)
    sim_drawdown = round(max(0.0, ((ref_peak - stressed_equity) / ref_peak) * 100.0), 2) if ref_peak > 0 else 0.0
    dd_breached = sim_drawdown > evaluation.risk_limits.max_drawdown_pct

    breaches: list[LimitBreach] = []
    if dd_breached:
        breaches.append(
            LimitBreach(
                rule="drawdown_limit",
                target=scenario.scenario_name,
                actual_pct=sim_drawdown,
                limit_pct=evaluation.risk_limits.max_drawdown_pct,
                explanation=(
                    f"Simulated stressed drawdown ({sim_drawdown:.2f}%) exceeds configured drawdown limit "
                    f"({evaluation.risk_limits.max_drawdown_pct:.2f}%)."
                ),
            )
        )

    if stressed_equity > 0:
        sector_after: dict[str, float] = defaultdict(float)
        for ticker, sector, sval in stressed_positions:
            w_pct = round((sval / stressed_equity) * 100.0, 2)
            if w_pct > evaluation.risk_limits.max_position_weight_pct:
                breaches.append(
                    LimitBreach(
                        rule="position_limit",
                        target=ticker,
                        actual_pct=w_pct,
                        limit_pct=evaluation.risk_limits.max_position_weight_pct,
                        explanation=f"Post-shock {ticker} weight ({w_pct:.2f}%) exceeds limit ({evaluation.risk_limits.max_position_weight_pct:.2f}%).",
                    )
                )
            sector_after[sector] += sval

        for sector, sval in sector_after.items():
            sw_pct = round((sval / stressed_equity) * 100.0, 2)
            if sw_pct > evaluation.risk_limits.max_sector_weight_pct:
                breaches.append(
                    LimitBreach(
                        rule="sector_limit",
                        target=sector,
                        actual_pct=sw_pct,
                        limit_pct=evaluation.risk_limits.max_sector_weight_pct,
                        explanation=f"Post-shock sector '{sector}' ({sw_pct:.2f}%) exceeds limit ({evaluation.risk_limits.max_sector_weight_pct:.2f}%).",
                    )
                )

    return StressTestResult(
        scenario_name=scenario.scenario_name,
        is_simulated=True,
        assumptions=assumptions,
        baseline_equity=baseline_equity,
        stressed_equity=stressed_equity,
        portfolio_impact_inr=impact_inr,
        portfolio_impact_pct=impact_pct,
        simulated_drawdown_from_capital_pct=sim_drawdown,
        drawdown_limit_breached=dd_breached,
        holdings_missing_price=missing_tickers,
        breaches_after_shock=breaches,
    )
