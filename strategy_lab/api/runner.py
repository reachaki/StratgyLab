from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from typing import Any

import numpy as np
import pandas as pd

from strategy_lab.api.models import BacktestRequest, BacktestSettings, StrategyFlowSpec
from strategy_lab.builder.compiler import (
    NoCodeCompiledStrategy,
    calculate_indicator,
    generate_strategy_code,
    validate_acyclic_graph,
)
from strategy_lab.core.backtest import BacktestConfig, run_backtest
from strategy_lab.core.permutation import get_permutation, permutation_p_value

UK_BANK_RATE_HISTORY: tuple[tuple[str, float], ...] = (
    ("2000-01-13", 5.75),
    ("2000-02-10", 6.00),
    ("2001-02-08", 5.75),
    ("2001-04-05", 5.50),
    ("2001-05-10", 5.25),
    ("2001-08-02", 5.00),
    ("2001-09-18", 4.75),
    ("2001-10-04", 4.50),
    ("2001-11-08", 4.00),
    ("2003-02-06", 3.75),
    ("2003-07-10", 3.50),
    ("2003-11-06", 3.75),
    ("2004-02-05", 4.00),
    ("2004-05-06", 4.25),
    ("2004-06-10", 4.50),
    ("2004-08-05", 4.75),
    ("2005-08-04", 4.50),
    ("2006-08-03", 4.75),
    ("2006-11-09", 5.00),
    ("2007-01-11", 5.25),
    ("2007-05-10", 5.50),
    ("2007-07-05", 5.75),
    ("2007-12-06", 5.50),
    ("2008-02-07", 5.25),
    ("2008-04-10", 5.00),
    ("2008-10-08", 4.50),
    ("2008-11-06", 3.00),
    ("2008-12-04", 2.00),
    ("2009-01-08", 1.50),
    ("2009-02-05", 1.00),
    ("2009-03-05", 0.50),
    ("2016-08-04", 0.25),
    ("2017-11-02", 0.50),
    ("2018-08-02", 0.75),
    ("2020-03-11", 0.25),
    ("2020-03-19", 0.10),
    ("2021-12-16", 0.25),
    ("2022-02-03", 0.50),
    ("2022-03-17", 0.75),
    ("2022-05-05", 1.00),
    ("2022-06-16", 1.25),
    ("2022-08-04", 1.75),
    ("2022-09-22", 2.25),
    ("2022-11-03", 3.00),
    ("2022-12-15", 3.50),
    ("2023-02-02", 4.00),
    ("2023-03-23", 4.25),
    ("2023-05-11", 4.50),
    ("2023-06-22", 5.00),
    ("2023-08-03", 5.25),
    ("2024-08-01", 5.00),
    ("2024-11-07", 4.75),
    ("2025-02-06", 4.50),
    ("2025-05-08", 4.25),
    ("2025-08-07", 4.00),
    ("2025-12-18", 3.75),
)


def normalize_react_flow_spec(flow: StrategyFlowSpec) -> dict[str, Any]:
    nodes: list[dict[str, Any]] = []
    for node in flow.nodes:
        nodes.append(
            {
                "id": node.id,
                "type": node.data.block_type,
                "label": node.data.label,
                "x": int(node.position.x // 120),
                "y": int(node.position.y // 90),
                "w": 3,
                "h": 2,
                "params": dict(node.data.params),
            }
        )

    edges: list[dict[str, Any]] = []
    for edge in flow.edges:
        data_label = edge.data.label if edge.data is not None else None
        data_branch = edge.data.branch if edge.data is not None else None
        label = edge.label or data_label or data_branch or "true"
        source_handle = edge.source_handle or data_branch or label
        edges.append(
            {
                "id": edge.id,
                "source": edge.source,
                "target": edge.target,
                "source_handle": source_handle,
                "target_handle": edge.target_handle or "",
                "label": label,
            }
        )

    return {
        "name": flow.name,
        "description": flow.description,
        "nodes": nodes,
        "edges": edges,
        "risk": dict(flow.risk),
    }


def compile_strategy(flow: StrategyFlowSpec) -> tuple[dict[str, Any], str]:
    spec = normalize_react_flow_spec(flow)
    validate_acyclic_graph(spec)
    validate_flow_references(spec)
    return spec, generate_strategy_code(spec)


def validate_flow_references(spec: dict[str, Any]) -> None:
    indicator_ids = {
        str(node["id"])
        for node in spec.get("nodes", [])
        if str(node.get("type", "")).startswith("indicator.")
    }

    for node in spec.get("nodes", []):
        node_type = str(node.get("type", ""))
        label = str(node.get("label", node.get("id", "condition")))
        params = dict(node.get("params", {}))

        if node_type == "condition.crossover":
            left = str(params.get("left") or params.get("left_id") or "")
            right = str(params.get("right") or params.get("right_id") or "")
            if left not in indicator_ids or right not in indicator_ids:
                raise ValueError(
                    f'Crossover "{label}" needs real indicator blocks. '
                    "Click the Crossover block and choose Left line and Right line."
                )

        if node_type == "condition.compare":
            left = str(params.get("left") or params.get("left_id") or "")
            right = params.get("right", params.get("right_id", params.get("value", 0.0)))
            right_is_indicator = isinstance(right, str) and right in indicator_ids
            right_is_number = _is_number_like(right)
            if left not in indicator_ids or not (right_is_indicator or right_is_number):
                raise ValueError(
                    f'Compare "{label}" has an invalid value. '
                    "Choose indicator blocks or a numeric threshold in the block editor."
                )


def _is_number_like(value: Any) -> bool:
    try:
        float(value)
    except (TypeError, ValueError):
        return False
    return True


def dataframe_from_request(request: BacktestRequest) -> pd.DataFrame:
    if request.data:
        rows = [bar.model_dump() for bar in request.data]
        data = pd.DataFrame(rows)
        data["date"] = pd.to_datetime(data["date"], utc=True).dt.tz_convert(None)
        data = data.set_index("date").sort_index()
        if "volume" not in data:
            data["volume"] = 0.0
        return data[["open", "high", "low", "close", "volume"]].astype(float)
    if request.market.source == "yfinance":
        return download_yfinance_ohlcv(
            symbol=request.market.symbol,
            start=request.market.start,
            end=request.market.end,
            interval=request.market.interval,
        )
    return make_demo_ohlcv(seed=request.settings.seed)


def download_yfinance_ohlcv(
    *,
    symbol: str,
    start: str,
    end: str | None,
    interval: str,
) -> pd.DataFrame:
    clean_symbol = symbol.split(",")[0].strip().upper()
    if not clean_symbol:
        raise ValueError("Market symbol is required. Example: SPY, AAPL, BTC-USD.")

    try:
        import yfinance as yf
    except ImportError as exc:
        raise RuntimeError("yfinance is not installed. Install project requirements to use live market data.") from exc

    raw = yf.download(
        clean_symbol,
        start=start or None,
        end=end or None,
        interval=interval,
        auto_adjust=False,
        progress=False,
        threads=False,
    )
    if raw.empty:
        raise ValueError(
            f"No market data returned for {clean_symbol} from {start or 'default start'} "
            f"to {end or 'latest'} at interval {interval}."
        )

    if isinstance(raw.columns, pd.MultiIndex):
        raw.columns = raw.columns.get_level_values(0)

    rename_map = {str(column).lower().replace(" ", "_"): column for column in raw.columns}
    required = {
        "open": rename_map.get("open"),
        "high": rename_map.get("high"),
        "low": rename_map.get("low"),
        "close": rename_map.get("close"),
    }
    if any(column is None for column in required.values()):
        raise ValueError(f"Downloaded data for {clean_symbol} did not contain OHLC columns.")

    volume_column = rename_map.get("volume")
    data = pd.DataFrame(
        {
            "open": raw[required["open"]],
            "high": raw[required["high"]],
            "low": raw[required["low"]],
            "close": raw[required["close"]],
            "volume": raw[volume_column] if volume_column is not None else 0.0,
        },
        index=pd.to_datetime(raw.index).tz_localize(None),
    )
    data = data.sort_index().dropna(subset=["open", "high", "low", "close"])
    if len(data) < 20:
        raise ValueError(f"Only {len(data)} bars were downloaded for {clean_symbol}; choose a longer date range.")
    return data.astype(float)


def make_demo_ohlcv(*, rows: int = 520, seed: int = 42) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range(end=pd.Timestamp.today().normalize(), periods=rows)
    drift = 0.00035
    cycle = 0.0015 * np.sin(np.linspace(0.0, 10.0 * np.pi, rows))
    noise = rng.normal(0.0, 0.012, rows)
    log_returns = drift + cycle + noise
    close = 100.0 * np.exp(np.cumsum(log_returns))
    open_ = close * np.exp(rng.normal(0.0, 0.002, rows))
    spread = np.abs(rng.normal(0.006, 0.002, rows))
    high = np.maximum(open_, close) * (1.0 + spread)
    low = np.minimum(open_, close) * (1.0 - spread)
    volume = rng.integers(800_000, 2_000_000, rows)
    return pd.DataFrame(
        {
            "open": open_,
            "high": high,
            "low": low,
            "close": close,
            "volume": volume.astype(float),
        },
        index=dates,
    )


def strategy_requires_training_window(spec: dict[str, Any]) -> bool:
    nodes_by_id = {str(node.get("id", "")): node for node in spec.get("nodes", [])}
    edges = normalize_api_edges(spec.get("edges", []))
    action_edges = [
        edge
        for edge in edges
        if str(nodes_by_id.get(edge["target"], {}).get("type", "")).startswith("action.")
    ]
    if not action_edges:
        return True
    for edge in action_edges:
        source_type = str(nodes_by_id.get(edge["source"], {}).get("type", ""))
        if not source_type.startswith("trigger."):
            return True
    return False


def normalize_api_edges(edges: list[dict[str, Any]]) -> list[dict[str, str]]:
    return [
        {
            "source": str(edge.get("source", "")),
            "target": str(edge.get("target", "")),
        }
        for edge in edges
    ]


def walkforward_backtest_for_api(
    strategy: NoCodeCompiledStrategy,
    data: pd.DataFrame,
    train_window: int,
    train_step: int,
    *,
    config: BacktestConfig,
):
    positions = pd.Series(0.0, index=data.index, name="position")
    for test_start in range(train_window, len(data), train_step):
        train_start = max(0, test_start - train_window)
        test_end = min(test_start + train_step, len(data))
        train_slice = data.iloc[train_start:test_start].copy()
        visible_data = data.iloc[:test_end].copy()

        fitted = strategy.clone()
        fitted.optimize(train_slice)
        segment_signals = fitted.generate_signals(visible_data).reindex(visible_data.index).fillna(0.0)
        positions.iloc[test_start:test_end] = segment_signals.iloc[test_start:test_end].astype(float)

    return run_backtest(data, positions, config=config)


async def run_validation_stream(request: BacktestRequest) -> AsyncIterator[dict[str, Any]]:
    try:
        spec, code = compile_strategy(request.strategy)
    except ValueError as exc:
        yield {"type": "compile_error", "message": str(exc)}
        return

    data = dataframe_from_request(request)
    settings = request.settings
    strategy = NoCodeCompiledStrategy(spec)
    config = BacktestConfig(
        transaction_cost_bps=settings.transaction_cost_bps,
        periods_per_year=settings.periods_per_year,
    )

    yield {
        "type": "started",
        "message": (
            f"Compiled visual strategy and started walk-forward validation on "
            f"{request.market.symbol.upper()} {request.market.interval} data."
            if request.market.source == "yfinance"
            else "Compiled visual strategy and started walk-forward validation on demo data."
        ),
        "python_code": code,
        "strategy": spec["name"],
        "bars": len(data),
        "market": request.market.model_dump(),
    }

    positions = pd.Series(0.0, index=data.index, name="position")
    action_events = pd.DataFrame(
        columns=["action", "size", "node_id", "source_node_id", "source_type", "label"]
    ).rename_axis("time")
    train_window = settings.train_window if strategy_requires_training_window(spec) else 0
    total_folds = int(np.ceil((len(data) - train_window) / settings.train_step))

    for fold, test_start in enumerate(range(train_window, len(data), settings.train_step), start=1):
        train_start = max(0, test_start - train_window)
        test_end = min(test_start + settings.train_step, len(data))
        train_slice = data.iloc[train_start:test_start].copy()
        visible_data = data.iloc[:test_end].copy()

        fitted = strategy.clone()
        params = fitted.optimize(train_slice)
        segment_signals = fitted.generate_signals(visible_data).reindex(visible_data.index).fillna(0.0)
        segment_events = fitted.generate_action_events(visible_data)
        positions.iloc[test_start:test_end] = segment_signals.iloc[test_start:test_end].astype(float)
        if not segment_events.empty:
            test_index = data.index[test_start:test_end]
            fold_events = segment_events.loc[segment_events.index.isin(test_index)]
            if not fold_events.empty:
                action_events = fold_events.copy() if action_events.empty else pd.concat([action_events, fold_events])

        partial_positions = positions.iloc[:test_end]
        partial_action_events = action_events.loc[action_events.index.isin(visible_data.index)] if not action_events.empty else action_events
        partial_result = run_backtest(visible_data, partial_positions, config=config)
        drawdown = partial_result.equity_curve / partial_result.equity_curve.cummax() - 1.0
        partial_metrics = add_money_metrics(
            partial_result.metrics,
            partial_result.strategy_returns,
            partial_positions,
            settings,
            partial_action_events,
        )

        yield {
            "type": "walk_forward_fold",
            "fold": fold,
            "total_folds": total_folds,
            "train_start": data.index[train_start].isoformat() if train_window > 0 else None,
            "train_end": data.index[test_start - 1].isoformat() if train_window > 0 else None,
            "test_start": data.index[test_start].isoformat(),
            "test_end": data.index[test_end - 1].isoformat(),
            "params": params,
            "metrics": sanitize_metrics(partial_metrics),
            "chart": build_chart_payload(
                visible_data,
                spec,
                partial_positions,
                partial_result.equity_curve,
                drawdown,
                partial_result.strategy_returns,
                settings,
                partial_action_events,
            ),
        }
        await asyncio.sleep(0)

    final_result = run_backtest(data, positions, config=config)
    final_drawdown = final_result.equity_curve / final_result.equity_curve.cummax() - 1.0
    final_metrics = add_money_metrics(
        final_result.metrics,
        final_result.strategy_returns,
        positions,
        settings,
        action_events,
    )
    capital_deployed = float(final_metrics.get("max_invested_value") or 0.0) > 1e-9
    real_metric = float(final_metrics.get(settings.objective_metric, np.nan))
    if not capital_deployed:
        real_metric = 0.0
    yield {
        "type": "walk_forward_complete",
        "metrics": sanitize_metrics(final_metrics),
        "objective_metric": settings.objective_metric,
        "objective_value": safe_float(real_metric),
        "chart": build_chart_payload(
            data,
            spec,
            positions,
            final_result.equity_curve,
            final_drawdown,
            final_result.strategy_returns,
            settings,
            action_events,
        ),
    }

    if settings.run_permutation and settings.n_permutations > 0:
        if capital_deployed:
            async for update in run_permutation_stream(strategy, data, settings, config, real_metric, train_window):
                yield update
        else:
            yield {
                "type": "permutation_complete",
                "objective_metric": settings.objective_metric,
                "real_value": 0.0,
                "distribution": [0.0 for _ in range(settings.n_permutations)],
                "p_value": 1.0,
                "message": "Permutation variation skipped because no capital was deployed.",
            }

    yield {"type": "complete", "message": "Strategy Lab validation complete."}


async def run_permutation_stream(
    strategy: NoCodeCompiledStrategy,
    data: pd.DataFrame,
    settings: BacktestSettings,
    config: BacktestConfig,
    real_metric: float,
    train_window: int | None = None,
) -> AsyncIterator[dict[str, Any]]:
    rng = np.random.default_rng(settings.seed)
    values: list[float] = []
    effective_train_window = settings.train_window if train_window is None else train_window
    start_index = max(effective_train_window - 1, 0)
    for idx in range(settings.n_permutations):
        permuted = get_permutation(data, start_index=start_index, rng=rng)
        result = walkforward_backtest_for_api(
            strategy,
            permuted,
            effective_train_window,
            settings.train_step,
            config=config,
        )
        value = float(result.metrics.get(settings.objective_metric, np.nan))
        values.append(value)
        p_value = permutation_p_value(
            real_metric,
            values,
            two_sided=settings.two_sided_permutation,
            log_summary=False,
        )
        yield {
            "type": "permutation_update",
            "permutation": idx + 1,
            "total_permutations": settings.n_permutations,
            "objective_metric": settings.objective_metric,
            "latest_value": safe_float(value),
            "real_value": safe_float(real_metric),
            "p_value_so_far": safe_float(p_value),
            "distribution": [safe_float(item) for item in values],
        }
        await asyncio.sleep(0)

    yield {
        "type": "permutation_complete",
        "objective_metric": settings.objective_metric,
        "real_value": safe_float(real_metric),
        "distribution": [safe_float(item) for item in values],
        "p_value": safe_float(
            permutation_p_value(
                real_metric,
                values,
                two_sided=settings.two_sided_permutation,
            )
        ),
    }


def build_chart_payload(
    data: pd.DataFrame,
    spec: dict[str, Any],
    positions: pd.Series,
    equity: pd.Series,
    drawdown: pd.Series,
    strategy_returns: pd.Series,
    settings: BacktestSettings,
    action_events: pd.DataFrame | None = None,
) -> dict[str, Any]:
    deposits = recurring_deposit_schedule(data.index, settings)
    account_value, invested_value, cash_value, cash_interest = account_ledger_curves(
        strategy_returns,
        positions,
        settings.initial_capital,
        deposits,
        action_events,
        settings,
    )
    indicators = build_indicator_payload(data, spec)
    trade_markers = build_trade_markers(data, positions, action_events, settings, invested_value)
    starting_capital = float(max(settings.initial_capital, 0.0))
    cumulative_contributions = (deposits.cumsum() + starting_capital).rename("cash_contributions")
    return {
        "price": [
            {
                "time": idx.isoformat(),
                "open": safe_float(row["open"]),
                "high": safe_float(row["high"]),
                "low": safe_float(row["low"]),
                "close": safe_float(row["close"]),
                "volume": safe_float(row["volume"]),
            }
            for idx, row in data.iterrows()
        ],
        "indicators": indicators,
        "trades": trade_markers,
        "equity": series_points(equity),
        "drawdown": series_points(drawdown),
        "account_value": series_points(account_value),
        "cash_contributions": series_points(cumulative_contributions),
        "invested_value": series_points(invested_value),
        "cash_value": series_points(cash_value),
        "cash_interest_earned": series_points(cash_interest),
    }


def add_money_metrics(
    metrics: dict[str, float],
    strategy_returns: pd.Series,
    positions: pd.Series,
    settings: BacktestSettings,
    action_events: pd.DataFrame | None = None,
) -> dict[str, float]:
    deposits = recurring_deposit_schedule(strategy_returns.index, settings)
    account, invested, cash, cash_interest = account_ledger_curves(
        strategy_returns,
        positions,
        settings.initial_capital,
        deposits,
        action_events,
        settings,
    )
    starting_capital = float(max(settings.initial_capital, 0.0))
    total_contributed = float(starting_capital + deposits.sum())
    final_account = float(account.iloc[-1]) if not account.empty else float(settings.initial_capital)
    final_invested = float(invested.iloc[-1]) if not invested.empty else 0.0
    final_cash = float(cash.iloc[-1]) if not cash.empty else starting_capital
    total_cash_interest = float(cash_interest.iloc[-1]) if not cash_interest.empty else 0.0
    max_invested = float(invested.max()) if not invested.empty else 0.0
    net_profit = final_account - total_contributed
    money_return = net_profit / total_contributed if total_contributed > 0.0 else 0.0
    enriched = dict(metrics)
    if max_invested <= 1e-9:
        enriched.update(
            {
                "total_return": 0.0,
                "sharpe": 0.0,
                "sortino": 0.0,
                "max_drawdown": 0.0,
                "calmar": 0.0,
                "profit_factor": 0.0,
                "win_rate": 0.0,
                "exposure": 0.0,
            }
        )
    enriched.update(
        {
            "final_account_value": final_account,
            "final_invested_value": final_invested,
            "final_cash_value": final_cash,
            "cash_interest_earned": total_cash_interest,
            "max_invested_value": max_invested,
            "total_contributed": total_contributed,
            "net_profit": net_profit,
            "money_return": money_return,
        }
    )
    return enriched


def recurring_deposit_schedule(index: pd.Index, settings: BacktestSettings) -> pd.Series:
    deposits = pd.Series(0.0, index=index, name="deposit")
    amount = float(settings.recurring_deposit_amount or 0.0)
    frequency = settings.recurring_deposit_frequency
    if amount <= 0.0 or frequency == "none" or len(index) <= 1:
        return deposits

    dates = pd.DatetimeIndex(index)
    if frequency == "daily":
        deposits.iloc[1:] = amount
        return deposits

    if frequency == "weekly":
        periods = dates.to_period("W")
    elif frequency == "monthly":
        periods = dates.to_period("M")
    elif frequency == "yearly":
        periods = dates.to_period("Y")
    else:
        return deposits

    period_changed = pd.Series(periods, index=index).ne(pd.Series(periods, index=index).shift(1))
    period_changed.iloc[0] = False
    deposits.loc[period_changed] = amount
    return deposits


def account_value_curve(
    strategy_returns: pd.Series,
    initial_capital: float,
    deposits: pd.Series,
    *,
    log_returns: bool = True,
) -> pd.Series:
    aligned_returns, aligned_deposits = strategy_returns.align(deposits, join="right")
    clean_returns = aligned_returns.fillna(0.0).astype(float)
    clean_deposits = aligned_deposits.fillna(0.0).astype(float)
    account = float(max(initial_capital, 0.0))
    values: list[float] = []
    for idx, bar_return in clean_returns.items():
        growth = float(np.exp(bar_return)) if log_returns else float(1.0 + bar_return)
        account *= growth
        account += float(clean_deposits.loc[idx])
        values.append(account)
    return pd.Series(values, index=clean_returns.index, name="account_value")


def account_ledger_curves(
    strategy_returns: pd.Series,
    positions: pd.Series,
    initial_capital: float,
    deposits: pd.Series,
    action_events: pd.DataFrame | None,
    settings: BacktestSettings,
    *,
    log_returns: bool = True,
) -> tuple[pd.Series, pd.Series, pd.Series, pd.Series]:
    clean_returns = strategy_returns.reindex(deposits.index).fillna(0.0).astype(float)
    clean_positions = positions.reindex(deposits.index).ffill().fillna(0.0).astype(float)
    clean_deposits = deposits.reindex(deposits.index).fillna(0.0).astype(float)
    dca_buy_dates = dca_action_dates(action_events, settings)
    position_changed = clean_positions.diff().abs().fillna(clean_positions.abs()) > 0.0

    cash_interest_rates = annual_cash_interest_rates(clean_returns.index, settings)
    elapsed_years = elapsed_years_between_bars(clean_returns.index)
    cash = float(max(initial_capital, 0.0))
    invested = 0.0
    total_cash_interest = 0.0
    account_values: list[float] = []
    invested_values: list[float] = []
    cash_values: list[float] = []
    cash_interest_values: list[float] = []

    for position_number, (idx, bar_return) in enumerate(clean_returns.items()):
        growth = interest_growth_factor(float(cash_interest_rates.iloc[position_number]), float(elapsed_years.iloc[position_number]))
        if cash > 0.0 and growth != 1.0:
            interest = cash * (growth - 1.0)
            cash += interest
            total_cash_interest += interest
        cash += float(clean_deposits.loc[idx])
        target_position = float(clean_positions.loc[idx])
        should_rebalance = bool(position_changed.loc[idx]) or idx in dca_buy_dates

        if should_rebalance:
            total_before_return = cash + invested
            target_exposure = abs(target_position)
            desired_invested = total_before_return * target_exposure
            invested = min(total_before_return, max(0.0, desired_invested))
            cash = max(0.0, total_before_return - invested)

        exposure = abs(target_position)
        if invested != 0.0 and exposure > 0.0:
            adjusted_return = float(bar_return) / exposure
            growth = float(np.exp(adjusted_return)) if log_returns else float(1.0 + adjusted_return)
            invested *= growth

        account = cash + invested
        account_values.append(account)
        invested_values.append(invested)
        cash_values.append(cash)
        cash_interest_values.append(total_cash_interest)

    return (
        pd.Series(account_values, index=clean_returns.index, name="account_value"),
        pd.Series(invested_values, index=clean_returns.index, name="invested_value"),
        pd.Series(cash_values, index=clean_returns.index, name="cash_value"),
        pd.Series(cash_interest_values, index=clean_returns.index, name="cash_interest_earned"),
    )


def annual_cash_interest_rates(index: pd.Index, settings: BacktestSettings) -> pd.Series:
    if getattr(settings, "cash_interest_mode", "manual") == "uk_base_rate":
        return uk_bank_rate_series(index)
    return pd.Series(float(settings.cash_interest_annual_pct or 0.0), index=index, name="cash_interest_annual_pct")


def uk_bank_rate_series(index: pd.Index) -> pd.Series:
    if len(index) == 0:
        return pd.Series(dtype=float, name="cash_interest_annual_pct")

    dates = pd.DatetimeIndex(pd.to_datetime(index)).tz_localize(None)
    changes = pd.Series(
        [rate for _, rate in UK_BANK_RATE_HISTORY],
        index=pd.to_datetime([date for date, _ in UK_BANK_RATE_HISTORY]),
        name="cash_interest_annual_pct",
        dtype=float,
    ).sort_index()
    aligned = changes.reindex(changes.index.union(dates)).sort_index().ffill().bfill().reindex(dates)
    return pd.Series(aligned.to_numpy(dtype=float), index=index, name="cash_interest_annual_pct")


def elapsed_years_between_bars(index: pd.Index) -> pd.Series:
    if len(index) == 0:
        return pd.Series(dtype=float, name="elapsed_years")
    dates = pd.DatetimeIndex(pd.to_datetime(index)).tz_localize(None)
    elapsed_days = dates.to_series(index=index).diff().dt.total_seconds().fillna(0.0) / 86_400.0
    elapsed_days = elapsed_days.clip(lower=0.0)
    return (elapsed_days / 365.25).rename("elapsed_years")


def interest_growth_factor(annual_pct: float, elapsed_years: float) -> float:
    if elapsed_years <= 0.0 or annual_pct == 0.0:
        return 1.0
    return float(max(0.0, 1.0 + annual_pct / 100.0) ** elapsed_years)


def dca_action_dates(action_events: pd.DataFrame | None, settings: BacktestSettings) -> set[Any]:
    if (
        action_events is None
        or action_events.empty
        or float(settings.recurring_deposit_amount or 0.0) <= 0.0
    ):
        return set()
    if not {"source_type", "action"}.issubset(action_events.columns):
        return set()
    events = action_events[
        (action_events["source_type"].astype(str) == "trigger.recurring_deposit")
        & (action_events["action"].astype(str).isin(["enter_long", "enter_short"]))
    ]
    return set(events.index)


def account_allocation_curves(account_value: pd.Series, positions: pd.Series) -> tuple[pd.Series, pd.Series]:
    aligned_positions = positions.reindex(account_value.index).ffill().fillna(0.0).astype(float)
    exposure = aligned_positions.abs()
    invested = (account_value * exposure).rename("invested_value")
    cash = (account_value - invested).rename("cash_value")
    return invested, cash


def build_indicator_payload(data: pd.DataFrame, spec: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    payload: dict[str, list[dict[str, Any]]] = {}
    for node in spec.get("nodes", []):
        node_type = str(node.get("type", ""))
        if not node_type.startswith("indicator."):
            continue
        series = calculate_indicator(data, node_type, dict(node.get("params", {})))
        payload[str(node["id"])] = [
            {
                "time": idx.isoformat(),
                "value": safe_float(value),
                "label": str(node.get("label", node["id"])),
            }
            for idx, value in series.items()
        ]
    return payload


def build_trade_markers(
    data: pd.DataFrame,
    positions: pd.Series,
    action_events: pd.DataFrame | None = None,
    settings: BacktestSettings | None = None,
    invested_value: pd.Series | None = None,
) -> list[dict[str, Any]]:
    aligned = positions.reindex(data.index).fillna(0.0)
    changes = aligned.diff().fillna(aligned)
    markers: list[dict[str, Any]] = []
    for idx, change in changes.items():
        if change == 0.0:
            continue
        price = float(data.loc[idx, "close"])
        new_position = float(aligned.loc[idx])
        if new_position > 0.0:
            if invested_value is not None and float(invested_value.reindex(data.index).fillna(0.0).loc[idx]) <= 0.0:
                continue
            marker_type = "entry_long"
        elif new_position < 0.0:
            if invested_value is not None and float(invested_value.reindex(data.index).fillna(0.0).loc[idx]) <= 0.0:
                continue
            marker_type = "entry_short"
        else:
            marker_type = "exit"
        markers.append({"time": idx.isoformat(), "price": safe_float(price), "type": marker_type})
    markers.extend(build_action_trade_markers(data, action_events, settings, invested_value))
    return dedupe_trade_markers(markers)


def build_action_trade_markers(
    data: pd.DataFrame,
    action_events: pd.DataFrame | None,
    settings: BacktestSettings | None = None,
    invested_value: pd.Series | None = None,
) -> list[dict[str, Any]]:
    if action_events is None or action_events.empty:
        return []
    recurring_amount = float(settings.recurring_deposit_amount) if settings is not None else 0.0
    if recurring_amount <= 0.0:
        return []
    markers: list[dict[str, Any]] = []
    aligned_invested = invested_value.reindex(data.index).fillna(0.0) if invested_value is not None else None
    for idx, row in action_events.iterrows():
        if idx not in data.index:
            continue
        if aligned_invested is not None and float(aligned_invested.loc[idx]) <= 0.0:
            continue
        if str(row.get("source_type", "")) != "trigger.recurring_deposit":
            continue
        action = str(row.get("action", ""))
        if action == "enter_long":
            marker_type = "entry_long"
        elif action == "enter_short":
            marker_type = "entry_short"
        elif action == "exit":
            marker_type = "exit"
        else:
            continue
        markers.append(
            {
                "time": idx.isoformat(),
                "price": safe_float(float(data.loc[idx, "close"])),
                "type": marker_type,
            }
        )
    return markers


def dedupe_trade_markers(markers: list[dict[str, Any]]) -> list[dict[str, Any]]:
    seen: set[tuple[str, str]] = set()
    unique: list[dict[str, Any]] = []
    for marker in sorted(markers, key=lambda item: str(item["time"])):
        key = (str(marker["time"]), str(marker["type"]))
        if key in seen:
            continue
        seen.add(key)
        unique.append(marker)
    return unique


def series_points(series: pd.Series) -> list[dict[str, Any]]:
    return [{"time": idx.isoformat(), "value": safe_float(value)} for idx, value in series.items()]


def sanitize_metrics(metrics: dict[str, float]) -> dict[str, float | None]:
    return {key: safe_float(value) for key, value in metrics.items()}


def safe_float(value: Any) -> float | None:
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return None
    if not np.isfinite(numeric):
        return None
    return numeric
