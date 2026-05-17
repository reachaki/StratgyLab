from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

from strategy_lab.core.metrics import MetricsConfig, calculate_metrics, equity_curve, forward_returns, strategy_returns


@dataclass(frozen=True, slots=True)
class BacktestConfig:
    price_col: str = "close"
    log_returns: bool = True
    transaction_cost_bps: float = 0.0
    periods_per_year: float | None = None


@dataclass(frozen=True, slots=True)
class BacktestResult:
    positions: pd.Series
    forward_returns: pd.Series
    strategy_returns: pd.Series
    equity_curve: pd.Series
    metrics: dict[str, float]
    config: BacktestConfig


def run_backtest(
    data: pd.DataFrame,
    positions: pd.Series,
    *,
    config: BacktestConfig | None = None,
) -> BacktestResult:
    cfg = config or BacktestConfig()
    aligned_positions = _validate_positions(data, positions)
    fwd_returns = forward_returns(data, price_col=cfg.price_col, log_returns=cfg.log_returns)
    strat_returns = strategy_returns(
        aligned_positions,
        fwd_returns,
        transaction_cost_bps=cfg.transaction_cost_bps,
    )
    curve = equity_curve(strat_returns, log_returns=cfg.log_returns)
    metrics = calculate_metrics(
        strat_returns,
        positions=aligned_positions,
        config=MetricsConfig(periods_per_year=cfg.periods_per_year, log_returns=cfg.log_returns),
    )
    return BacktestResult(
        positions=aligned_positions,
        forward_returns=fwd_returns,
        strategy_returns=strat_returns,
        equity_curve=curve,
        metrics=metrics,
        config=cfg,
    )


def _validate_positions(data: pd.DataFrame, positions: pd.Series) -> pd.Series:
    if not isinstance(positions, pd.Series):
        raise TypeError("positions must be a pandas Series.")
    aligned = positions.reindex(data.index)
    if aligned.isna().all():
        raise ValueError("positions do not overlap data index.")
    return aligned.fillna(0.0).astype(float).rename("position")
