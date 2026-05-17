from __future__ import annotations

import operator
import pprint
from copy import deepcopy
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd


ComparisonOperator = str


@dataclass
class NoCodeCompiledStrategy:
    spec: dict[str, Any]

    def __post_init__(self) -> None:
        self.spec = deepcopy(self.spec)
        self.name = str(self.spec.get("name", "No-Code Strategy"))
        self._train_rows = 0
        self.nodes = list(self.spec.get("nodes") or self.spec.get("blocks") or [])
        self.edges = list(self.spec.get("edges") or [])

    def clone(self) -> "NoCodeCompiledStrategy":
        return NoCodeCompiledStrategy(deepcopy(self.spec))

    def optimize(self, train_data: pd.DataFrame) -> dict[str, Any]:
        self._train_rows = len(train_data)
        return {
            "strategy": self.name,
            "blocks": len(self.spec.get("blocks", [])),
            "nodes": len(self.nodes),
            "edges": len(self.edges),
            "rules": len(self.spec.get("rules", [])),
            "train_rows": self._train_rows,
        }

    def generate_signals(self, data: pd.DataFrame) -> pd.Series:
        if "close" not in data.columns:
            raise ValueError("No-code strategies require a 'close' column.")

        indicators = self._calculate_indicators(data)
        signal = (
            self._generate_signals_from_flow(data, indicators)
            if self.edges
            else self._generate_signals_from_rules(data, indicators)
        )

        signal = signal.ffill().fillna(0.0)
        signal = self._apply_position_size(signal)
        signal = self._apply_risk_rules(signal, data["close"].astype(float))
        return signal.rename("position")

    def generate_action_events(self, data: pd.DataFrame) -> pd.DataFrame:
        if "close" not in data.columns:
            raise ValueError("No-code strategies require a 'close' column.")

        indicators = self._calculate_indicators(data)
        if self.edges:
            return self._generate_action_events_from_flow(data, indicators)
        return self._generate_action_events_from_rules(data, indicators)

    def _generate_signals_from_rules(
        self,
        data: pd.DataFrame,
        indicators: dict[str, pd.Series],
    ) -> pd.Series:
        signal = pd.Series(np.nan, index=data.index, dtype=float)
        for rule in self.spec.get("rules", []):
            condition = self._evaluate_condition(rule["condition"], indicators, data).fillna(False)
            action = str(rule.get("action", "enter_long"))
            size = float(rule.get("size", 1.0))
            signal = apply_action(signal, condition, action, size)
        return signal

    def _generate_signals_from_flow(
        self,
        data: pd.DataFrame,
        indicators: dict[str, pd.Series],
    ) -> pd.Series:
        signal = pd.Series(np.nan, index=data.index, dtype=float)
        nodes_by_id = {str(node["id"]): node for node in self.nodes}
        edges = normalize_edges(self.edges)
        action_edges = [
            edge
            for edge in edges
            if str(nodes_by_id.get(edge["target"], {}).get("type", "")).startswith("action.")
        ]
        action_edges = sorted(
            action_edges,
            key=lambda edge: (
                int(nodes_by_id.get(edge["target"], {}).get("y", 0)),
                int(nodes_by_id.get(edge["target"], {}).get("x", 0)),
                str(edge.get("id", "")),
            ),
        )

        condition_cache: dict[tuple[str, bool], pd.Series] = {}
        for edge in action_edges:
            action_node = nodes_by_id[edge["target"]]
            action = str(action_node["type"]).split(".", maxsplit=1)[1]
            size = float(action_node.get("params", {}).get("size", 1.0))
            condition = self._condition_for_flow_node(
                edge["source"],
                data,
                indicators,
                nodes_by_id,
                edges,
                condition_cache,
            )
            if is_false_branch(edge):
                condition = ~condition.fillna(False)
            signal = apply_action(signal, condition.fillna(False), action, size)
        return signal

    def _generate_action_events_from_flow(
        self,
        data: pd.DataFrame,
        indicators: dict[str, pd.Series],
    ) -> pd.DataFrame:
        nodes_by_id = {str(node["id"]): node for node in self.nodes}
        edges = normalize_edges(self.edges)
        action_edges = [
            edge
            for edge in edges
            if str(nodes_by_id.get(edge["target"], {}).get("type", "")).startswith("action.")
        ]
        condition_cache: dict[tuple[str, bool], pd.Series] = {}
        rows: list[dict[str, Any]] = []
        for edge in action_edges:
            action_node = nodes_by_id[edge["target"]]
            source_node = nodes_by_id[edge["source"]]
            action = str(action_node["type"]).split(".", maxsplit=1)[1]
            size = float(action_node.get("params", {}).get("size", 1.0))
            if action in {"enter_long", "enter_short"} and size <= 0.0:
                continue
            condition = self._condition_for_flow_node(
                edge["source"],
                data,
                indicators,
                nodes_by_id,
                edges,
                condition_cache,
            )
            if is_false_branch(edge):
                condition = ~condition.fillna(False)
            active = condition.reindex(data.index).fillna(False)
            for idx in active[active].index:
                rows.append(
                    {
                        "time": idx,
                        "action": action,
                        "size": size,
                        "node_id": str(action_node.get("id", "")),
                        "source_node_id": str(source_node.get("id", "")),
                        "source_type": str(source_node.get("type", "")),
                        "label": str(action_node.get("label", action)),
                    }
                )
        return action_events_frame(rows)

    def _generate_action_events_from_rules(
        self,
        data: pd.DataFrame,
        indicators: dict[str, pd.Series],
    ) -> pd.DataFrame:
        rows: list[dict[str, Any]] = []
        for rule in self.spec.get("rules", []):
            condition = self._evaluate_condition(rule["condition"], indicators, data).fillna(False)
            action = str(rule.get("action", "enter_long"))
            size = float(rule.get("size", 1.0))
            if action in {"enter_long", "enter_short"} and size <= 0.0:
                continue
            for idx in condition[condition].index:
                rows.append({
                    "time": idx,
                    "action": action,
                    "size": size,
                    "node_id": "",
                    "source_node_id": "",
                    "source_type": "rule",
                    "label": action,
                })
        return action_events_frame(rows)

    def _calculate_indicators(self, data: pd.DataFrame) -> dict[str, pd.Series]:
        indicators: dict[str, pd.Series] = {}
        for block in self.nodes:
            block_id = str(block["id"])
            block_type = str(block["type"])
            params = dict(block.get("params", {}))
            if block_type.startswith("indicator."):
                indicators[block_id] = calculate_indicator(data, block_type, params).rename(block_id)
        return indicators

    def _condition_for_flow_node(
        self,
        node_id: str,
        data: pd.DataFrame,
        indicators: dict[str, pd.Series],
        nodes_by_id: dict[str, dict[str, Any]],
        edges: list[dict[str, str]],
        cache: dict[tuple[str, bool], pd.Series],
    ) -> pd.Series:
        node_id = str(node_id)
        cache_key = (node_id, False)
        if cache_key in cache:
            return cache[cache_key]

        node = nodes_by_id.get(node_id)
        if node is None:
            raise KeyError(f"Flow edge references missing node: {node_id}")
        node_type = str(node["type"])
        params = dict(node.get("params", {}))
        incoming = [edge for edge in edges if edge["target"] == node_id]

        if node_type == "trigger.start":
            result = pd.Series(True, index=data.index)
        elif node_type == "trigger.recurring_deposit":
            result = recurring_schedule_trigger(data.index, params)
        elif node_type.startswith("condition."):
            result = self._evaluate_condition_node(node_type, params, indicators, data)
        elif node_type == "logic.and":
            children = [self._condition_for_flow_edge(edge, data, indicators, nodes_by_id, edges, cache) for edge in incoming]
            result = combine_conditions(children, op="and", index=data.index)
        elif node_type == "logic.or":
            children = [self._condition_for_flow_edge(edge, data, indicators, nodes_by_id, edges, cache) for edge in incoming]
            result = combine_conditions(children, op="or", index=data.index)
        elif node_type == "logic.not":
            result = (
                ~self._condition_for_flow_edge(incoming[0], data, indicators, nodes_by_id, edges, cache).fillna(False)
                if incoming
                else pd.Series(False, index=data.index)
            )
        elif node_type == "logic.wait_bars":
            bars = int(params.get("bars", 1))
            base = (
                self._condition_for_flow_edge(incoming[0], data, indicators, nodes_by_id, edges, cache)
                if incoming
                else pd.Series(False, index=data.index)
            )
            result = base.shift(bars).fillna(False)
        elif node_type == "logic.if_then_else":
            condition_id = params.get("condition_id")
            if condition_id is not None and str(condition_id) in nodes_by_id:
                result = self._condition_for_flow_node(str(condition_id), data, indicators, nodes_by_id, edges, cache)
            else:
                result = (
                    self._condition_for_flow_edge(incoming[0], data, indicators, nodes_by_id, edges, cache)
                    if incoming
                    else pd.Series(False, index=data.index)
                )
        else:
            result = (
                self._condition_for_flow_edge(incoming[0], data, indicators, nodes_by_id, edges, cache)
                if incoming
                else pd.Series(True, index=data.index)
            )

        result = result.reindex(data.index).fillna(False)
        cache[cache_key] = result
        return result

    def _condition_for_flow_edge(
        self,
        edge: dict[str, str],
        data: pd.DataFrame,
        indicators: dict[str, pd.Series],
        nodes_by_id: dict[str, dict[str, Any]],
        edges: list[dict[str, str]],
        cache: dict[tuple[str, bool], pd.Series],
    ) -> pd.Series:
        condition = self._condition_for_flow_node(edge["source"], data, indicators, nodes_by_id, edges, cache)
        return ~condition.fillna(False) if is_false_branch(edge) else condition

    def _evaluate_condition_node(
        self,
        node_type: str,
        params: dict[str, Any],
        indicators: dict[str, pd.Series],
        data: pd.DataFrame,
    ) -> pd.Series:
        if node_type == "condition.compare":
            left = self._evaluate_flow_value(params.get("left") or params.get("left_id"), indicators, data)
            right_value = params.get("right", params.get("right_id", params.get("value", 0.0)))
            right = self._evaluate_flow_value(right_value, indicators, data)
            return compare_series(left, str(params.get("operator", ">")), right)
        if node_type == "condition.crossover":
            left = self._evaluate_flow_value(params.get("left") or params.get("left_id"), indicators, data)
            right = self._evaluate_flow_value(params.get("right") or params.get("right_id"), indicators, data)
            direction = str(params.get("direction", "above"))
            if direction == "above":
                return (left > right) & (left.shift(1) <= right.shift(1))
            if direction == "below":
                return (left < right) & (left.shift(1) >= right.shift(1))
            raise ValueError(f"Unsupported crossover direction: {direction}")
        if node_type == "condition.percent_from_average":
            field = str(params.get("field", "close"))
            if field not in data.columns:
                raise ValueError(f"Price field {field!r} is not available in the OHLCV data.")
            window = int(params.get("window", 20))
            threshold_pct = float(params.get("threshold_pct", 3.0))
            average_type = str(params.get("average_type", "sma")).lower()
            direction = str(params.get("direction", "above")).lower()
            price = data[field].astype(float)
            if average_type == "ema":
                average = price.ewm(span=window, adjust=False, min_periods=window).mean()
            else:
                average = price.rolling(window, min_periods=window).mean()
            pct_from_average = (price / average - 1.0) * 100.0
            if direction == "above":
                return pct_from_average >= threshold_pct
            if direction == "below":
                return pct_from_average <= -threshold_pct
            raise ValueError(f"Unsupported percent-from-average direction: {direction}")
        if node_type == "condition.price_breakout":
            window = int(params.get("window", 55))
            direction = str(params.get("direction", "above"))
            close = data["close"].astype(float)
            if direction == "below":
                lower = data["low"].astype(float).rolling(window, min_periods=window).min().shift(1)
                return close < lower
            upper = data["high"].astype(float).rolling(window, min_periods=window).max().shift(1)
            return close > upper
        if node_type == "condition.volume_spike":
            window = int(params.get("window", 20))
            multiplier = float(params.get("multiplier", 2.0))
            volume = data["volume"].astype(float) if "volume" in data.columns else pd.Series(0.0, index=data.index)
            baseline = volume.rolling(window, min_periods=window).mean()
            return volume > baseline * multiplier
        raise ValueError(f"Unsupported condition node type: {node_type}")

    def _evaluate_flow_value(
        self,
        value: Any,
        indicators: dict[str, pd.Series],
        data: pd.DataFrame,
    ) -> pd.Series:
        if isinstance(value, dict):
            return self._evaluate_value(value, indicators, data)
        if value is None:
            return pd.Series(0.0, index=data.index)
        value_text = str(value)
        if value_text in indicators:
            return indicators[value_text]
        try:
            return pd.Series(float(value), index=data.index)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Could not interpret flow value {value!r} as an indicator id or number.") from exc

    def _evaluate_condition(
        self,
        expr: dict[str, Any],
        indicators: dict[str, pd.Series],
        data: pd.DataFrame,
    ) -> pd.Series:
        kind = str(expr["type"])
        if kind == "compare":
            left = self._evaluate_value(expr["left"], indicators, data)
            right = self._evaluate_value(expr["right"], indicators, data)
            return compare_series(left, str(expr["operator"]), right)
        if kind == "crossover":
            left = self._evaluate_value(expr["left"], indicators, data)
            right = self._evaluate_value(expr["right"], indicators, data)
            direction = str(expr.get("direction", "above"))
            if direction == "above":
                return (left > right) & (left.shift(1) <= right.shift(1))
            if direction == "below":
                return (left < right) & (left.shift(1) >= right.shift(1))
            raise ValueError(f"Unsupported crossover direction: {direction}")
        if kind == "and":
            children = [self._evaluate_condition(child, indicators, data) for child in expr.get("conditions", [])]
            return combine_conditions(children, op="and", index=data.index)
        if kind == "or":
            children = [self._evaluate_condition(child, indicators, data) for child in expr.get("conditions", [])]
            return combine_conditions(children, op="or", index=data.index)
        raise ValueError(f"Unsupported condition type: {kind}")

    def _evaluate_value(
        self,
        expr: dict[str, Any],
        indicators: dict[str, pd.Series],
        data: pd.DataFrame,
    ) -> pd.Series:
        kind = str(expr["type"])
        if kind == "indicator":
            block_id = str(expr["id"])
            if block_id not in indicators:
                raise KeyError(f"Condition references missing indicator block: {block_id}")
            return indicators[block_id]
        if kind == "constant":
            return pd.Series(float(expr["value"]), index=data.index)
        raise ValueError(f"Unsupported value expression: {kind}")

    def _apply_position_size(self, signal: pd.Series) -> pd.Series:
        risk = self._risk_settings()
        max_size = risk.get("max_position_size")
        if max_size is None:
            return signal
        max_abs = abs(float(max_size))
        return signal.clip(lower=-max_abs, upper=max_abs)

    def _apply_risk_rules(self, signal: pd.Series, close: pd.Series) -> pd.Series:
        risk = self._risk_settings()
        stop_loss = pct_to_float(risk.get("stop_loss_pct"))
        take_profit = pct_to_float(risk.get("take_profit_pct"))
        trailing_stop = pct_to_float(risk.get("trailing_stop_pct"))
        if stop_loss is None and take_profit is None and trailing_stop is None:
            return signal

        adjusted = signal.copy()
        current_pos = 0.0
        entry_price: float | None = None
        best_price: float | None = None

        for idx, target_pos in adjusted.items():
            price = float(close.loc[idx])
            if target_pos == 0.0:
                current_pos = 0.0
                entry_price = None
                best_price = None
                continue

            if np.sign(target_pos) != np.sign(current_pos) or current_pos == 0.0:
                current_pos = float(target_pos)
                entry_price = price
                best_price = price
                continue

            if entry_price is None:
                entry_price = price
            if best_price is None:
                best_price = price

            exit_now = False
            if current_pos > 0:
                best_price = max(best_price, price)
                exit_now = (
                    (stop_loss is not None and price <= entry_price * (1.0 - stop_loss))
                    or (take_profit is not None and price >= entry_price * (1.0 + take_profit))
                    or (trailing_stop is not None and price <= best_price * (1.0 - trailing_stop))
                )
            else:
                best_price = min(best_price, price)
                exit_now = (
                    (stop_loss is not None and price >= entry_price * (1.0 + stop_loss))
                    or (take_profit is not None and price <= entry_price * (1.0 - take_profit))
                    or (trailing_stop is not None and price >= best_price * (1.0 + trailing_stop))
                )

            if exit_now:
                adjusted.loc[idx] = 0.0
                current_pos = 0.0
                entry_price = None
                best_price = None

        return adjusted

    def _risk_settings(self) -> dict[str, Any]:
        risk = dict(self.spec.get("risk", {}))
        for node in self.nodes:
            node_type = str(node.get("type", ""))
            params = dict(node.get("params", {}))
            if node_type == "risk.position_size":
                risk["max_position_size"] = params.get("max_size", params.get("max_position_size", 1.0))
            elif node_type == "risk.stop_loss":
                risk["stop_loss_pct"] = params.get("pct")
            elif node_type == "risk.take_profit":
                risk["take_profit_pct"] = params.get("pct")
            elif node_type == "risk.trailing_stop":
                risk["trailing_stop_pct"] = params.get("pct")
        return risk


def calculate_indicator(data: pd.DataFrame, block_type: str, params: dict[str, Any]) -> pd.Series:
    field = str(params.get("field", "close")).lower()
    close = data["close"].astype(float)
    price = data[field].astype(float) if field in data.columns else close

    if block_type == "indicator.price":
        return price
    if block_type == "indicator.volume":
        return data["volume"].astype(float) if "volume" in data.columns else pd.Series(0.0, index=data.index)
    if block_type == "indicator.sma":
        window = int(params.get("window", 50))
        return price.rolling(window, min_periods=window).mean()
    if block_type == "indicator.ema":
        window = int(params.get("window", 50))
        return price.ewm(span=window, adjust=False, min_periods=window).mean()
    if block_type == "indicator.rsi":
        window = int(params.get("window", 14))
        return rsi(price, window)
    if block_type == "indicator.macd":
        fast = int(params.get("fast", 12))
        slow = int(params.get("slow", 26))
        signal = int(params.get("signal", 9))
        line = str(params.get("line", "hist"))
        macd_line = close.ewm(span=fast, adjust=False).mean() - close.ewm(span=slow, adjust=False).mean()
        signal_line = macd_line.ewm(span=signal, adjust=False).mean()
        if line == "macd":
            return macd_line
        if line == "signal":
            return signal_line
        return macd_line - signal_line
    if block_type == "indicator.bollinger":
        window = int(params.get("window", 20))
        num_std = float(params.get("num_std", 2.0))
        line = str(params.get("line", "upper"))
        middle = close.rolling(window, min_periods=window).mean()
        std = close.rolling(window, min_periods=window).std(ddof=0)
        if line == "lower":
            return middle - num_std * std
        if line == "mid":
            return middle
        return middle + num_std * std
    if block_type == "indicator.donchian":
        window = int(params.get("window", 55))
        line = str(params.get("line", "upper"))
        if line == "lower":
            return data["low"].astype(float).rolling(window, min_periods=window).min().shift(1)
        return data["high"].astype(float).rolling(window, min_periods=window).max().shift(1)
    if block_type == "indicator.atr":
        window = int(params.get("window", 14))
        high = data["high"].astype(float)
        low = data["low"].astype(float)
        prev_close = close.shift(1)
        true_range = pd.concat(
            [
                high - low,
                (high - prev_close).abs(),
                (low - prev_close).abs(),
            ],
            axis=1,
        ).max(axis=1)
        return true_range.rolling(window, min_periods=window).mean()

    return pd.Series(np.nan, index=data.index)


def apply_action(signal: pd.Series, condition: pd.Series, action: str, size: float) -> pd.Series:
    condition = condition.reindex(signal.index).fillna(False)
    if action == "enter_long":
        signal.loc[condition] = size
    elif action == "enter_short":
        signal.loc[condition] = -size
    elif action == "exit":
        signal.loc[condition] = 0.0
    else:
        raise ValueError(f"Unsupported action: {action}")
    return signal


def action_events_frame(rows: list[dict[str, Any]]) -> pd.DataFrame:
    if not rows:
        return pd.DataFrame(columns=["action", "size", "node_id", "source_node_id", "source_type", "label"]).rename_axis("time")
    frame = pd.DataFrame(rows)
    return frame.set_index("time").sort_index()


def normalize_edges(edges: list[dict[str, Any]]) -> list[dict[str, str]]:
    normalized: list[dict[str, str]] = []
    for idx, edge in enumerate(edges):
        normalized.append(
            {
                "id": str(edge.get("id", f"edge_{idx}")),
                "source": str(edge["source"]),
                "target": str(edge["target"]),
                "source_handle": str(edge.get("source_handle", edge.get("sourceHandle", edge.get("label", "true")))),
                "target_handle": str(edge.get("target_handle", edge.get("targetHandle", ""))),
                "label": str(edge.get("label", edge.get("source_handle", "true"))),
            }
        )
    return normalized


def is_false_branch(edge: dict[str, str]) -> bool:
    text = f"{edge.get('source_handle', '')} {edge.get('label', '')}".lower()
    return any(token in text for token in ("false", "else", "no"))


def rsi(price: pd.Series, window: int) -> pd.Series:
    delta = price.diff()
    gains = delta.clip(lower=0.0)
    losses = -delta.clip(upper=0.0)
    avg_gain = gains.ewm(alpha=1.0 / window, adjust=False, min_periods=window).mean()
    avg_loss = losses.ewm(alpha=1.0 / window, adjust=False, min_periods=window).mean()
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    return 100.0 - (100.0 / (1.0 + rs))


def compare_series(left: pd.Series, op: ComparisonOperator, right: pd.Series) -> pd.Series:
    operators = {
        ">": operator.gt,
        ">=": operator.ge,
        "<": operator.lt,
        "<=": operator.le,
        "==": operator.eq,
        "!=": operator.ne,
    }
    if op not in operators:
        raise ValueError(f"Unsupported comparison operator: {op}")
    left_aligned, right_aligned = left.align(right, join="left")
    return operators[op](left_aligned, right_aligned)


def combine_conditions(children: list[pd.Series], *, op: str, index: pd.Index) -> pd.Series:
    if not children:
        return pd.Series(False, index=index)
    result = children[0].reindex(index).fillna(False)
    for child in children[1:]:
        if op == "and":
            result = result & child.reindex(index).fillna(False)
        elif op == "or":
            result = result | child.reindex(index).fillna(False)
        else:
            raise ValueError(f"Unsupported logical operator: {op}")
    return result


def recurring_schedule_trigger(index: pd.Index, params: dict[str, Any]) -> pd.Series:
    if not bool(params.get("enabled", True)) or len(index) == 0:
        return pd.Series(False, index=index)

    frequency = str(params.get("frequency", "monthly")).lower()
    include_first = bool(params.get("include_first", True))
    result = pd.Series(False, index=index)
    dates = pd.DatetimeIndex(index)

    if frequency == "daily":
        result.iloc[:] = True
    elif frequency == "weekly":
        periods = dates.to_period("W")
        result.iloc[:] = pd.Series(periods, index=index).ne(pd.Series(periods, index=index).shift(1)).to_numpy()
    elif frequency == "monthly":
        periods = dates.to_period("M")
        result.iloc[:] = pd.Series(periods, index=index).ne(pd.Series(periods, index=index).shift(1)).to_numpy()
    elif frequency == "yearly":
        periods = dates.to_period("Y")
        result.iloc[:] = pd.Series(periods, index=index).ne(pd.Series(periods, index=index).shift(1)).to_numpy()
    else:
        raise ValueError(f"Unsupported recurring deposit trigger frequency: {frequency}")

    if not include_first:
        result.iloc[0] = False
    return result


def pct_to_float(value: Any) -> float | None:
    if value is None or value == "":
        return None
    numeric = float(value)
    if numeric <= 0.0:
        return None
    return numeric / 100.0


def generate_strategy_code(spec: dict[str, Any], *, class_name: str = "CompiledPythonStrategy") -> str:
    validate_acyclic_graph(spec)
    spec_literal = pprint.pformat(spec, sort_dicts=True, width=100)
    return (
        "from strategy_lab.builder.compiler import NoCodeCompiledStrategy\n\n\n"
        f"SPEC = {spec_literal}\n\n\n"
        f"class {class_name}(NoCodeCompiledStrategy):\n"
        "    def __init__(self):\n"
        "        super().__init__(SPEC)\n"
    )


def validate_acyclic_graph(spec: dict[str, Any]) -> None:
    nodes = list(spec.get("nodes") or spec.get("blocks") or [])
    adjacency: dict[str, list[str]] = {}
    for node in nodes:
        node_id = str(node.get("id", ""))
        if node_id:
            adjacency.setdefault(node_id, [])

    for edge in normalize_edges(list(spec.get("edges") or [])):
        source = edge["source"]
        target = edge["target"]
        adjacency.setdefault(source, [])
        adjacency.setdefault(target, [])
        adjacency[source].append(target)

    visited: set[str] = set()
    active_path: set[str] = set()

    def visit(node_id: str) -> None:
        if node_id in active_path:
            raise ValueError(f"Invalid graph: circular dependency detected involving node {node_id}")
        if node_id in visited:
            return

        active_path.add(node_id)
        for target_id in adjacency.get(node_id, []):
            visit(target_id)
        active_path.remove(node_id)
        visited.add(node_id)

    for node_id in adjacency:
        visit(node_id)
