from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class FlowPosition(BaseModel):
    x: float = 0.0
    y: float = 0.0


class StrategyNodeData(BaseModel):
    label: str
    block_type: str = Field(alias="blockType")
    category: str | None = None
    description: str | None = None
    params: dict[str, Any] = Field(default_factory=dict)

    model_config = {"populate_by_name": True}


class StrategyEdgeData(BaseModel):
    label: str | None = None
    branch: Literal["input", "true", "false", "always"] | None = None


class StrategyNode(BaseModel):
    id: str
    type: str | None = "strategyNode"
    position: FlowPosition = Field(default_factory=FlowPosition)
    data: StrategyNodeData


class StrategyEdge(BaseModel):
    id: str
    source: str
    target: str
    source_handle: str | None = Field(default=None, alias="sourceHandle")
    target_handle: str | None = Field(default=None, alias="targetHandle")
    label: str | None = None
    data: StrategyEdgeData | None = None

    model_config = {"populate_by_name": True}


class StrategyFlowSpec(BaseModel):
    name: str = "No-Code Strategy"
    description: str = ""
    nodes: list[StrategyNode] = Field(default_factory=list)
    edges: list[StrategyEdge] = Field(default_factory=list)
    risk: dict[str, Any] = Field(default_factory=lambda: {"max_position_size": 1.0})


class MarketBar(BaseModel):
    date: str
    open: float
    high: float
    low: float
    close: float
    volume: float | None = None


class BacktestSettings(BaseModel):
    train_window: int = 180
    train_step: int = 30
    n_permutations: int = 25
    transaction_cost_bps: float = 0.0
    periods_per_year: float | None = 252.0
    objective_metric: str = "sharpe"
    seed: int = 42
    run_permutation: bool = True
    two_sided_permutation: bool = False
    initial_capital: float = 10_000.0
    recurring_deposit_amount: float = 0.0
    recurring_deposit_frequency: Literal["none", "daily", "weekly", "monthly", "yearly"] = "none"
    cash_interest_mode: Literal["manual", "uk_base_rate"] = "uk_base_rate"
    cash_interest_annual_pct: float = 0.0


class MarketDataRequest(BaseModel):
    source: Literal["yfinance", "demo"] = "yfinance"
    symbol: str = "SPY"
    start: str = "2020-01-01"
    end: str | None = None
    interval: str = "1d"


class BacktestRequest(BaseModel):
    strategy: StrategyFlowSpec
    settings: BacktestSettings = Field(default_factory=BacktestSettings)
    market: MarketDataRequest = Field(default_factory=MarketDataRequest)
    data: list[MarketBar] | None = None


class CompileRequest(BaseModel):
    strategy: StrategyFlowSpec


class CompileResponse(BaseModel):
    normalized_spec: dict[str, Any]
    python_code: str
