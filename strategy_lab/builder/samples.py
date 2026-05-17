from __future__ import annotations

from copy import deepcopy
from typing import Any


StrategySpec = dict[str, Any]


def get_sample_strategy(name: str) -> StrategySpec:
    if name not in SAMPLE_STRATEGIES:
        raise KeyError(f"Unknown sample strategy: {name}")
    return deepcopy(SAMPLE_STRATEGIES[name])


def indicator(block_id: str) -> dict[str, str]:
    return {"type": "indicator", "id": block_id}


def constant(value: float) -> dict[str, float | str]:
    return {"type": "constant", "value": value}


def compare(left: dict[str, Any], operator: str, right: dict[str, Any]) -> dict[str, Any]:
    return {"type": "compare", "left": left, "operator": operator, "right": right}


def crossover(left: dict[str, Any], right: dict[str, Any], direction: str = "above") -> dict[str, Any]:
    return {"type": "crossover", "left": left, "right": right, "direction": direction}


def logic(kind: str, *conditions: dict[str, Any]) -> dict[str, Any]:
    return {"type": kind, "conditions": list(conditions)}


def block(block_id: str, block_type: str, label: str, x: int, y: int, params: dict[str, Any]) -> dict[str, Any]:
    return {"id": block_id, "type": block_type, "label": label, "x": x, "y": y, "w": 3, "h": 2, "params": params}


def rule(name: str, condition: dict[str, Any], action: str, size: float = 1.0) -> dict[str, Any]:
    return {"name": name, "condition": condition, "action": action, "size": size}


SAMPLE_STRATEGIES: dict[str, StrategySpec] = {
    "Simple MA Crossover": {
        "name": "Simple MA Crossover",
        "description": "Go long when a fast SMA crosses above a slow SMA; exit when it crosses back below.",
        "blocks": [
            block("price", "indicator.price", "Close Price", 0, 0, {"field": "close"}),
            block("fast_sma", "indicator.sma", "Fast SMA 20", 3, 0, {"window": 20, "field": "close"}),
            block("slow_sma", "indicator.sma", "Slow SMA 100", 6, 0, {"window": 100, "field": "close"}),
            block("cross_up", "condition.crossover", "Fast crosses above Slow", 2, 2, {"direction": "above"}),
            block("cross_down", "condition.crossover", "Fast crosses below Slow", 5, 2, {"direction": "below"}),
            block("long", "action.enter_long", "Enter Long", 2, 4, {"size": 1.0}),
            block("exit", "action.exit", "Exit Position", 5, 4, {}),
        ],
        "nodes": [
            block("fast_sma", "indicator.sma", "Fast SMA 20", 0, 0, {"window": 20, "field": "close"}),
            block("slow_sma", "indicator.sma", "Slow SMA 100", 3, 0, {"window": 100, "field": "close"}),
            block("cross_up", "condition.crossover", "Fast crosses above Slow", 1, 2, {"left": "fast_sma", "right": "slow_sma", "direction": "above"}),
            block("cross_down", "condition.crossover", "Fast crosses below Slow", 4, 2, {"left": "fast_sma", "right": "slow_sma", "direction": "below"}),
            block("long", "action.enter_long", "Enter Long", 1, 4, {"size": 1.0}),
            block("exit", "action.exit", "Exit Position", 4, 4, {}),
        ],
        "edges": [
            {"id": "edge_fast_up", "source": "fast_sma", "target": "cross_up", "source_handle": "input", "label": ""},
            {"id": "edge_slow_up", "source": "slow_sma", "target": "cross_up", "source_handle": "input", "label": ""},
            {"id": "edge_fast_down", "source": "fast_sma", "target": "cross_down", "source_handle": "input", "label": ""},
            {"id": "edge_slow_down", "source": "slow_sma", "target": "cross_down", "source_handle": "input", "label": ""},
            {"id": "edge_enter", "source": "cross_up", "target": "long", "source_handle": "true", "label": "TRUE"},
            {"id": "edge_exit", "source": "cross_down", "target": "exit", "source_handle": "true", "label": "TRUE"},
        ],
        "rules": [
            rule("Enter on bullish crossover", crossover(indicator("fast_sma"), indicator("slow_sma"), "above"), "enter_long"),
            rule("Exit on bearish crossover", crossover(indicator("fast_sma"), indicator("slow_sma"), "below"), "exit"),
        ],
        "risk": {"max_position_size": 1.0, "stop_loss_pct": None, "take_profit_pct": None, "trailing_stop_pct": None},
    },
    "RSI Mean Reversion": {
        "name": "RSI Mean Reversion",
        "description": "Buy oversold RSI and exit when RSI normalizes.",
        "blocks": [
            block("rsi", "indicator.rsi", "RSI 14", 0, 0, {"window": 14, "field": "close"}),
            block("oversold", "condition.compare", "RSI < 30", 3, 0, {"operator": "<"}),
            block("normal", "condition.compare", "RSI > 50", 6, 0, {"operator": ">"}),
            block("long", "action.enter_long", "Enter Long", 3, 2, {"size": 1.0}),
            block("exit", "action.exit", "Exit", 6, 2, {}),
        ],
        "rules": [
            rule("Buy oversold", compare(indicator("rsi"), "<", constant(30)), "enter_long"),
            rule("Exit when normalized", compare(indicator("rsi"), ">", constant(50)), "exit"),
        ],
        "risk": {"max_position_size": 1.0, "stop_loss_pct": 7.0, "take_profit_pct": 12.0, "trailing_stop_pct": None},
    },
    "RSI Momentum Breakout": {
        "name": "RSI Momentum Breakout",
        "description": "Follow strength when price is above trend and RSI confirms momentum.",
        "blocks": [
            block("price", "indicator.price", "Close", 0, 0, {"field": "close"}),
            block("sma", "indicator.sma", "SMA 100", 3, 0, {"window": 100, "field": "close"}),
            block("rsi", "indicator.rsi", "RSI 14", 6, 0, {"window": 14, "field": "close"}),
            block("and", "logic.and", "Trend AND Momentum", 3, 2, {}),
            block("long", "action.enter_long", "Enter Long", 3, 4, {"size": 1.0}),
        ],
        "rules": [
            rule(
                "Long trend momentum",
                logic("and", compare(indicator("price"), ">", indicator("sma")), compare(indicator("rsi"), ">", constant(55))),
                "enter_long",
            ),
            rule("Exit weak RSI", compare(indicator("rsi"), "<", constant(45)), "exit"),
        ],
        "risk": {"max_position_size": 1.0, "stop_loss_pct": 8.0, "take_profit_pct": None, "trailing_stop_pct": 10.0},
    },
    "MACD Trend Following": {
        "name": "MACD Trend Following",
        "description": "Enter long when MACD histogram is positive; exit when it turns negative.",
        "blocks": [
            block("macd", "indicator.macd", "MACD Hist", 0, 0, {"fast": 12, "slow": 26, "signal": 9, "line": "hist"}),
            block("positive", "condition.compare", "MACD > 0", 3, 0, {"operator": ">"}),
            block("negative", "condition.compare", "MACD < 0", 6, 0, {"operator": "<"}),
            block("long", "action.enter_long", "Enter Long", 3, 2, {"size": 1.0}),
            block("exit", "action.exit", "Exit", 6, 2, {}),
        ],
        "rules": [
            rule("MACD positive", compare(indicator("macd"), ">", constant(0)), "enter_long"),
            rule("MACD negative", compare(indicator("macd"), "<", constant(0)), "exit"),
        ],
        "risk": {"max_position_size": 1.0, "stop_loss_pct": None, "take_profit_pct": None, "trailing_stop_pct": None},
    },
    "Bollinger Mean Reversion": {
        "name": "Bollinger Mean Reversion",
        "description": "Buy below the lower band; exit at the middle band.",
        "blocks": [
            block("price", "indicator.price", "Close", 0, 0, {"field": "close"}),
            block("lower", "indicator.bollinger", "Lower Band", 3, 0, {"window": 20, "num_std": 2.0, "line": "lower"}),
            block("mid", "indicator.bollinger", "Middle Band", 6, 0, {"window": 20, "num_std": 2.0, "line": "mid"}),
            block("long", "action.enter_long", "Enter Long", 3, 2, {"size": 1.0}),
            block("exit", "action.exit", "Exit", 6, 2, {}),
        ],
        "rules": [
            rule("Buy lower band", compare(indicator("price"), "<", indicator("lower")), "enter_long"),
            rule("Exit at middle band", compare(indicator("price"), ">", indicator("mid")), "exit"),
        ],
        "risk": {"max_position_size": 1.0, "stop_loss_pct": 6.0, "take_profit_pct": None, "trailing_stop_pct": None},
    },
    "Donchian Channel Breakout": {
        "name": "Donchian Channel Breakout",
        "description": "Buy a breakout above the prior channel; exit on lower channel break.",
        "blocks": [
            block("price", "indicator.price", "Close", 0, 0, {"field": "close"}),
            block("upper", "indicator.donchian", "Donchian Upper 55", 3, 0, {"window": 55, "line": "upper"}),
            block("lower", "indicator.donchian", "Donchian Lower 20", 6, 0, {"window": 20, "line": "lower"}),
            block("long", "action.enter_long", "Enter Long", 3, 2, {"size": 1.0}),
            block("exit", "action.exit", "Exit", 6, 2, {}),
        ],
        "rules": [
            rule("Break upper channel", compare(indicator("price"), ">", indicator("upper")), "enter_long"),
            rule("Break lower channel", compare(indicator("price"), "<", indicator("lower")), "exit"),
        ],
        "risk": {"max_position_size": 1.0, "stop_loss_pct": None, "take_profit_pct": None, "trailing_stop_pct": 12.0},
    },
    "EMA Pullback Trend": {
        "name": "EMA Pullback Trend",
        "description": "Trade pullbacks while price remains above the long EMA.",
        "blocks": [
            block("price", "indicator.price", "Close", 0, 0, {"field": "close"}),
            block("ema50", "indicator.ema", "EMA 50", 3, 0, {"window": 50, "field": "close"}),
            block("ema200", "indicator.ema", "EMA 200", 6, 0, {"window": 200, "field": "close"}),
            block("rsi", "indicator.rsi", "RSI 14", 9, 0, {"window": 14, "field": "close"}),
            block("long", "action.enter_long", "Enter Long", 4, 2, {"size": 1.0}),
        ],
        "rules": [
            rule(
                "Pullback in uptrend",
                logic(
                    "and",
                    compare(indicator("price"), ">", indicator("ema200")),
                    compare(indicator("price"), "<", indicator("ema50")),
                    compare(indicator("rsi"), "<", constant(45)),
                ),
                "enter_long",
            ),
            rule("Exit back above EMA50", compare(indicator("price"), ">", indicator("ema50")), "exit"),
        ],
        "risk": {"max_position_size": 1.0, "stop_loss_pct": 6.0, "take_profit_pct": 15.0, "trailing_stop_pct": None},
    },
    "Triple MA Trend": {
        "name": "Triple MA Trend",
        "description": "Require fast > medium > slow moving averages.",
        "blocks": [
            block("fast", "indicator.sma", "SMA 20", 0, 0, {"window": 20, "field": "close"}),
            block("mid", "indicator.sma", "SMA 50", 3, 0, {"window": 50, "field": "close"}),
            block("slow", "indicator.sma", "SMA 200", 6, 0, {"window": 200, "field": "close"}),
            block("and", "logic.and", "Stacked Trend", 3, 2, {}),
            block("long", "action.enter_long", "Enter Long", 3, 4, {"size": 1.0}),
        ],
        "rules": [
            rule(
                "MA stack long",
                logic("and", compare(indicator("fast"), ">", indicator("mid")), compare(indicator("mid"), ">", indicator("slow"))),
                "enter_long",
            ),
            rule("Fast below mid exit", compare(indicator("fast"), "<", indicator("mid")), "exit"),
        ],
        "risk": {"max_position_size": 1.0, "stop_loss_pct": None, "take_profit_pct": None, "trailing_stop_pct": None},
    },
    "Volatility Breakout With Stop": {
        "name": "Volatility Breakout With Stop",
        "description": "Enter on upper Bollinger breakout with explicit stop and trailing stop.",
        "blocks": [
            block("price", "indicator.price", "Close", 0, 0, {"field": "close"}),
            block("upper", "indicator.bollinger", "Upper Band", 3, 0, {"window": 20, "num_std": 2.5, "line": "upper"}),
            block("long", "action.enter_long", "Enter Long", 3, 2, {"size": 1.0}),
            block("stop", "risk.stop_loss", "Stop Loss 5%", 6, 2, {"pct": 5.0}),
            block("trail", "risk.trailing_stop", "Trail 8%", 9, 2, {"pct": 8.0}),
        ],
        "rules": [
            rule("Break above volatility band", compare(indicator("price"), ">", indicator("upper")), "enter_long"),
        ],
        "risk": {"max_position_size": 1.0, "stop_loss_pct": 5.0, "take_profit_pct": None, "trailing_stop_pct": 8.0},
    },
}
