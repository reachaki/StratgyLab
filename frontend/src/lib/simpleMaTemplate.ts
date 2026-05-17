import { MarkerType } from "@xyflow/react";
import type { EdgeBranch, EdgeLabel, StrategyEdge, StrategyFlowSpec, StrategyNode } from "./types";

export const blockCatalog = {
  "trigger.start": {
    label: "Always / Start",
    category: "Logic",
    description: "A simple trigger that is true on every bar. Use it for buy-and-hold or always-active rules.",
    params: {}
  },
  "trigger.recurring_deposit": {
    label: "Deposit Day",
    category: "Logic",
    description: "True on a recurring schedule. Connect it to Enter Long to build a DCA-style buy rule.",
    params: { frequency: "monthly", include_first: true, enabled: true }
  },
  "indicator.price": {
    label: "Price",
    category: "Indicators",
    description: "The selected price field, usually close.",
    params: { field: "close" }
  },
  "indicator.volume": {
    label: "Volume",
    category: "Indicators",
    description: "How many shares/contracts traded during each bar.",
    params: {}
  },
  "indicator.sma": {
    label: "SMA",
    category: "Indicators",
    description: "Simple Moving Average. It smooths price over the last N bars.",
    params: { window: 20, field: "close" }
  },
  "indicator.ema": {
    label: "EMA",
    category: "Indicators",
    description: "Exponential Moving Average. Similar to SMA, but recent prices matter more.",
    params: { window: 20, field: "close" }
  },
  "indicator.rsi": {
    label: "RSI",
    category: "Indicators",
    description: "Momentum oscillator. Low values can mean oversold, high values can mean overbought.",
    params: { window: 14, field: "close" }
  },
  "indicator.macd": {
    label: "MACD",
    category: "Indicators",
    description: "Trend/momentum indicator built from fast and slow EMAs.",
    params: { fast: 12, slow: 26, signal: 9, line: "hist" }
  },
  "indicator.bollinger": {
    label: "Bollinger Band",
    category: "Indicators",
    description: "A moving-average band. Lower bands can mark pullbacks; upper bands can mark breakouts.",
    params: { window: 20, num_std: 2, line: "upper" }
  },
  "indicator.donchian": {
    label: "Donchian Channel",
    category: "Indicators",
    description: "Highest high or lowest low over a lookback window. Useful for breakout strategies.",
    params: { window: 55, line: "upper" }
  },
  "indicator.atr": {
    label: "ATR",
    category: "Indicators",
    description: "Average True Range. It measures recent volatility.",
    params: { window: 14 }
  },
  "condition.crossover": {
    label: "Crossover",
    category: "Conditions",
    description: "True only on the bar where one line crosses above or below another.",
    params: { left: "fast_sma", right: "slow_sma", direction: "above" }
  },
  "condition.compare": {
    label: "Compare",
    category: "Conditions",
    description: "Checks whether one value is greater than, less than, or equal to another.",
    params: { left: "price", operator: ">", right: "sma" }
  },
  "condition.percent_from_average": {
    label: "Price % From Average",
    category: "Conditions",
    description: "True when price is a chosen percent above or below its moving average.",
    params: { field: "close", average_type: "sma", window: 20, direction: "above", threshold_pct: 3 }
  },
  "condition.price_breakout": {
    label: "Price Breakout",
    category: "Conditions",
    description: "True when close breaks above a prior high channel or below a prior low channel.",
    params: { window: 55, direction: "above" }
  },
  "condition.volume_spike": {
    label: "Volume Spike",
    category: "Conditions",
    description: "True when volume is much higher than its recent average.",
    params: { window: 20, multiplier: 2 }
  },
  "action.enter_long": {
    label: "Enter Long",
    category: "Actions",
    description: "Buy or hold a positive long position.",
    params: { size: 1.0 }
  },
  "action.exit": {
    label: "Exit Position",
    category: "Actions",
    description: "Close the current position and move to cash.",
    params: {}
  },
  "logic.and": {
    label: "AND",
    category: "Logic",
    description: "Requires all connected conditions to be true.",
    params: {}
  },
  "logic.or": {
    label: "OR",
    category: "Logic",
    description: "Requires at least one connected condition to be true.",
    params: {}
  }
} as const;

export type BlockType = keyof typeof blockCatalog;

export function makeStrategyNode(
  id: string,
  blockType: BlockType,
  position: { x: number; y: number },
  overrides: Partial<StrategyNode["data"]> = {}
): StrategyNode {
  const block = blockCatalog[blockType];
  return {
    id,
    type: "strategyNode",
    position,
    data: {
      label: overrides.label ?? block.label,
      blockType,
      category: block.category as StrategyNode["data"]["category"],
      description: overrides.description ?? block.description,
      params: { ...block.params, ...overrides.params }
    }
  };
}

export function strategyEdge(
  id: string,
  source: string,
  target: string,
  label: EdgeLabel,
  branch: EdgeBranch = label === "TRUE" ? "true" : "input"
): StrategyEdge {
  const isFalse = branch === "false";
  const isInput = branch === "input";
  return {
    id,
    source,
    target,
    type: "smartStep",
    animated: !isInput,
    label,
    data: { label, branch },
    style: {
      stroke: isInput ? "#94a3b8" : isFalse ? "#ef4444" : "#22c55e",
      strokeWidth: isInput ? 3 : 5
    },
    labelStyle: {
      fill: isInput ? "#475569" : isFalse ? "#991b1b" : "#166534",
      fontWeight: 800
    },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: isInput ? "#94a3b8" : isFalse ? "#ef4444" : "#22c55e"
    }
  };
}

export function simpleMaTemplate(): StrategyFlowSpec {
  return {
    name: "Simple MA Crossover",
    description:
      "Go long when a fast SMA crosses above a slow SMA. Exit when it crosses below.",
    risk: {
      max_position_size: 1.0,
      stop_loss_pct: null,
      take_profit_pct: null,
      trailing_stop_pct: null
    },
    nodes: [
      makeStrategyNode("fast_sma", "indicator.sma", { x: 60, y: 90 }, {
        label: "Fast SMA 20",
        description: "Average close over 20 bars. It reacts quickly.",
        params: { window: 20, field: "close" }
      }),
      makeStrategyNode("slow_sma", "indicator.sma", { x: 60, y: 260 }, {
        label: "Slow SMA 100",
        description: "Average close over 100 bars. It represents the bigger trend.",
        params: { window: 100, field: "close" }
      }),
      makeStrategyNode("cross_up", "condition.crossover", { x: 390, y: 90 }, {
        label: "Fast crosses above Slow",
        description: "Bullish crossover. Momentum may be turning up.",
        params: { left: "fast_sma", right: "slow_sma", direction: "above" }
      }),
      makeStrategyNode("cross_down", "condition.crossover", { x: 390, y: 260 }, {
        label: "Fast crosses below Slow",
        description: "Bearish crossover. Exit the long trade.",
        params: { left: "fast_sma", right: "slow_sma", direction: "below" }
      }),
      makeStrategyNode("enter_long", "action.enter_long", { x: 740, y: 90 }, {
        label: "Enter Long",
        params: { size: 1.0 }
      }),
      makeStrategyNode("exit", "action.exit", { x: 740, y: 260 }, {
        label: "Exit Position"
      })
    ],
    edges: [
      strategyEdge("fast-to-up", "fast_sma", "cross_up", "input", "input"),
      strategyEdge("slow-to-up", "slow_sma", "cross_up", "input", "input"),
      strategyEdge("fast-to-down", "fast_sma", "cross_down", "input", "input"),
      strategyEdge("slow-to-down", "slow_sma", "cross_down", "input", "input"),
      strategyEdge("up-to-long", "cross_up", "enter_long", "TRUE", "true"),
      strategyEdge("down-to-exit", "cross_down", "exit", "TRUE", "true")
    ]
  };
}

export function buyAndHoldTemplate(): StrategyFlowSpec {
  return {
    name: "Buy and Hold",
    description:
      "Buy with 100% account exposure on the first tradable test bar, then keep holding until the end.",
    risk: {
      max_position_size: 1.0,
      stop_loss_pct: null,
      take_profit_pct: null,
      trailing_stop_pct: null
    },
    nodes: [
      makeStrategyNode("start", "trigger.start", { x: 120, y: 180 }, {
        label: "Always True",
        description: "This trigger is always active, so the strategy enters long as soon as testing starts.",
        params: {}
      }),
      makeStrategyNode("enter_long", "action.enter_long", { x: 500, y: 180 }, {
        label: "Enter Long 100%",
        description: "Hold a full long position. There is no exit block, so the position stays open.",
        params: { size: 1.0 }
      })
    ],
    edges: [
      strategyEdge("start-to-long", "start", "enter_long", "TRUE", "true")
    ]
  };
}

export function monthlyDcaTemplate(): StrategyFlowSpec {
  return {
    name: "Monthly DCA",
    description:
      "Buy at market on the first tradable bar, then keep the account invested while recurring deposits are added monthly.",
    risk: {
      max_position_size: 1.0,
      stop_loss_pct: null,
      take_profit_pct: null,
      trailing_stop_pct: null
    },
    nodes: [
      makeStrategyNode("deposit_day", "trigger.recurring_deposit", { x: 110, y: 180 }, {
        label: "Monthly Deposit Day",
        description: "True on the first available market bar of each new month.",
        params: { frequency: "monthly", include_first: true, enabled: true }
      }),
      makeStrategyNode("enter_long", "action.enter_long", { x: 520, y: 180 }, {
        label: "Buy at Market 100%",
        description: "Invest the account on each deposit day. With no Exit block, the strategy stays invested.",
        params: { size: 1.0 }
      })
    ],
    edges: [
      strategyEdge("deposit-to-long", "deposit_day", "enter_long", "TRUE", "true")
    ]
  };
}

export function donchianBreakoutTemplate(): StrategyFlowSpec {
  return {
    name: "Donchian Channel Breakout",
    description: "Enter long when price breaks above the prior Donchian high; exit when price breaks below the lower channel.",
    risk: {
      max_position_size: 1.0,
      stop_loss_pct: null,
      take_profit_pct: null,
      trailing_stop_pct: 12.0
    },
    nodes: [
      makeStrategyNode("price", "indicator.price", { x: 60, y: 170 }, {
        label: "Close Price",
        params: { field: "close" }
      }),
      makeStrategyNode("upper", "indicator.donchian", { x: 60, y: 40 }, {
        label: "Donchian Upper 55",
        description: "Highest high over the previous 55 bars.",
        params: { window: 55, line: "upper" }
      }),
      makeStrategyNode("lower", "indicator.donchian", { x: 60, y: 310 }, {
        label: "Donchian Lower 20",
        description: "Lowest low over the previous 20 bars.",
        params: { window: 20, line: "lower" }
      }),
      makeStrategyNode("breakout", "condition.compare", { x: 410, y: 90 }, {
        label: "Price > Upper Channel",
        description: "Breakout condition for entering long.",
        params: { left: "price", operator: ">", right: "upper" }
      }),
      makeStrategyNode("breakdown", "condition.compare", { x: 410, y: 290 }, {
        label: "Price < Lower Channel",
        description: "Breakdown condition for exiting.",
        params: { left: "price", operator: "<", right: "lower" }
      }),
      makeStrategyNode("enter_long", "action.enter_long", { x: 760, y: 90 }, {
        label: "Enter Long",
        params: { size: 1.0 }
      }),
      makeStrategyNode("exit", "action.exit", { x: 760, y: 290 }, {
        label: "Exit Position"
      })
    ],
    edges: [
      strategyEdge("price-to-breakout", "price", "breakout", "input", "input"),
      strategyEdge("upper-to-breakout", "upper", "breakout", "input", "input"),
      strategyEdge("price-to-breakdown", "price", "breakdown", "input", "input"),
      strategyEdge("lower-to-breakdown", "lower", "breakdown", "input", "input"),
      strategyEdge("breakout-to-long", "breakout", "enter_long", "TRUE", "true"),
      strategyEdge("breakdown-to-exit", "breakdown", "exit", "TRUE", "true")
    ]
  };
}

export function rsiMeanReversionTemplate(): StrategyFlowSpec {
  return {
    name: "RSI Mean Reversion",
    description: "Enter long when RSI is oversold; exit when RSI recovers.",
    risk: {
      max_position_size: 1.0,
      stop_loss_pct: 7.0,
      take_profit_pct: 12.0,
      trailing_stop_pct: null
    },
    nodes: [
      makeStrategyNode("rsi", "indicator.rsi", { x: 80, y: 170 }, {
        label: "RSI 14",
        params: { window: 14, field: "close" }
      }),
      makeStrategyNode("oversold", "condition.compare", { x: 410, y: 90 }, {
        label: "RSI < 30",
        params: { left: "rsi", operator: "<", right: 30 }
      }),
      makeStrategyNode("normal", "condition.compare", { x: 410, y: 280 }, {
        label: "RSI > 50",
        params: { left: "rsi", operator: ">", right: 50 }
      }),
      makeStrategyNode("enter_long", "action.enter_long", { x: 760, y: 90 }, {
        label: "Enter Long",
        params: { size: 1.0 }
      }),
      makeStrategyNode("exit", "action.exit", { x: 760, y: 280 }, {
        label: "Exit Position"
      })
    ],
    edges: [
      strategyEdge("rsi-to-oversold", "rsi", "oversold", "input", "input"),
      strategyEdge("rsi-to-normal", "rsi", "normal", "input", "input"),
      strategyEdge("oversold-to-long", "oversold", "enter_long", "TRUE", "true"),
      strategyEdge("normal-to-exit", "normal", "exit", "TRUE", "true")
    ]
  };
}

export function bollingerMeanReversionTemplate(): StrategyFlowSpec {
  return {
    name: "Bollinger Mean Reversion",
    description: "Enter below the lower Bollinger Band and exit near the middle band.",
    risk: {
      max_position_size: 1.0,
      stop_loss_pct: 6.0,
      take_profit_pct: null,
      trailing_stop_pct: null
    },
    nodes: [
      makeStrategyNode("price", "indicator.price", { x: 70, y: 170 }, {
        label: "Close Price",
        params: { field: "close" }
      }),
      makeStrategyNode("lower", "indicator.bollinger", { x: 70, y: 40 }, {
        label: "Lower Band",
        params: { window: 20, num_std: 2, line: "lower" }
      }),
      makeStrategyNode("mid", "indicator.bollinger", { x: 70, y: 310 }, {
        label: "Middle Band",
        params: { window: 20, num_std: 2, line: "mid" }
      }),
      makeStrategyNode("below_lower", "condition.compare", { x: 410, y: 90 }, {
        label: "Price < Lower Band",
        params: { left: "price", operator: "<", right: "lower" }
      }),
      makeStrategyNode("above_mid", "condition.compare", { x: 410, y: 290 }, {
        label: "Price > Middle Band",
        params: { left: "price", operator: ">", right: "mid" }
      }),
      makeStrategyNode("enter_long", "action.enter_long", { x: 760, y: 90 }, {
        label: "Enter Long",
        params: { size: 1.0 }
      }),
      makeStrategyNode("exit", "action.exit", { x: 760, y: 290 }, {
        label: "Exit Position"
      })
    ],
    edges: [
      strategyEdge("price-to-below", "price", "below_lower", "input", "input"),
      strategyEdge("lower-to-below", "lower", "below_lower", "input", "input"),
      strategyEdge("price-to-above", "price", "above_mid", "input", "input"),
      strategyEdge("mid-to-above", "mid", "above_mid", "input", "input"),
      strategyEdge("below-to-long", "below_lower", "enter_long", "TRUE", "true"),
      strategyEdge("above-to-exit", "above_mid", "exit", "TRUE", "true")
    ]
  };
}

export const strategyTemplates = {
  "Simple MA Crossover": simpleMaTemplate,
  "Buy and Hold": buyAndHoldTemplate,
  "Monthly DCA": monthlyDcaTemplate,
  "Donchian Channel Breakout": donchianBreakoutTemplate,
  "RSI Mean Reversion": rsiMeanReversionTemplate,
  "Bollinger Mean Reversion": bollingerMeanReversionTemplate
} as const;

export type StrategyTemplateName = keyof typeof strategyTemplates;

export function getStrategyTemplate(name: StrategyTemplateName): StrategyFlowSpec {
  return strategyTemplates[name]();
}
