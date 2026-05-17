import type { Edge, Node } from "@xyflow/react";

export type BlockCategory = "Indicators" | "Conditions" | "Actions" | "Logic";

export type StrategyNodeData = Record<string, unknown> & {
  label: string;
  blockType: string;
  category: BlockCategory;
  description: string;
  params: Record<string, string | number | boolean | null>;
};

export type StrategyNode = Node<StrategyNodeData, "strategyNode">;

export type EdgeLabel = "input" | "TRUE" | "FALSE" | "always";
export type EdgeBranch = "input" | "true" | "false" | "always";

export type StrategyEdgeData = Record<string, unknown> & {
  label: EdgeLabel;
  branch: EdgeBranch;
};

export type StrategyEdge = Edge<StrategyEdgeData>;

export type StrategyFlowSpec = {
  name: string;
  description: string;
  nodes: StrategyNode[];
  edges: StrategyEdge[];
  risk: Record<string, string | number | boolean | null>;
};

export type BacktestSettings = {
  train_window: number;
  train_step: number;
  n_permutations: number;
  transaction_cost_bps: number;
  periods_per_year: number | null;
  objective_metric: string;
  seed: number;
  run_permutation: boolean;
  initial_capital: number;
  recurring_deposit_amount: number;
  recurring_deposit_frequency: "none" | "daily" | "weekly" | "monthly" | "yearly";
  cash_interest_mode: "manual" | "uk_base_rate";
  cash_interest_annual_pct: number;
};

export type MarketSettings = {
  source: "yfinance" | "demo";
  symbol: string;
  start: string;
  end: string;
  interval: string;
};

export type PriceBar = {
  time: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
};

export type SeriesPoint = {
  time: string;
  value: number | null;
  label?: string;
};

export type TradeMarker = {
  time: string;
  price: number | null;
  type: "entry_long" | "entry_short" | "exit";
};

export type ChartPayload = {
  price: PriceBar[];
  indicators: Record<string, SeriesPoint[]>;
  trades: TradeMarker[];
  equity: SeriesPoint[];
  drawdown: SeriesPoint[];
  account_value?: SeriesPoint[];
  cash_contributions?: SeriesPoint[];
  invested_value?: SeriesPoint[];
  cash_value?: SeriesPoint[];
  cash_interest_earned?: SeriesPoint[];
};

export type BacktestUpdate = {
  type: string;
  message?: string;
  python_code?: string;
  fold?: number;
  total_folds?: number;
  permutation?: number;
  total_permutations?: number;
  objective_metric?: string;
  objective_value?: number | null;
  latest_value?: number | null;
  real_value?: number | null;
  p_value?: number | null;
  p_value_so_far?: number | null;
  distribution?: Array<number | null>;
  metrics?: Record<string, number | null>;
  chart?: ChartPayload;
};
