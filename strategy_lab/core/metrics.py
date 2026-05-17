from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass

import numpy as np
import pandas as pd


@dataclass(frozen=True, slots=True)
class MetricsConfig:
    periods_per_year: float | None = None
    log_returns: bool = True


def forward_returns(
    data: pd.DataFrame,
    *,
    price_col: str = "close",
    log_returns: bool = True,
) -> pd.Series:
    if price_col not in data.columns:
        raise ValueError(f"Data is missing price column {price_col!r}.")
    prices = data[price_col].astype(float)
    if (prices <= 0.0).any():
        raise ValueError("Prices must be strictly positive to calculate returns.")

    if log_returns:
        return np.log(prices).diff().shift(-1).rename("forward_return")
    return prices.pct_change().shift(-1).rename("forward_return")


def strategy_returns(
    positions: pd.Series,
    fwd_returns: pd.Series,
    *,
    transaction_cost_bps: float = 0.0,
) -> pd.Series:
    if transaction_cost_bps < 0.0:
        raise ValueError("transaction_cost_bps cannot be negative.")

    aligned_positions, aligned_returns = positions.align(fwd_returns, join="right")
    clean_positions = aligned_positions.fillna(0.0).astype(float)
    clean_returns = aligned_returns.astype(float)
    returns = (clean_positions * clean_returns).rename("strategy_return")

    if transaction_cost_bps > 0.0:
        turnover = clean_positions.diff().abs()
        if len(turnover) > 0:
            turnover.iloc[0] = abs(clean_positions.iloc[0])
        cost = turnover.fillna(0.0) * (transaction_cost_bps / 10_000.0)
        returns = returns - cost

    return returns


def equity_curve(returns: pd.Series, *, log_returns: bool = True) -> pd.Series:
    clean = returns.fillna(0.0).astype(float)
    if log_returns:
        return np.exp(clean.cumsum()).rename("equity")
    return (1.0 + clean).cumprod().rename("equity")


def calculate_metrics(
    returns: pd.Series,
    *,
    positions: pd.Series | None = None,
    config: MetricsConfig | None = None,
) -> dict[str, float]:
    cfg = config or MetricsConfig()
    clean = returns.replace([np.inf, -np.inf], np.nan).dropna().astype(float)
    if clean.empty:
        return _empty_metrics()

    wins = clean[clean > 0.0]
    losses = clean[clean < 0.0]
    gross_profit = float(wins.sum())
    gross_loss = float(abs(losses.sum()))
    profit_factor = _safe_profit_factor(gross_profit, gross_loss)
    mean_return = float(clean.mean())
    volatility = float(clean.std(ddof=1)) if len(clean) > 1 else float("nan")
    downside = clean[clean < 0.0]
    downside_std = float(downside.std(ddof=1)) if len(downside) > 1 else float("nan")
    annualizer = float(np.sqrt(cfg.periods_per_year)) if cfg.periods_per_year else 1.0

    sharpe = _safe_ratio(mean_return, volatility) * annualizer
    sortino = _safe_ratio(mean_return, downside_std) * annualizer
    equity = equity_curve(clean, log_returns=cfg.log_returns)
    max_dd = max_drawdown(equity)
    total_return = float(equity.iloc[-1] - 1.0)
    annualized_return = _annualized_return(total_return, len(clean), cfg.periods_per_year)
    calmar = _safe_ratio(annualized_return, abs(max_dd))

    trade_count = float("nan")
    exposure = float("nan")
    if positions is not None:
        aligned_positions = positions.reindex(clean.index).fillna(0.0).astype(float)
        turnover = aligned_positions.diff().abs()
        if len(turnover) > 0:
            turnover.iloc[0] = abs(aligned_positions.iloc[0])
        trade_count = float((turnover > 0.0).sum())
        exposure = float((aligned_positions != 0.0).mean())

    return {
        "total_return": total_return,
        "annualized_return": annualized_return,
        "profit_factor": profit_factor,
        "sharpe": sharpe,
        "sortino": sortino,
        "max_drawdown": max_dd,
        "calmar": calmar,
        "win_rate": float((clean > 0.0).mean()),
        "mean_return": mean_return,
        "volatility": volatility,
        "gross_profit": gross_profit,
        "gross_loss": gross_loss,
        "num_bars": float(len(clean)),
        "num_trades": trade_count,
        "exposure": exposure,
    }


def max_drawdown(equity: pd.Series) -> float:
    if equity.empty:
        return float("nan")
    running_max = equity.cummax()
    drawdowns = equity / running_max - 1.0
    return float(drawdowns.min())


def metric_value(metrics: Mapping[str, float], name: str) -> float:
    if name not in metrics:
        available = ", ".join(sorted(metrics))
        raise KeyError(f"Metric {name!r} not found. Available metrics: {available}.")
    return float(metrics[name])


def _safe_profit_factor(gross_profit: float, gross_loss: float) -> float:
    if gross_loss == 0.0:
        return float("inf") if gross_profit > 0.0 else float("nan")
    return gross_profit / gross_loss


def _safe_ratio(numerator: float, denominator: float) -> float:
    if denominator == 0.0:
        return float("inf") if numerator > 0.0 else float("nan")
    if np.isnan(denominator):
        return float("nan")
    return numerator / denominator


def _annualized_return(
    total_return: float,
    n_periods: int,
    periods_per_year: float | None,
) -> float:
    if not periods_per_year or n_periods <= 0:
        return float("nan")
    terminal_equity = 1.0 + total_return
    if terminal_equity <= 0.0:
        return -1.0
    years = n_periods / periods_per_year
    return float(terminal_equity ** (1.0 / years) - 1.0)


def _empty_metrics() -> dict[str, float]:
    keys = [
        "total_return",
        "annualized_return",
        "profit_factor",
        "sharpe",
        "sortino",
        "max_drawdown",
        "calmar",
        "win_rate",
        "mean_return",
        "volatility",
        "gross_profit",
        "gross_loss",
        "num_bars",
        "num_trades",
        "exposure",
    ]
    return {key: float("nan") for key in keys}
