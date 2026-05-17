from __future__ import annotations

import logging
from collections.abc import Sequence
from typing import Literal, overload

import numpy as np
import pandas as pd

OHLC_COLUMNS: tuple[str, str, str, str] = ("open", "high", "low", "close")
ExtraColumnPolicy = Literal["drop", "copy"]
LOGGER = logging.getLogger(__name__)


def permutation_p_value(
    real_stat: float,
    perm_stats: Sequence[float] | np.ndarray,
    two_sided: bool = False,
    *,
    log_summary: bool = True,
) -> float:
    real = float(real_stat)
    perms = np.asarray(perm_stats, dtype=float)

    if two_sided:
        extreme_count = np.sum(np.abs(perms) >= abs(real))
    else:
        extreme_count = np.sum(perms >= real)

    p_value = float((float(extreme_count) + 1.0) / (len(perms) + 1.0))
    if log_summary:
        perm_mean = float(np.mean(perms)) if len(perms) else float("nan")
        LOGGER.info(
            "Permutation p-value: real_stat=%.6f, perm_mean=%.6f, p_value=%.6f, two_sided=%s",
            real,
            perm_mean,
            p_value,
            two_sided,
        )
    return p_value


@overload
def get_permutation(
    ohlc: pd.DataFrame,
    start_index: int = 0,
    seed: int | None = None,
    *,
    rng: np.random.Generator | None = None,
    extra_column_policy: ExtraColumnPolicy = "drop",
) -> pd.DataFrame:
    ...


@overload
def get_permutation(
    ohlc: Sequence[pd.DataFrame],
    start_index: int = 0,
    seed: int | None = None,
    *,
    rng: np.random.Generator | None = None,
    extra_column_policy: ExtraColumnPolicy = "drop",
) -> list[pd.DataFrame]:
    ...


def get_permutation(
    ohlc: pd.DataFrame | Sequence[pd.DataFrame],
    start_index: int = 0,
    seed: int | None = None,
    *,
    rng: np.random.Generator | None = None,
    extra_column_policy: ExtraColumnPolicy = "drop",
) -> pd.DataFrame | list[pd.DataFrame]:
    if seed is not None and rng is not None:
        raise ValueError("Pass either seed or rng, not both.")
    if rng is None:
        rng = np.random.default_rng(seed)
    if extra_column_policy not in {"drop", "copy"}:
        raise ValueError("extra_column_policy must be either 'drop' or 'copy'.")

    is_multi_asset = not isinstance(ohlc, pd.DataFrame)
    frames = list(ohlc) if is_multi_asset else [ohlc]
    _validate_frames(frames, start_index)

    n_markets = len(frames)
    n_bars = len(frames[0])
    time_index = frames[0].index
    perm_index = start_index + 1
    perm_n = n_bars - perm_index

    if perm_n <= 0:
        copies = [_copy_result_columns(frame, frame.loc[:, OHLC_COLUMNS].copy(), extra_column_policy) for frame in frames]
        return copies if is_multi_asset else copies[0]

    start_bar = np.empty((n_markets, len(OHLC_COLUMNS)), dtype=float)
    relative_open = np.empty((n_markets, perm_n), dtype=float)
    relative_high = np.empty((n_markets, perm_n), dtype=float)
    relative_low = np.empty((n_markets, perm_n), dtype=float)
    relative_close = np.empty((n_markets, perm_n), dtype=float)

    for market_idx, frame in enumerate(frames):
        log_bars = np.log(frame.loc[:, OHLC_COLUMNS].astype(float))
        start_bar[market_idx] = log_bars.iloc[start_index].to_numpy()

        close_to_open_gap = (log_bars["open"] - log_bars["close"].shift()).to_numpy()
        high_from_open = (log_bars["high"] - log_bars["open"]).to_numpy()
        low_from_open = (log_bars["low"] - log_bars["open"]).to_numpy()
        close_from_open = (log_bars["close"] - log_bars["open"]).to_numpy()

        relative_open[market_idx] = close_to_open_gap[perm_index:]
        relative_high[market_idx] = high_from_open[perm_index:]
        relative_low[market_idx] = low_from_open[perm_index:]
        relative_close[market_idx] = close_from_open[perm_index:]

    shuffled_intrabar = rng.permutation(perm_n)
    shuffled_gaps = rng.permutation(perm_n)
    relative_high = relative_high[:, shuffled_intrabar]
    relative_low = relative_low[:, shuffled_intrabar]
    relative_close = relative_close[:, shuffled_intrabar]
    relative_open = relative_open[:, shuffled_gaps]

    permuted_frames: list[pd.DataFrame] = []
    for market_idx, original in enumerate(frames):
        original_log = np.log(original.loc[:, OHLC_COLUMNS].astype(float)).to_numpy(copy=True)
        permuted_log = np.zeros((n_bars, len(OHLC_COLUMNS)), dtype=float)
        permuted_log[:perm_index] = original_log[:perm_index]

        for row_pos in range(perm_index, n_bars):
            relative_pos = row_pos - perm_index
            permuted_log[row_pos, 0] = permuted_log[row_pos - 1, 3] + relative_open[market_idx, relative_pos]
            permuted_log[row_pos, 1] = permuted_log[row_pos, 0] + relative_high[market_idx, relative_pos]
            permuted_log[row_pos, 2] = permuted_log[row_pos, 0] + relative_low[market_idx, relative_pos]
            permuted_log[row_pos, 3] = permuted_log[row_pos, 0] + relative_close[market_idx, relative_pos]

        permuted_ohlc = pd.DataFrame(
            np.exp(permuted_log),
            index=time_index,
            columns=OHLC_COLUMNS,
        )
        permuted_frames.append(_copy_result_columns(original, permuted_ohlc, extra_column_policy))

    return permuted_frames if is_multi_asset else permuted_frames[0]


def _validate_frames(frames: Sequence[pd.DataFrame], start_index: int) -> None:
    if not frames:
        raise ValueError("At least one OHLC dataframe is required.")
    if not isinstance(start_index, int):
        raise TypeError("start_index must be an integer positional index.")

    first_index = frames[0].index
    n_bars = len(frames[0])
    if n_bars == 0:
        raise ValueError("OHLC data must contain at least one row.")
    if start_index < 0 or start_index >= n_bars:
        raise ValueError(f"start_index must be in [0, {n_bars - 1}], got {start_index}.")

    for idx, frame in enumerate(frames):
        missing = set(OHLC_COLUMNS).difference(frame.columns)
        if missing:
            raise ValueError(f"Frame {idx} is missing OHLC columns: {sorted(missing)}.")
        if len(frame) != n_bars:
            raise ValueError("All frames must have the same number of rows.")
        if not frame.index.equals(first_index):
            raise ValueError("All frames must have exactly matching indexes.")

        prices = frame.loc[:, OHLC_COLUMNS].astype(float)
        if prices.isna().any().any():
            raise ValueError("OHLC columns cannot contain NaN values.")
        if not np.isfinite(prices.to_numpy()).all():
            raise ValueError("OHLC columns must contain finite values.")
        if (prices <= 0.0).any().any():
            raise ValueError("OHLC prices must be strictly positive for log permutation.")

        high_is_valid = prices["high"] >= prices[["open", "close"]].max(axis=1)
        low_is_valid = prices["low"] <= prices[["open", "close"]].min(axis=1)
        if not bool((high_is_valid & low_is_valid).all()):
            raise ValueError("Invalid OHLC rows: high/low must contain open and close.")


def _copy_result_columns(
    original: pd.DataFrame,
    permuted_ohlc: pd.DataFrame,
    extra_column_policy: ExtraColumnPolicy,
) -> pd.DataFrame:
    if extra_column_policy == "drop":
        return permuted_ohlc

    result = original.copy()
    for column in OHLC_COLUMNS:
        result[column] = permuted_ohlc[column]
    return result
