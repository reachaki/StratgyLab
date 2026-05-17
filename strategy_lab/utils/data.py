from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd

from strategy_lab.core.permutation import OHLC_COLUMNS


def load_ohlc(path: str | Path) -> pd.DataFrame:
    source = Path(path)
    if not source.exists():
        raise FileNotFoundError(f"Data file does not exist: {source}")

    suffix = source.suffix.lower()
    if suffix in {".parquet", ".pq"}:
        data = pd.read_parquet(source)
    elif suffix == ".csv":
        data = pd.read_csv(source)
        data = _maybe_set_datetime_index(data)
    else:
        raise ValueError("Supported data formats are .csv, .parquet, and .pq.")

    data = normalize_ohlc(data)
    return data


def normalize_ohlc(data: pd.DataFrame) -> pd.DataFrame:
    result = data.copy()
    result.columns = [str(column).strip().lower() for column in result.columns]
    missing = set(OHLC_COLUMNS).difference(result.columns)
    if missing:
        raise ValueError(f"Data is missing OHLC columns: {sorted(missing)}.")

    result = result.sort_index()
    result = result.loc[~result.index.duplicated(keep="last")]
    for column in OHLC_COLUMNS:
        result[column] = result[column].astype(float)
    return result


def generate_synthetic_ohlc(
    *,
    n_bars: int = 2_500,
    seed: int = 42,
    start_price: float = 10_000.0,
    start: str = "2016-01-01",
    freq: str = "h",
) -> pd.DataFrame:
    if n_bars <= 1:
        raise ValueError("n_bars must be greater than 1.")
    if start_price <= 0.0:
        raise ValueError("start_price must be positive.")

    rng = np.random.default_rng(seed)
    index = pd.date_range(start=start, periods=n_bars, freq=freq)

    seasonal = np.sin(np.linspace(0.0, 8.0 * np.pi, n_bars))
    volatility = np.where(seasonal > 0.0, 0.010, 0.004)
    drift = 0.00005 + 0.0002 * np.sign(seasonal)
    log_returns = drift + volatility * rng.standard_normal(n_bars)
    close = start_price * np.exp(np.cumsum(log_returns))

    open_gap = 0.0015 * rng.standard_normal(n_bars)
    open_price = np.empty(n_bars, dtype=float)
    open_price[0] = start_price
    open_price[1:] = close[:-1] * np.exp(open_gap[1:])

    intrabar_noise = np.abs(0.003 + 0.006 * rng.standard_normal(n_bars))
    high = np.maximum(open_price, close) * np.exp(intrabar_noise)
    low = np.minimum(open_price, close) * np.exp(-intrabar_noise)

    return pd.DataFrame(
        {
            "open": open_price,
            "high": high,
            "low": low,
            "close": close,
        },
        index=index,
    )


def tail_bars(data: pd.DataFrame, max_bars: int | None) -> pd.DataFrame:
    if max_bars is None:
        return data.copy()
    if max_bars <= 0:
        raise ValueError("max_bars must be positive when provided.")
    return data.tail(max_bars).copy()


def _maybe_set_datetime_index(data: pd.DataFrame) -> pd.DataFrame:
    result = data.copy()
    lower_to_original = {str(column).strip().lower(): column for column in result.columns}
    for candidate in ("datetime", "timestamp", "date", "time"):
        if candidate in lower_to_original:
            original = lower_to_original[candidate]
            result[original] = pd.to_datetime(result[original])
            result = result.set_index(original)
            break
    return result
