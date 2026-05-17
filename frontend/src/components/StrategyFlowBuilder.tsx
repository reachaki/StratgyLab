import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, DragEvent, ReactNode, SetStateAction } from "react";
import Plot from "react-plotly.js";
import type { Layout } from "plotly.js";
import {
  Background,
  BaseEdge,
  Connection,
  Controls,
  Handle,
  MiniMap,
  NodeProps,
  Position,
  ReactFlow,
  ReactFlowInstance,
  ReactFlowProvider,
  addEdge,
  useNodes,
  useEdgesState,
  useNodesState
} from "@xyflow/react";
import type { EdgeProps } from "@xyflow/react";
import {
  BookOpen,
  Boxes,
  CheckCircle2,
  HelpCircle,
  Play,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import { compileStrategy, streamBacktest } from "../lib/api";
import {
  blockCatalog,
  getStrategyTemplate,
  makeStrategyNode,
  simpleMaTemplate,
  strategyEdge,
  strategyTemplates,
  type BlockType,
  type StrategyTemplateName
} from "../lib/simpleMaTemplate";
import type {
  BacktestSettings,
  BacktestUpdate,
  ChartPayload,
  EdgeBranch,
  EdgeLabel,
  MarketSettings,
  SeriesPoint,
  StrategyFlowSpec,
  StrategyEdge,
  StrategyNode,
  StrategyNodeData
} from "../lib/types";

const categoryStyles: Record<string, { fill: string; border: string; text: string }> = {
  Indicators: { fill: "#dbeafe", border: "#2563eb", text: "#0f172a" },
  Conditions: { fill: "#ffedd5", border: "#f97316", text: "#0f172a" },
  Actions: { fill: "#dcfce7", border: "#16a34a", text: "#0f172a" },
  Logic: { fill: "#fef3c7", border: "#d97706", text: "#0f172a" }
};

const metricHelp: Record<string, string> = {
  sharpe: "Risk-adjusted return: average return divided by return volatility. Higher is better, but it can be unstable with small samples.",
  sortino: "Like Sharpe, but only penalizes downside volatility. Higher is better.",
  max_drawdown: "Largest peak-to-trough equity loss during the test. More negative means deeper pain.",
  calmar: "Annualized return divided by absolute max drawdown. Higher means better return for the drawdown taken.",
  total_return: "Total percentage gain or loss over the tested period.",
  win_rate: "Share of bars with positive strategy return. Useful, but not enough on its own."
};

const nodeTypes = {
  strategyNode: StrategyNodeCard
};

const edgeTypes = {
  smartStep: SmartRoutedEdge
};

const ukBankRateHistory = [
  { date: "2000-01-13", rate: 5.75 },
  { date: "2000-02-10", rate: 6.0 },
  { date: "2001-02-08", rate: 5.75 },
  { date: "2001-04-05", rate: 5.5 },
  { date: "2001-05-10", rate: 5.25 },
  { date: "2001-08-02", rate: 5.0 },
  { date: "2001-09-18", rate: 4.75 },
  { date: "2001-10-04", rate: 4.5 },
  { date: "2001-11-08", rate: 4.0 },
  { date: "2003-02-06", rate: 3.75 },
  { date: "2003-07-10", rate: 3.5 },
  { date: "2003-11-06", rate: 3.75 },
  { date: "2004-02-05", rate: 4.0 },
  { date: "2004-05-06", rate: 4.25 },
  { date: "2004-06-10", rate: 4.5 },
  { date: "2004-08-05", rate: 4.75 },
  { date: "2005-08-04", rate: 4.5 },
  { date: "2006-08-03", rate: 4.75 },
  { date: "2006-11-09", rate: 5.0 },
  { date: "2007-01-11", rate: 5.25 },
  { date: "2007-05-10", rate: 5.5 },
  { date: "2007-07-05", rate: 5.75 },
  { date: "2007-12-06", rate: 5.5 },
  { date: "2008-02-07", rate: 5.25 },
  { date: "2008-04-10", rate: 5.0 },
  { date: "2008-10-08", rate: 4.5 },
  { date: "2008-11-06", rate: 3.0 },
  { date: "2008-12-04", rate: 2.0 },
  { date: "2009-01-08", rate: 1.5 },
  { date: "2009-02-05", rate: 1.0 },
  { date: "2009-03-05", rate: 0.5 },
  { date: "2016-08-04", rate: 0.25 },
  { date: "2017-11-02", rate: 0.5 },
  { date: "2018-08-02", rate: 0.75 },
  { date: "2020-03-11", rate: 0.25 },
  { date: "2020-03-19", rate: 0.1 },
  { date: "2021-12-16", rate: 0.25 },
  { date: "2022-02-03", rate: 0.5 },
  { date: "2022-03-17", rate: 0.75 },
  { date: "2022-05-05", rate: 1.0 },
  { date: "2022-06-16", rate: 1.25 },
  { date: "2022-08-04", rate: 1.75 },
  { date: "2022-09-22", rate: 2.25 },
  { date: "2022-11-03", rate: 3.0 },
  { date: "2022-12-15", rate: 3.5 },
  { date: "2023-02-02", rate: 4.0 },
  { date: "2023-03-23", rate: 4.25 },
  { date: "2023-05-11", rate: 4.5 },
  { date: "2023-06-22", rate: 5.0 },
  { date: "2023-08-03", rate: 5.25 },
  { date: "2024-08-01", rate: 5.0 },
  { date: "2024-11-07", rate: 4.75 },
  { date: "2025-02-06", rate: 4.5 },
  { date: "2025-05-08", rate: 4.25 },
  { date: "2025-08-07", rate: 4.0 },
  { date: "2025-12-18", rate: 3.75 }
] as const;

const latestUkBankRate = ukBankRateHistory[ukBankRateHistory.length - 1];

const beginnerBlockTypes = new Set<BlockType>([
  "indicator.price",
  "indicator.sma",
  "indicator.rsi",
  "condition.crossover",
  "condition.compare",
  "action.enter_long",
  "action.exit",
  "trigger.start",
  "trigger.recurring_deposit"
]);

const defaultSettings: BacktestSettings = {
  train_window: 180,
  train_step: 30,
  n_permutations: 25,
  transaction_cost_bps: 1.0,
  periods_per_year: 252,
  objective_metric: "sharpe",
  seed: 42,
  run_permutation: true,
  initial_capital: 10000,
  recurring_deposit_amount: 0,
  recurring_deposit_frequency: "none",
  cash_interest_mode: "uk_base_rate",
  cash_interest_annual_pct: 0
};

const defaultMarket: MarketSettings = {
  source: "yfinance",
  symbol: "SPY",
  start: "2020-01-01",
  end: "",
  interval: "1d"
};

export function StrategyFlowBuilder() {
  return (
    <ReactFlowProvider>
      <StrategyFlowBuilderInner />
    </ReactFlowProvider>
  );
}

function StrategyFlowBuilderInner() {
  const template = useMemo(() => simpleMaTemplate(), []);
  const [nodes, setNodes, onNodesChange] = useNodesState<StrategyNode>(template.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<StrategyEdge>(template.edges);
  const [name, setName] = useState(template.name);
  const [description, setDescription] = useState(template.description);
  const [settings, setSettings] = useState<BacktestSettings>(defaultSettings);
  const [market, setMarket] = useState<MarketSettings>(defaultMarket);
  const [compiledPythonCode, setCompiledPythonCode] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [status, setStatus] = useState("Ready. The Simple MA Crossover template is already connected.");
  const [logs, setLogs] = useState<string[]>([]);
  const [chart, setChart] = useState<ChartPayload | null>(null);
  const [metrics, setMetrics] = useState<Record<string, number | null>>({});
  const [permutationValues, setPermutationValues] = useState<Array<number | null>>([]);
  const [permutationRealValue, setPermutationRealValue] = useState<number | null>(null);
  const [permutationPValue, setPermutationPValue] = useState<number | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [showTour, setShowTour] = useState(false);
  const [tourStep, setTourStep] = useState(0);
  const [beginnerMode, setBeginnerMode] = useState(false);
  const [showCodePreview, setShowCodePreview] = useState(false);
  const [showConsole, setShowConsole] = useState(false);
  const reactFlow = useRef<ReactFlowInstance<StrategyNode, StrategyEdge> | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const chartsRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!window.localStorage.getItem("strategy-lab-react-builder-seen")) {
      setShowTour(true);
      setBeginnerMode(true);
    }
  }, []);

  const strategy = useMemo<StrategyFlowSpec>(
    () => ({
      name,
      description,
      nodes,
      edges,
      risk: {
        max_position_size: 1.0,
        stop_loss_pct: null,
        take_profit_pct: null,
        trailing_stop_pct: null
      }
    }),
    [description, edges, name, nodes]
  );

  const applyTemplate = useCallback((templateName: StrategyTemplateName) => {
    const next = getStrategyTemplate(templateName);
    setName(next.name);
    setDescription(next.description);
    setNodes(next.nodes);
    setEdges(next.edges);
    setCompiledPythonCode("");
    setChart(null);
    setMetrics({});
    setPermutationValues([]);
    setPermutationRealValue(null);
    setPermutationPValue(null);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    appendLog(setLogs, `Loaded ${next.name} template as editable block logic.`);
  }, [setEdges, setNodes]);

  const loadTutorialExample = useCallback(() => {
    applyTemplate("Simple MA Crossover");
    setBeginnerMode(true);
    setTourStep(1);
    setStatus("Loaded the Simple MA Crossover example. Follow the arrows from indicators to conditions to actions.");
  }, [applyTemplate]);

  const createBlankStrategy = useCallback(() => {
    setName("Untitled Strategy");
    setDescription("Start by dragging indicators and conditions onto the canvas.");
    setNodes([]);
    setEdges([]);
    setCompiledPythonCode("");
    setChart(null);
    setMetrics({});
    setPermutationValues([]);
    setPermutationRealValue(null);
    setPermutationPValue(null);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setStatus("Blank strategy: drag blocks from the library to get started.");
    appendLog(setLogs, "Created a new blank strategy canvas.");
  }, [setEdges, setNodes]);

  const closeTour = useCallback(() => {
    window.localStorage.setItem("strategy-lab-react-builder-seen", "true");
    setShowTour(false);
  }, []);

  const startTour = useCallback(() => {
    setTourStep(0);
    setShowTour(true);
    setBeginnerMode(true);
  }, []);

  const scrollToCharts = useCallback(() => {
    window.setTimeout(() => {
      chartsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
  }, []);

  useEffect(() => {
    if (!showTour) {
      return;
    }
    const targetId = tourStep === 1 ? "tour-examples" : tourStep === 2 ? "tour-run-graphs" : tourStep === 3 ? "tour-results" : "";
    if (!targetId) {
      return;
    }
    window.setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  }, [showTour, tourStep]);

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) {
        return;
      }
      const target = nodes.find((node) => node.id === connection.target);
      const branch = inferEdgeBranch(target);
      const label = labelForBranch(branch);
      const edge = strategyEdge(
        `edge-${connection.source}-${connection.target}-${Date.now()}`,
        connection.source,
        connection.target,
        label,
        branch
      );
      setCompiledPythonCode("");
      setEdges((existing) => addEdge({ ...edge, ...connection }, existing));
    },
    [nodes, setEdges, setCompiledPythonCode]
  );

  const selectedEdge = useMemo(
    () => edges.find((edge) => edge.id === selectedEdgeId) ?? null,
    [edges, selectedEdgeId]
  );

  const selectedNode = useMemo(
    () => nodes.find((node) => node.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId]
  );

  const updateSelectedEdgeBranch = useCallback(
    (branch: EdgeBranch) => {
      setCompiledPythonCode("");
      setEdges((existing) =>
        existing.map((edge) => {
          if (edge.id !== selectedEdgeId) {
            return edge;
          }
          return restyleEdge(edge, branch);
        })
      );
    },
    [selectedEdgeId, setEdges, setCompiledPythonCode]
  );

  const removeSelectedEdge = useCallback(() => {
    if (!selectedEdgeId) {
      return;
    }
    setCompiledPythonCode("");
    setEdges((existing) => existing.filter((edge) => edge.id !== selectedEdgeId));
    setSelectedEdgeId(null);
  }, [selectedEdgeId, setEdges, setCompiledPythonCode]);

  const patchNode = useCallback(
    (nodeId: string, patch: Partial<StrategyNodeData>) => {
      setCompiledPythonCode("");
      setNodes((existing) =>
        existing.map((node) => {
          if (node.id !== nodeId) {
            return node;
          }
          return {
            ...node,
            data: {
              ...node.data,
              ...patch,
              params: {
                ...node.data.params,
                ...(patch.params ?? {})
              }
            }
          };
        })
      );
    },
    [setCompiledPythonCode, setNodes]
  );

  const removeNode = useCallback(
    (nodeId: string) => {
      setCompiledPythonCode("");
      setNodes((existing) => existing.filter((node) => node.id !== nodeId));
      setEdges((existing) => existing.filter((edge) => edge.source !== nodeId && edge.target !== nodeId));
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
    },
    [setEdges, setCompiledPythonCode, setNodes]
  );

  const onDragStart = (event: DragEvent, blockType: BlockType) => {
    event.dataTransfer.setData("application/strategy-block", blockType);
    event.dataTransfer.effectAllowed = "move";
  };

  const onDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault();
      const blockType = event.dataTransfer.getData("application/strategy-block") as BlockType;
      if (!blockType || !reactFlow.current) {
        return;
      }
      const position = reactFlow.current.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY
      });
      setCompiledPythonCode("");
      setNodes((existing) => existing.concat(makeCanvasNode(blockType, position, existing)));
    },
    [setCompiledPythonCode, setNodes]
  );

  const onDragOver = useCallback((event: DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const compileCurrentStrategy = async (options: { showPreview?: boolean } = {}): Promise<boolean> => {
    setStatus("Compiling visual flow into Python...");
    const validationError = validateFlowReferences(strategy);
    if (validationError) {
      setStatus(validationError);
      appendLog(setLogs, validationError);
      return false;
    }
    try {
      const code = await compileStrategy(strategy);
      setCompiledPythonCode(code);
      setStatus("Compiled Python code is ready.");
      appendLog(setLogs, "Compiled Python code from React Flow nodes and edges.");
      if (options.showPreview) {
        setShowCodePreview(true);
      }
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not compile strategy.";
      setStatus(message);
      appendLog(setLogs, message);
      return false;
    }
  };

  const generateCode = async () => {
    await compileCurrentStrategy({ showPreview: true });
  };

  const runBacktest = async () => {
    if (isRunning) {
      return;
    }
    const compiled = await compileCurrentStrategy();
    if (!compiled) {
      return;
    }
    setIsRunning(true);
    setChart(null);
    setMetrics({});
    setPermutationValues([]);
    setPermutationRealValue(null);
    setPermutationPValue(null);
    setStatus("Connecting to Strategy Lab backend...");
    appendLog(setLogs, `Started live walk-forward run on ${market.source === "demo" ? "demo data" : `${market.symbol.toUpperCase()} ${market.interval}`}.`);
    scrollToCharts();

    try {
      socketRef.current = streamBacktest(strategy, settings, market, {
        onUpdate: (update) =>
          handleBacktestUpdate(
            update,
            setStatus,
            setLogs,
            setCompiledPythonCode,
            setChart,
            setMetrics,
            setPermutationValues,
            setPermutationRealValue,
            setPermutationPValue
          ),
        onError: (message) => {
          setStatus(message);
          appendLog(setLogs, message);
          setIsRunning(false);
        },
        onClose: () => {
          setIsRunning(false);
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not start live backtest.";
      setStatus(message);
      appendLog(setLogs, message);
      setIsRunning(false);
    }
  };

  const stopBacktest = () => {
    socketRef.current?.close();
    setIsRunning(false);
    setStatus("Stopped live run.");
  };

  return (
    <main className="flex min-h-screen flex-col bg-slate-950 text-slate-50">
      <header className="border-b border-slate-800 bg-slate-950/95 px-6 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              <Sparkles className="h-5 w-5 text-emerald-300" />
              <h1>Strategy Lab</h1>
            </div>
            <p className="mt-1 max-w-3xl text-sm text-slate-300">
              Build visual logic, compile it into a Python strategy class, then stream live walk-forward and permutation updates.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              className="rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-slate-100"
              value={name in strategyTemplates ? name : "Simple MA Crossover"}
              onChange={(event) => applyTemplate(event.target.value as StrategyTemplateName)}
              title="Load an existing strategy as visual block logic."
            >
              {(Object.keys(strategyTemplates) as StrategyTemplateName[]).map((templateName) => (
                <option key={templateName} value={templateName}>
                  {templateName}
                </option>
              ))}
            </select>
            <button className="rounded-md border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-slate-800" onClick={startTour}>
              Tutorial
            </button>
            <button className="rounded-md border border-sky-500/70 px-4 py-2 text-sm font-bold text-sky-100 hover:bg-sky-950" onClick={createBlankStrategy}>
              New blank strategy
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 flex-col">
        <section className="grid h-[600px] min-h-[600px] grid-cols-[300px_minmax(520px,1fr)_390px] items-stretch gap-4 p-4 pb-2">
          <BlockLibrary
            onDragStart={onDragStart}
            onLoadTemplate={applyTemplate}
            beginnerMode={beginnerMode}
            onShowAllBlocks={() => setBeginnerMode(false)}
            tourStep={showTour ? tourStep : null}
          />

          <section className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-slate-800 bg-slate-900">
            <div className="border-b border-slate-800 bg-slate-900 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold">Flowchart Canvas</h2>
                  <p className="text-xs font-semibold text-slate-300">
                    Drag blocks from the left. Connect handles to define logic flow. Green arrows are TRUE paths.
                  </p>
                </div>
                <FlowLegend />
              </div>
            </div>
            <div className="flex-1 min-h-[500px]" onDrop={onDrop} onDragOver={onDragOver}>
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeClick={(_, node) => {
                  setSelectedNodeId(node.id);
                  setSelectedEdgeId(null);
                }}
                onEdgeClick={(_, edge) => {
                  setSelectedEdgeId(edge.id);
                  setSelectedNodeId(null);
                }}
                onPaneClick={() => {
                  setSelectedNodeId(null);
                  setSelectedEdgeId(null);
                }}
                onInit={(instance) => {
                  reactFlow.current = instance;
                }}
                fitView
                fitViewOptions={{ padding: 0.18 }}
                defaultEdgeOptions={{
                  type: "smartStep",
                  animated: true,
                  style: { stroke: "#22c55e", strokeWidth: 5 }
                }}
              >
                <Background color="#334155" gap={20} />
                <Controls />
                <MiniMap pannable zoomable nodeColor={(node) => categoryStyles[(node.data as StrategyNodeData).category]?.border ?? "#64748b"} />
              </ReactFlow>
            </div>
          </section>

          <RightRail
            name={name}
            description={description}
            settings={settings}
            market={market}
            compiledPythonCode={compiledPythonCode}
            status={status}
            isRunning={isRunning}
            onNameChange={setName}
            onDescriptionChange={setDescription}
            onSettingsChange={setSettings}
            onMarketChange={setMarket}
            onGenerateCode={generateCode}
            onRun={runBacktest}
            onStop={stopBacktest}
            onOpenConsole={() => setShowConsole(true)}
            nodes={nodes}
            selectedNode={selectedNode}
            onPatchNode={patchNode}
            onRemoveNode={removeNode}
            selectedEdge={selectedEdge}
            onUpdateEdgeBranch={updateSelectedEdgeBranch}
            onRemoveEdge={removeSelectedEdge}
          />
        </section>

        <section ref={chartsRef} className="grid min-h-[560px] scroll-mt-4 grid-cols-[minmax(0,1fr)_390px] items-start gap-4 px-4 pb-4">
          <ChartsPanel
            chart={chart}
            permutationValues={permutationValues}
            permutationRealValue={permutationRealValue}
            settings={settings}
            metrics={metrics}
            isRunning={isRunning}
            onRun={runBacktest}
            onStop={stopBacktest}
            tourStep={showTour ? tourStep : null}
          />
          <aside className="flex flex-col gap-4">
            <OverfittingGauge
              pValue={permutationPValue}
              metrics={metrics}
              permutationCount={permutationValues.length}
              tradeCount={chart?.trades.length ?? 0}
            />
          </aside>
        </section>
      </div>

      {showCodePreview ? <CodePreviewModal code={compiledPythonCode} onGenerate={generateCode} onClose={() => setShowCodePreview(false)} /> : null}
      {showConsole ? <ConsoleModal logs={logs} onClose={() => setShowConsole(false)} /> : null}

      {showTour ? (
        <GuidedTutorial
          step={tourStep}
          onStepChange={setTourStep}
          onClose={closeTour}
          onLoadTemplate={() => {
            loadTutorialExample();
            setTourStep(2);
          }}
          onRun={runBacktest}
        />
      ) : null}
    </main>
  );
}

function StrategyNodeCard({ data }: NodeProps<StrategyNode>) {
  const style = categoryStyles[data.category] ?? categoryStyles.Logic;
  return (
    <div className="w-[230px] rounded-lg border-2 bg-white shadow-xl" style={{ borderColor: style.border, color: style.text }}>
      <Handle type="target" position={Position.Left} style={{ background: style.border }} />
      <div className="rounded-t-md px-3 py-2 text-xs font-black uppercase tracking-wide text-white" style={{ background: style.border }}>
        {data.category}
      </div>
      <div className="px-3 py-3" style={{ background: style.fill }}>
        <div className="text-sm font-black">{data.label}</div>
        <div className="mt-1 text-xs font-medium text-slate-700">{data.description}</div>
        <div className="mt-2 rounded bg-white/70 px-2 py-1 text-[11px] font-semibold text-slate-700">
          {formatParams(data.params)}
        </div>
      </div>
      <Handle type="source" position={Position.Right} style={{ background: style.border }} />
    </div>
  );
}

type FlowPoint = {
  x: number;
  y: number;
};

type FlowRect = {
  x: number;
  y: number;
  right: number;
  bottom: number;
};

const nodeCardWidth = 230;
const nodeCardFallbackHeight = 118;
const edgeLead = 44;
const edgeObstaclePadding = 34;
const edgeGridMargin = 100;
const edgeCornerRadius = 18;
const bendPenalty = 28;

function SmartRoutedEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  style,
  label,
  labelStyle,
  selected,
  interactionWidth
}: EdgeProps<StrategyEdge>) {
  const flowNodes = useNodes<StrategyNode>();
  const points = useMemo(
    () =>
      routeEdgeAroundNodes(
        { x: sourceX, y: sourceY },
        { x: targetX, y: targetY },
        sourcePosition,
        targetPosition,
        obstacleRectsForNodes(flowNodes, source, target)
      ),
    [flowNodes, source, sourcePosition, sourceX, sourceY, target, targetPosition, targetX, targetY]
  );
  const path = useMemo(() => roundedOrthogonalPath(points), [points]);
  const labelPoint = useMemo(() => midpointAlongPath(points), [points]);
  const strokeWidth = typeof style?.strokeWidth === "number" ? style.strokeWidth : 4;

  return (
    <BaseEdge
      id={id}
      path={path}
      markerEnd={markerEnd}
      style={{
        ...style,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        strokeWidth: selected ? strokeWidth + 1 : strokeWidth
      }}
      label={label}
      labelX={labelPoint.x}
      labelY={labelPoint.y}
      labelStyle={labelStyle}
      labelShowBg
      labelBgStyle={{ fill: "#f8fafc", fillOpacity: 0.92 }}
      labelBgBorderRadius={6}
      interactionWidth={interactionWidth ?? 26}
    />
  );
}

function obstacleRectsForNodes(nodes: StrategyNode[], sourceId: string, targetId: string): FlowRect[] {
  return nodes
    .filter((node) => node.id !== sourceId && node.id !== targetId)
    .map((node) => {
      const width = Number(node.measured?.width ?? node.width ?? nodeCardWidth);
      const height = Number(node.measured?.height ?? node.height ?? nodeCardFallbackHeight);
      return {
        x: node.position.x - edgeObstaclePadding,
        y: node.position.y - edgeObstaclePadding,
        right: node.position.x + width + edgeObstaclePadding,
        bottom: node.position.y + height + edgeObstaclePadding
      };
    });
}

function routeEdgeAroundNodes(
  source: FlowPoint,
  target: FlowPoint,
  sourcePosition: Position,
  targetPosition: Position,
  obstacles: FlowRect[]
): FlowPoint[] {
  const sourceVector = vectorForPosition(sourcePosition);
  const targetVector = vectorForPosition(targetPosition);
  const start = {
    x: source.x + sourceVector.x * edgeLead,
    y: source.y + sourceVector.y * edgeLead
  };
  const end = {
    x: target.x + targetVector.x * edgeLead,
    y: target.y + targetVector.y * edgeLead
  };
  const routed = findGridRoute(start, end, obstacles);
  return simplifyPoints([source, start, ...routed.slice(1, -1), end, target]);
}

function vectorForPosition(position: Position): FlowPoint {
  if (position === Position.Left) {
    return { x: -1, y: 0 };
  }
  if (position === Position.Top) {
    return { x: 0, y: -1 };
  }
  if (position === Position.Bottom) {
    return { x: 0, y: 1 };
  }
  return { x: 1, y: 0 };
}

function findGridRoute(start: FlowPoint, end: FlowPoint, obstacles: FlowRect[]): FlowPoint[] {
  const roundedStart = roundPoint(start);
  const roundedEnd = roundPoint(end);
  const xCoords = sortedUniqueCoordinates([
    roundedStart.x,
    roundedEnd.x,
    ...obstacles.flatMap((rect) => [rect.x, rect.right]),
    Math.min(roundedStart.x, roundedEnd.x, ...obstacles.map((rect) => rect.x)) - edgeGridMargin,
    Math.max(roundedStart.x, roundedEnd.x, ...obstacles.map((rect) => rect.right)) + edgeGridMargin
  ]);
  const yCoords = sortedUniqueCoordinates([
    roundedStart.y,
    roundedEnd.y,
    ...obstacles.flatMap((rect) => [rect.y, rect.bottom]),
    Math.min(roundedStart.y, roundedEnd.y, ...obstacles.map((rect) => rect.y)) - edgeGridMargin,
    Math.max(roundedStart.y, roundedEnd.y, ...obstacles.map((rect) => rect.bottom)) + edgeGridMargin
  ]);
  const validPoints = new Map<string, FlowPoint>();
  for (const x of xCoords) {
    for (const y of yCoords) {
      const point = { x, y };
      if (!pointInsideAnyRect(point, obstacles)) {
        validPoints.set(pointKey(point), point);
      }
    }
  }

  type Direction = "h" | "v" | "none";
  type SearchState = {
    point: FlowPoint;
    direction: Direction;
    cost: number;
    key: string;
  };

  const startKey = pointKey(roundedStart);
  const endKey = pointKey(roundedEnd);
  const frontier: SearchState[] = [{ point: roundedStart, direction: "none", cost: 0, key: `${startKey}|none` }];
  const distances = new Map<string, number>([[`${startKey}|none`, 0]]);
  const previous = new Map<string, string>();
  const statePoint = new Map<string, FlowPoint>([[`${startKey}|none`, roundedStart]]);
  let bestEndKey = "";

  while (frontier.length > 0) {
    frontier.sort((left, right) => left.cost - right.cost);
    const current = frontier.shift();
    if (!current) {
      break;
    }
    if (current.cost !== distances.get(current.key)) {
      continue;
    }
    if (pointKey(current.point) === endKey) {
      bestEndKey = current.key;
      break;
    }

    for (const next of neighborPoints(current.point, xCoords, yCoords, validPoints, obstacles)) {
      const nextDirection: Direction = next.x === current.point.x ? "v" : "h";
      const turnCost = current.direction !== "none" && current.direction !== nextDirection ? bendPenalty : 0;
      const nextCost = current.cost + pointDistance(current.point, next) + turnCost;
      const nextKey = `${pointKey(next)}|${nextDirection}`;
      if (nextCost >= (distances.get(nextKey) ?? Number.POSITIVE_INFINITY)) {
        continue;
      }
      distances.set(nextKey, nextCost);
      previous.set(nextKey, current.key);
      statePoint.set(nextKey, next);
      frontier.push({ point: next, direction: nextDirection, cost: nextCost, key: nextKey });
    }
  }

  if (!bestEndKey) {
    const laneX = Math.max(roundedStart.x, roundedEnd.x, ...obstacles.map((rect) => rect.right)) + edgeGridMargin;
    return simplifyPoints([roundedStart, { x: laneX, y: roundedStart.y }, { x: laneX, y: roundedEnd.y }, roundedEnd]);
  }

  const reversed: FlowPoint[] = [];
  for (let key = bestEndKey; key; key = previous.get(key) ?? "") {
    const point = statePoint.get(key);
    if (point) {
      reversed.push(point);
    }
  }
  return simplifyPoints(reversed.reverse());
}

function neighborPoints(
  point: FlowPoint,
  xCoords: number[],
  yCoords: number[],
  validPoints: Map<string, FlowPoint>,
  obstacles: FlowRect[]
): FlowPoint[] {
  const neighbors: FlowPoint[] = [];
  const xIndex = xCoords.indexOf(point.x);
  const yIndex = yCoords.indexOf(point.y);
  const candidates = [
    { x: xCoords[xIndex - 1], y: point.y },
    { x: xCoords[xIndex + 1], y: point.y },
    { x: point.x, y: yCoords[yIndex - 1] },
    { x: point.x, y: yCoords[yIndex + 1] }
  ];

  for (const candidate of candidates) {
    if (!Number.isFinite(candidate.x) || !Number.isFinite(candidate.y)) {
      continue;
    }
    const validPoint = validPoints.get(pointKey(candidate));
    if (validPoint && segmentIsClear(point, validPoint, obstacles)) {
      neighbors.push(validPoint);
    }
  }
  return neighbors;
}

function sortedUniqueCoordinates(values: number[]): number[] {
  return Array.from(new Set(values.map((value) => Number(value.toFixed(2))))).sort((left, right) => left - right);
}

function roundPoint(point: FlowPoint): FlowPoint {
  return {
    x: Number(point.x.toFixed(2)),
    y: Number(point.y.toFixed(2))
  };
}

function pointKey(point: FlowPoint): string {
  return `${point.x.toFixed(2)},${point.y.toFixed(2)}`;
}

function pointInsideAnyRect(point: FlowPoint, rects: FlowRect[]): boolean {
  return rects.some((rect) => point.x > rect.x && point.x < rect.right && point.y > rect.y && point.y < rect.bottom);
}

function segmentIsClear(start: FlowPoint, end: FlowPoint, rects: FlowRect[]): boolean {
  if (start.x !== end.x && start.y !== end.y) {
    return false;
  }
  return !rects.some((rect) => segmentIntersectsRect(start, end, rect));
}

function segmentIntersectsRect(start: FlowPoint, end: FlowPoint, rect: FlowRect): boolean {
  const minX = Math.min(start.x, end.x);
  const maxX = Math.max(start.x, end.x);
  const minY = Math.min(start.y, end.y);
  const maxY = Math.max(start.y, end.y);
  if (start.y === end.y) {
    return start.y > rect.y && start.y < rect.bottom && minX < rect.right && maxX > rect.x;
  }
  return start.x > rect.x && start.x < rect.right && minY < rect.bottom && maxY > rect.y;
}

function simplifyPoints(points: FlowPoint[]): FlowPoint[] {
  const withoutDuplicates = points.filter((point, index) => index === 0 || point.x !== points[index - 1].x || point.y !== points[index - 1].y);
  return withoutDuplicates.filter((point, index, all) => {
    if (index === 0 || index === all.length - 1) {
      return true;
    }
    const previous = all[index - 1];
    const next = all[index + 1];
    return !(previous.x === point.x && point.x === next.x) && !(previous.y === point.y && point.y === next.y);
  });
}

function roundedOrthogonalPath(points: FlowPoint[]): string {
  if (points.length === 0) {
    return "";
  }
  if (points.length === 1) {
    return `M ${points[0].x} ${points[0].y}`;
  }

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const next = points[index + 1];
    if ((previous.x === current.x && current.x === next.x) || (previous.y === current.y && current.y === next.y)) {
      path += ` L ${current.x} ${current.y}`;
      continue;
    }

    const radius = Math.min(edgeCornerRadius, pointDistance(previous, current) / 2, pointDistance(current, next) / 2);
    const before = moveToward(current, previous, radius);
    const after = moveToward(current, next, radius);
    path += ` L ${before.x} ${before.y} Q ${current.x} ${current.y} ${after.x} ${after.y}`;
  }

  const last = points[points.length - 1];
  return `${path} L ${last.x} ${last.y}`;
}

function midpointAlongPath(points: FlowPoint[]): FlowPoint {
  if (points.length === 0) {
    return { x: 0, y: 0 };
  }
  const totalLength = points.slice(1).reduce((sum, point, index) => sum + pointDistance(points[index], point), 0);
  let travelled = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const length = pointDistance(previous, current);
    if (travelled + length >= totalLength / 2) {
      const ratio = length === 0 ? 0 : (totalLength / 2 - travelled) / length;
      return {
        x: previous.x + (current.x - previous.x) * ratio,
        y: previous.y + (current.y - previous.y) * ratio
      };
    }
    travelled += length;
  }
  return points[points.length - 1];
}

function moveToward(from: FlowPoint, to: FlowPoint, distance: number): FlowPoint {
  const length = pointDistance(from, to);
  if (length === 0) {
    return from;
  }
  return {
    x: from.x + ((to.x - from.x) / length) * distance,
    y: from.y + ((to.y - from.y) / length) * distance
  };
}

function pointDistance(start: FlowPoint, end: FlowPoint): number {
  return Math.abs(start.x - end.x) + Math.abs(start.y - end.y);
}

function BlockLibrary({
  onDragStart,
  onLoadTemplate,
  beginnerMode,
  onShowAllBlocks,
  tourStep
}: {
  onDragStart: (event: DragEvent, blockType: BlockType) => void;
  onLoadTemplate: (templateName: StrategyTemplateName) => void;
  beginnerMode: boolean;
  onShowAllBlocks: () => void;
  tourStep: number | null;
}) {
  const grouped = useMemo(() => {
    return Object.entries(blockCatalog).reduce<Record<string, Array<[BlockType, (typeof blockCatalog)[BlockType]]>>>((acc, [key, block]) => {
      if (beginnerMode && !beginnerBlockTypes.has(key as BlockType)) {
        return acc;
      }
      acc[block.category] = acc[block.category] ?? [];
      acc[block.category].push([key as BlockType, block]);
      return acc;
    }, {});
  }, [beginnerMode]);

  return (
    <aside className="h-full overflow-y-auto rounded-lg border border-slate-800 bg-slate-900 p-4">
      <div className="mb-4 flex items-center gap-2">
        <Boxes className="h-5 w-5 text-emerald-300" />
        <div>
          <h2 className="font-bold">Block Library</h2>
          <p className="text-xs text-slate-300">Drag a block onto the canvas.</p>
        </div>
      </div>
      <div className="mb-4 rounded-lg border border-emerald-900 bg-emerald-950/30 p-3">
        <div className="flex items-center gap-2 text-sm font-black text-emerald-100">
          <BookOpen className="h-4 w-4 text-emerald-300" />
          How to Build Strategies
        </div>
        <ol className="mt-2 space-y-1 text-xs leading-5 text-slate-200">
          <li><span className="font-bold text-white">1.</span> Drag indicators like SMA, RSI, or Price.</li>
          <li><span className="font-bold text-white">2.</span> Add conditions like Crossover or Compare.</li>
          <li><span className="font-bold text-white">3.</span> Connect arrows: blue means input, green means TRUE.</li>
          <li><span className="font-bold text-white">4.</span> Add actions like Enter Long or Exit.</li>
        </ol>
      </div>
      {beginnerMode ? (
        <div className="mb-4 rounded-lg border border-sky-800 bg-sky-950/40 p-3">
          <div className="text-sm font-black text-sky-100">Beginner blocks only</div>
          <p className="mt-1 text-xs leading-5 text-sky-100/80">
            Advanced blocks are hidden during the tutorial so the first canvas stays calm.
          </p>
          <button className="mt-2 w-full rounded border border-sky-600 px-3 py-2 text-xs font-black text-sky-100 hover:bg-sky-900" onClick={onShowAllBlocks}>
            Show all blocks
          </button>
        </div>
      ) : null}
      {(["Indicators", "Conditions", "Actions", "Logic"] as const).map((category) => (
        <details key={category} open className="mb-3 rounded-md border border-slate-800 bg-slate-950">
          <summary className="cursor-pointer px-3 py-2 text-sm font-bold">{category}</summary>
          <div className="space-y-2 p-2">
            {(grouped[category] ?? []).map(([blockType, block]) => {
              const style = categoryStyles[category];
              return (
                <div
                  key={blockType}
                  draggable
                  onDragStart={(event) => onDragStart(event, blockType)}
                  className="cursor-grab rounded-md border-l-8 p-3 shadow active:cursor-grabbing"
                  style={{ background: style.fill, borderLeftColor: style.border, color: style.text }}
                  title={block.description}
                >
                  <div className="text-sm font-black">{block.label}</div>
                  <div className="mt-1 text-xs font-medium text-slate-700">{block.description}</div>
                </div>
              );
            })}
          </div>
        </details>
      ))}
      <div id="tour-examples" className={`mt-4 scroll-mt-6 rounded-md border bg-slate-950 p-3 transition ${tourStep === 1 ? "border-red-400 shadow-lg shadow-red-500/30 ring-2 ring-red-500/70" : "border-slate-800"}`}>
        <div className="text-sm font-bold text-slate-100">Existing strategies → blocks</div>
        <p className="mt-1 text-xs leading-5 text-slate-300">
          These are adapter templates for known Python strategies. Donchian is reconstructed as editable block logic; arbitrary Python reverse-compilation is a later feature.
        </p>
        <div className="mt-3 space-y-2">
          {(Object.keys(strategyTemplates) as StrategyTemplateName[]).map((templateName) => (
            <button
              key={templateName}
              className={`w-full rounded border px-3 py-2 text-left text-xs font-bold text-slate-100 hover:bg-slate-800 ${tourStep === 1 && templateName === "Simple MA Crossover" ? "border-red-400 bg-red-950/50 ring-2 ring-red-500" : "border-slate-700"}`}
              onClick={() => onLoadTemplate(templateName)}
            >
              Load {templateName}
            </button>
          ))}
        </div>
      </div>
    </aside>
  );
}

function RightRail(props: {
  name: string;
  description: string;
  settings: BacktestSettings;
  market: MarketSettings;
  compiledPythonCode: string;
  status: string;
  isRunning: boolean;
  nodes: StrategyNode[];
  selectedNode: StrategyNode | null;
  selectedEdge: StrategyEdge | null;
  onNameChange: (value: string) => void;
  onDescriptionChange: (value: string) => void;
  onSettingsChange: (value: BacktestSettings) => void;
  onMarketChange: (value: MarketSettings) => void;
  onGenerateCode: () => void;
  onRun: () => void;
  onStop: () => void;
  onOpenConsole: () => void;
  onPatchNode: (nodeId: string, patch: Partial<StrategyNodeData>) => void;
  onRemoveNode: (nodeId: string) => void;
  onUpdateEdgeBranch: (branch: EdgeBranch) => void;
  onRemoveEdge: () => void;
}) {
  return (
    <aside className="min-h-0 overflow-y-auto rounded-lg border border-slate-800 bg-slate-900">
      <div className="border-b border-slate-800 p-4">
        <h2 className="flex items-center gap-2 font-bold">
          <Play className="h-5 w-5 text-red-300" />
          Run Strategy
        </h2>
        <p className="mt-2 text-xs leading-5 text-slate-300">
          Test Now automatically compiles the blocks into Python, then runs the validation engine.
        </p>
      </div>

      <div className="space-y-4 p-4">
        <MarketEditor market={props.market} onChange={props.onMarketChange} />

        <div className="rounded-md border border-slate-800 bg-slate-950 p-3">
          <div className="mb-2 flex items-center gap-2 text-xs font-bold text-slate-300">
            <CheckCircle2 className="h-4 w-4 text-emerald-300" />
            {props.status}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              className="flex items-center justify-center gap-2 rounded-md bg-red-600 px-3 py-3 text-sm font-black text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={props.isRunning}
              onClick={props.onRun}
            >
              <Play className="h-4 w-4" />
              Test Now
            </button>
            <button
              className="rounded-md border border-slate-700 px-3 py-3 text-sm font-bold text-slate-100 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!props.isRunning}
              onClick={props.onStop}
            >
              Stop
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button className="rounded-md border border-sky-700 px-3 py-2 text-xs font-bold text-sky-100 hover:bg-sky-950" onClick={props.onGenerateCode}>
              View Python Code
            </button>
            <button className="rounded-md border border-emerald-700 px-3 py-2 text-xs font-bold text-emerald-100 hover:bg-emerald-950" onClick={props.onOpenConsole}>
              Open Live Console
            </button>
          </div>
        </div>

        <label className="block">
          <span className="text-xs font-bold text-slate-300">Strategy name</span>
          <input className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" value={props.name} onChange={(event) => props.onNameChange(event.target.value)} />
        </label>
        <label className="block">
          <span className="text-xs font-bold text-slate-300">Description</span>
          <textarea className="mt-1 h-16 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" value={props.description} onChange={(event) => props.onDescriptionChange(event.target.value)} />
        </label>

        <SettingsEditor settings={props.settings} market={props.market} onChange={props.onSettingsChange} />
        <NodeEditor
          node={props.selectedNode}
          nodes={props.nodes}
          onPatchNode={props.onPatchNode}
          onRemoveNode={props.onRemoveNode}
        />
        <EdgeEditor
          edge={props.selectedEdge}
          nodes={props.nodes}
          onUpdateBranch={props.onUpdateEdgeBranch}
          onRemove={props.onRemoveEdge}
        />
      </div>
    </aside>
  );
}

function NodeEditor({
  node,
  nodes,
  onPatchNode,
  onRemoveNode
}: {
  node: StrategyNode | null;
  nodes: StrategyNode[];
  onPatchNode: (nodeId: string, patch: Partial<StrategyNodeData>) => void;
  onRemoveNode: (nodeId: string) => void;
}) {
  const indicators = useMemo(() => nodes.filter((item) => item.data.blockType.startsWith("indicator.")), [nodes]);
  const params = node?.data.params ?? {};
  const blockType = node?.data.blockType ?? "";

  if (!node) {
    return (
      <div className="rounded-md border border-slate-800 bg-slate-950 p-3">
        <div className="mb-2 flex items-center gap-2 text-xs font-black uppercase tracking-wide text-slate-300">
          <SlidersHorizontal className="h-4 w-4 text-sky-300" />
          Selected block
        </div>
        <p className="text-xs leading-5 text-slate-400">
          Click any block on the canvas to edit it. Click an SMA block to make it Fast SMA 20 or Slow SMA 100.
        </p>
      </div>
    );
  }

  const patchParams = (nextParams: Record<string, string | number | boolean | null>) => {
    onPatchNode(node.id, { params: nextParams });
  };

  const setQuickSma = (kind: "fast" | "slow") => {
    const window = kind === "fast" ? 20 : 100;
    onPatchNode(node.id, {
      label: `${kind === "fast" ? "Fast" : "Slow"} SMA ${window}`,
      description:
        kind === "fast"
          ? "Average close over 20 bars. It reacts quickly."
          : "Average close over 100 bars. It represents the bigger trend.",
      params: { ...params, window, field: "close" }
    });
  };

  const updateCrossover = (patch: Record<string, string | number | boolean | null>) => {
    const nextParams = { ...params, ...patch };
    onPatchNode(node.id, {
      label: crossoverLabel(nodes, nextParams),
      params: nextParams
    });
  };

  const updateCompare = (patch: Record<string, string | number | boolean | null>) => {
    const nextParams = { ...params, ...patch };
    onPatchNode(node.id, {
      label: compareLabel(nodes, nextParams),
      params: nextParams
    });
  };

  const updatePercentFromAverage = (patch: Record<string, string | number | boolean | null>) => {
    const nextParams = { ...params, ...patch };
    onPatchNode(node.id, {
      label: percentFromAverageLabel(nextParams),
      params: nextParams
    });
  };

  const updatePriceBreakout = (patch: Record<string, string | number | boolean | null>) => {
    const nextParams = { ...params, ...patch };
    const direction = paramString(nextParams.direction, "above");
    const window = paramNumber(nextParams.window, 55);
    onPatchNode(node.id, {
      label: `Close breaks ${direction} ${window}-bar channel`,
      params: nextParams
    });
  };

  const updateVolumeSpike = (patch: Record<string, string | number | boolean | null>) => {
    const nextParams = { ...params, ...patch };
    const multiplier = paramNumber(nextParams.multiplier, 2);
    const window = paramNumber(nextParams.window, 20);
    onPatchNode(node.id, {
      label: `Volume > ${multiplier}x ${window}-bar average`,
      params: nextParams
    });
  };

  const updateDepositDay = (patch: Record<string, string | number | boolean | null>) => {
    const nextParams = { ...params, ...patch };
    const frequency = paramString(nextParams.frequency, "monthly");
    onPatchNode(node.id, {
      label: `${titleCase(frequency)} Deposit Day`,
      params: nextParams
    });
  };

  return (
    <div className="rounded-md border border-slate-800 bg-slate-950 p-3">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wide text-slate-300">
          <SlidersHorizontal className="h-4 w-4 text-sky-300" />
          Selected block
        </div>
        <button className="flex items-center gap-1 text-xs font-bold text-red-300 hover:text-red-200" onClick={() => onRemoveNode(node.id)}>
          <Trash2 className="h-3.5 w-3.5" />
          Remove
        </button>
      </div>

      <div className="space-y-3">
        <div className="rounded bg-slate-900 p-2 text-xs leading-5 text-slate-300">
          <span className="font-bold text-slate-100">{node.data.category}</span>
          <span className="px-2 text-slate-500">/</span>
          <span>{node.data.blockType}</span>
        </div>

        <label className="block">
          <span className="text-[11px] font-bold text-slate-400">Block label</span>
          <input
            className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white"
            value={node.data.label}
            onChange={(event) => onPatchNode(node.id, { label: event.target.value })}
          />
        </label>

        {blockType === "trigger.start" ? (
          <InfoBox>
            This block is always true. For Buy and Hold, connect it straight to Enter Long and leave out the Exit block.
          </InfoBox>
        ) : null}

        {blockType === "trigger.recurring_deposit" ? (
          <div className="space-y-3">
            <InfoBox>
              Deposit Day is true on a schedule. The cash amount comes from Recurring deposit in the right panel. Connect this block to Enter Long to buy at market on those dates.
            </InfoBox>
            <SelectField
              label="DCA frequency"
              value={paramString(params.frequency, "monthly")}
              options={["daily", "weekly", "monthly", "yearly"]}
              onChange={(value) => updateDepositDay({ frequency: value })}
            />
            <label className="flex items-center gap-2 rounded border border-slate-800 bg-slate-900 p-2 text-xs font-semibold text-slate-300">
              <input
                type="checkbox"
                checked={params.include_first !== false}
                onChange={(event) => updateDepositDay({ include_first: event.target.checked })}
              />
              Buy on the first available bar too
            </label>
            <label className="flex items-center gap-2 rounded border border-slate-800 bg-slate-900 p-2 text-xs font-semibold text-slate-300">
              <input
                type="checkbox"
                checked={params.enabled !== false}
                onChange={(event) => updateDepositDay({ enabled: event.target.checked })}
              />
              Enable this DCA trigger
            </label>
          </div>
        ) : null}

        {blockType === "indicator.sma" ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button className="rounded bg-sky-500 px-3 py-2 text-xs font-black text-slate-950 hover:bg-sky-400" onClick={() => setQuickSma("fast")}>
                Make Fast SMA 20
              </button>
              <button className="rounded bg-indigo-300 px-3 py-2 text-xs font-black text-slate-950 hover:bg-indigo-200" onClick={() => setQuickSma("slow")}>
                Make Slow SMA 100
              </button>
            </div>
            <InfoBox>
              Fast and slow are labels for SMA blocks with different windows. Smaller window = faster reaction. Larger window = smoother trend.
            </InfoBox>
            <NumberField label="SMA window" value={paramNumber(params.window, 20)} onChange={(value) => patchParams({ ...params, window: value })} />
            <SelectField
              label="Price field"
              value={paramString(params.field, "close")}
              options={["close", "open", "high", "low"]}
              onChange={(value) => patchParams({ ...params, field: value })}
            />
          </div>
        ) : null}

        {blockType === "indicator.ema" || blockType === "indicator.rsi" || blockType === "indicator.atr" ? (
          <div className="space-y-3">
            <NumberField label="Lookback window" value={paramNumber(params.window, blockType === "indicator.rsi" || blockType === "indicator.atr" ? 14 : 20)} onChange={(value) => patchParams({ ...params, window: value })} />
            {blockType !== "indicator.atr" ? (
              <SelectField
                label="Price field"
                value={paramString(params.field, "close")}
                options={["close", "open", "high", "low"]}
                onChange={(value) => patchParams({ ...params, field: value })}
              />
            ) : (
              <InfoBox>ATR uses high, low, and close together to measure volatility. It does not need a price-field setting.</InfoBox>
            )}
          </div>
        ) : null}

        {blockType === "indicator.price" || blockType === "indicator.volume" ? (
          blockType === "indicator.price" ? (
          <SelectField
            label="Price field"
            value={paramString(params.field, "close")}
            options={["close", "open", "high", "low", "volume"]}
            onChange={(value) => patchParams({ ...params, field: value })}
          />
          ) : (
            <InfoBox>Volume is the number of shares/contracts traded in each bar. Use it with Compare or Volume Spike conditions.</InfoBox>
          )
        ) : null}

        {blockType === "indicator.macd" ? (
          <div className="space-y-3">
            <NumberField label="Fast EMA" value={paramNumber(params.fast, 12)} onChange={(value) => patchParams({ ...params, fast: value })} />
            <NumberField label="Slow EMA" value={paramNumber(params.slow, 26)} onChange={(value) => patchParams({ ...params, slow: value })} />
            <NumberField label="Signal EMA" value={paramNumber(params.signal, 9)} onChange={(value) => patchParams({ ...params, signal: value })} />
            <SelectField
              label="MACD line"
              value={paramString(params.line, "hist")}
              options={["hist", "macd", "signal"]}
              onChange={(value) => patchParams({ ...params, line: value })}
            />
          </div>
        ) : null}

        {blockType === "indicator.donchian" ? (
          <div className="space-y-3">
            <NumberField label="Lookback window" value={paramNumber(params.window, 55)} onChange={(value) => patchParams({ ...params, window: value })} />
            <SelectField
              label="Channel line"
              value={paramString(params.line, "upper")}
              options={["upper", "lower"]}
              onChange={(value) => patchParams({ ...params, line: value })}
            />
          </div>
        ) : null}

        {blockType === "indicator.bollinger" ? (
          <div className="space-y-3">
            <NumberField label="Lookback window" value={paramNumber(params.window, 20)} onChange={(value) => patchParams({ ...params, window: value })} />
            <NumberField label="Std dev multiplier" value={paramNumber(params.num_std, 2)} onChange={(value) => patchParams({ ...params, num_std: value })} />
            <SelectField
              label="Band line"
              value={paramString(params.line, "upper")}
              options={["upper", "mid", "lower"]}
              onChange={(value) => patchParams({ ...params, line: value })}
            />
          </div>
        ) : null}

        {blockType === "condition.crossover" ? (
          <div className="space-y-3">
            <InfoBox>
              Crossover needs two actual indicator blocks. Pick the Fast SMA as the left line and the Slow SMA as the right line.
            </InfoBox>
            <IndicatorSelect
              label="Left line"
              value={paramString(params.left, "")}
              indicators={indicators}
              onChange={(value) => updateCrossover({ left: value })}
            />
            <IndicatorSelect
              label="Right line"
              value={paramString(params.right, "")}
              indicators={indicators}
              onChange={(value) => updateCrossover({ right: value })}
            />
            <SelectField
              label="Direction"
              value={paramString(params.direction, "above")}
              options={["above", "below"]}
              onChange={(value) => updateCrossover({ direction: value })}
            />
            {indicators.length < 2 ? (
              <p className="rounded border border-amber-700 bg-amber-950/40 p-2 text-xs leading-5 text-amber-100">
                Add at least two indicator blocks first, for example Fast SMA and Slow SMA.
              </p>
            ) : null}
          </div>
        ) : null}

        {blockType === "condition.compare" ? (
          <div className="space-y-3">
            <IndicatorSelect
              label="Left value"
              value={paramString(params.left, "")}
              indicators={indicators}
              onChange={(value) => updateCompare({ left: value })}
            />
            <SelectField
              label="Operator"
              value={paramString(params.operator, ">")}
              options={[">", ">=", "<", "<=", "==", "!="]}
              onChange={(value) => updateCompare({ operator: value })}
            />
            <CompareRightEditor value={params.right} indicators={indicators} onChange={(value) => updateCompare({ right: value })} />
          </div>
        ) : null}

        {blockType === "condition.percent_from_average" ? (
          <div className="space-y-3">
            <InfoBox>
              Example: Close is 3% above its 20-day SMA. This is useful for momentum, pullback, and overextension rules.
            </InfoBox>
            <SelectField
              label="Price field"
              value={paramString(params.field, "close")}
              options={["close", "open", "high", "low"]}
              onChange={(value) => updatePercentFromAverage({ field: value })}
            />
            <SelectField
              label="Average type"
              value={paramString(params.average_type, "sma")}
              options={["sma", "ema"]}
              onChange={(value) => updatePercentFromAverage({ average_type: value })}
            />
            <NumberField label="Average window" value={paramNumber(params.window, 20)} onChange={(value) => updatePercentFromAverage({ window: value })} />
            <SelectField
              label="Condition"
              value={paramString(params.direction, "above")}
              options={["above", "below"]}
              onChange={(value) => updatePercentFromAverage({ direction: value })}
            />
            <NumberField label="Percent threshold" value={paramNumber(params.threshold_pct, 3)} onChange={(value) => updatePercentFromAverage({ threshold_pct: value })} />
          </div>
        ) : null}

        {blockType === "condition.price_breakout" ? (
          <div className="space-y-3">
            <InfoBox>
              Breakout checks whether close breaks above the prior high channel or below the prior low channel. The channel is shifted to avoid using today's high/low as future-ish confirmation.
            </InfoBox>
            <NumberField label="Channel lookback" value={paramNumber(params.window, 55)} onChange={(value) => updatePriceBreakout({ window: value })} />
            <SelectField
              label="Break direction"
              value={paramString(params.direction, "above")}
              options={["above", "below"]}
              onChange={(value) => updatePriceBreakout({ direction: value })}
            />
          </div>
        ) : null}

        {blockType === "condition.volume_spike" ? (
          <div className="space-y-3">
            <InfoBox>
              Volume Spike is true when current volume is much larger than its recent average, for example 2x the 20-bar average.
            </InfoBox>
            <NumberField label="Volume average window" value={paramNumber(params.window, 20)} onChange={(value) => updateVolumeSpike({ window: value })} />
            <NumberField label="Spike multiplier" value={paramNumber(params.multiplier, 2)} onChange={(value) => updateVolumeSpike({ multiplier: value })} />
          </div>
        ) : null}

        {blockType === "action.enter_long" ? (
          <div className="space-y-3">
            <InfoBox>
              Position size is a fraction of account equity. 1.0 means 100% of equity, 0.25 means 25%, and values above 1.0 simulate leverage/margin.
            </InfoBox>
            <NumberField label="Position size" value={paramNumber(params.size, 1)} onChange={(value) => patchParams({ ...params, size: value })} />
          </div>
        ) : null}

        {blockType.startsWith("logic.") ? (
          <InfoBox>Logic blocks combine conditions. Connect condition outputs into this block as input arrows, then connect the logic block to an action with a TRUE arrow.</InfoBox>
        ) : null}
      </div>
    </div>
  );
}

function EdgeEditor({
  edge,
  nodes,
  onUpdateBranch,
  onRemove
}: {
  edge: StrategyEdge | null;
  nodes: StrategyNode[];
  onUpdateBranch: (branch: EdgeBranch) => void;
  onRemove: () => void;
}) {
  const source = nodes.find((node) => node.id === edge?.source);
  const target = nodes.find((node) => node.id === edge?.target);
  const branch = edge?.data?.branch ?? "true";

  return (
    <div className="rounded-md border border-slate-800 bg-slate-950 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-xs font-black uppercase tracking-wide text-slate-300">Selected arrow</div>
        {edge ? (
          <button className="text-xs font-bold text-red-300 hover:text-red-200" onClick={onRemove}>
            Remove
          </button>
        ) : null}
      </div>
      {edge ? (
        <div className="space-y-3">
          <div className="rounded bg-slate-900 p-2 text-xs leading-5 text-slate-300">
            <span className="font-bold text-slate-100">{source?.data.label ?? edge.source}</span>
            <span className="px-2 text-slate-500">→</span>
            <span className="font-bold text-slate-100">{target?.data.label ?? edge.target}</span>
          </div>
          <label className="block">
            <span className="text-[11px] font-bold text-slate-400">Arrow type</span>
            <select
              className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white"
              value={branch}
              onChange={(event) => onUpdateBranch(event.target.value as EdgeBranch)}
            >
              <option value="input">input: feeds data into a condition or logic block</option>
              <option value="true">TRUE: run target action when source condition is true</option>
              <option value="false">FALSE: run target action when source condition is false</option>
            </select>
          </label>
          <p className="text-xs leading-5 text-slate-400">
            Tip: indicators into conditions should usually be <strong>input</strong>. Conditions into actions should usually be <strong>TRUE</strong> or <strong>FALSE</strong>.
          </p>
        </div>
      ) : (
        <p className="text-xs leading-5 text-slate-400">
          Click any arrow on the canvas to edit its label/type or remove it.
        </p>
      )}
    </div>
  );
}

function SettingsEditor({
  settings,
  market,
  onChange
}: {
  settings: BacktestSettings;
  market: MarketSettings;
  onChange: (settings: BacktestSettings) => void;
}) {
  const update = (patch: Partial<BacktestSettings>) => onChange({ ...settings, ...patch });
  const isUkRate = settings.cash_interest_mode === "uk_base_rate";
  const ukRateSummary = ukBankRateSummaryForPeriod(market.start, market.end);
  return (
    <div className="rounded-md border border-slate-800 bg-slate-950 p-3">
      <div className="mb-3 text-xs font-black uppercase tracking-wide text-slate-300">Validation settings</div>
      <div className="grid grid-cols-2 gap-2">
        <NumberField label="Train bars" value={settings.train_window} onChange={(value) => update({ train_window: value })} />
        <NumberField label="Step bars" value={settings.train_step} onChange={(value) => update({ train_step: value })} />
        <NumberField label="Permutations" value={settings.n_permutations} onChange={(value) => update({ n_permutations: value })} />
        <NumberField label="Cost bps" value={settings.transaction_cost_bps} onChange={(value) => update({ transaction_cost_bps: value })} />
        <NumberField label="Initial deposit £" value={settings.initial_capital} onChange={(value) => update({ initial_capital: value })} />
        <NumberField label="Recurring deposit £" value={settings.recurring_deposit_amount} onChange={(value) => update({ recurring_deposit_amount: Math.max(0, value) })} />
        <SelectField
          label="Deposit frequency"
          value={settings.recurring_deposit_frequency}
          options={["none", "daily", "weekly", "monthly", "yearly"]}
          onChange={(value) => update({ recurring_deposit_frequency: value as BacktestSettings["recurring_deposit_frequency"] })}
        />
      </div>
      <details className="mt-3 rounded border border-slate-800 bg-slate-900/70 p-2">
        <summary className="cursor-pointer text-xs font-bold text-sky-200">
          Advanced cash settings: historical UK Bank Rate by date
        </summary>
        <div className="mt-3 rounded border border-emerald-900/60 bg-emerald-950/30 p-2">
          <div className="text-[11px] font-black uppercase tracking-wide text-emerald-200">UK Bank Rate used in this backtest</div>
          <div className="mt-1 text-sm font-black text-emerald-100">{ukRateSummary}</div>
          <p className="mt-1 text-[11px] leading-4 text-emerald-100/80">
            The rate changes on its historical effective dates and is forward-filled until the next Bank of England change. Latest rate in the local table: {latestUkBankRate.rate.toFixed(2)}% from {formatDateLabel(latestUkBankRate.date)}.
          </p>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <SelectField
            label="Cash interest source"
            value={settings.cash_interest_mode}
            options={["manual", "uk_base_rate"]}
            optionLabels={{ manual: "Manual rate", uk_base_rate: "UK Bank Rate history" }}
            onChange={(value) => update({ cash_interest_mode: value as BacktestSettings["cash_interest_mode"] })}
          />
          <NumberField
            label="Manual interest %/yr"
            value={settings.cash_interest_annual_pct}
            onChange={(value) => update({ cash_interest_annual_pct: value })}
            disabled={isUkRate}
          />
        </div>
        <p className="mt-2 text-[11px] leading-4 text-slate-400">
          Interest only applies to uninvested cash. Manual mode uses your annual rate; UK base-rate mode applies the Bank of England rate that was in force on each backtest date.
        </p>
      </details>
      <p className="mt-2 text-[11px] leading-4 text-slate-400">
        Recurring deposits enter as cash. They are invested only when a buy/rebalance action fires.
      </p>
      <label className="mt-3 flex items-center gap-2 text-xs font-semibold text-slate-300">
        <input type="checkbox" checked={settings.run_permutation} onChange={(event) => update({ run_permutation: event.target.checked })} />
        Run permutation test after walk-forward
      </label>
    </div>
  );
}

function MarketEditor({ market, onChange }: { market: MarketSettings; onChange: (market: MarketSettings) => void }) {
  const update = (patch: Partial<MarketSettings>) => onChange({ ...market, ...patch });
  return (
    <div className="rounded-md border border-sky-900 bg-sky-950/30 p-3">
      <div className="mb-3 text-xs font-black uppercase tracking-wide text-sky-200">Market / Timeframe</div>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="text-[11px] font-bold text-slate-300">Data source</span>
          <select
            className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white"
            value={market.source}
            onChange={(event) => update({ source: event.target.value as MarketSettings["source"] })}
          >
            <option value="yfinance">Yahoo Finance</option>
            <option value="demo">Demo data</option>
          </select>
        </label>
        <label className="block">
          <span className="text-[11px] font-bold text-slate-300">Symbol</span>
          <input
            className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-2 text-sm font-bold uppercase text-white"
            value={market.symbol}
            disabled={market.source === "demo"}
            placeholder="SPY"
            onChange={(event) => update({ symbol: event.target.value.toUpperCase() })}
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-bold text-slate-300">Start</span>
          <input
            type="date"
            className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white"
            value={market.start}
            disabled={market.source === "demo"}
            onChange={(event) => update({ start: event.target.value })}
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-bold text-slate-300">End</span>
          <input
            type="date"
            className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white"
            value={market.end}
            disabled={market.source === "demo"}
            onChange={(event) => update({ end: event.target.value })}
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-bold text-slate-300">Bar interval</span>
          <select
            className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white"
            value={market.interval}
            disabled={market.source === "demo"}
            onChange={(event) => update({ interval: event.target.value })}
          >
            <option value="1d">Daily</option>
            <option value="1wk">Weekly</option>
            <option value="1mo">Monthly</option>
            <option value="1h">Hourly</option>
          </select>
        </label>
        <div className="rounded border border-slate-800 bg-slate-950 p-2 text-[11px] leading-4 text-slate-300">
          Examples: <span className="font-bold text-slate-100">AAPL</span>, <span className="font-bold text-slate-100">SPY</span>, <span className="font-bold text-slate-100">BTC-USD</span>, <span className="font-bold text-slate-100">ETH-USD</span>.
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-4 text-slate-400">
        The current engine runs one tradable price series at a time. Multi-asset portfolio selection can be added next, but this control now decides what you are actually backtesting.
      </p>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  disabled = false
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-bold text-slate-400">{label}</span>
      <input
        type="number"
        disabled={disabled}
        className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm text-white disabled:cursor-not-allowed disabled:opacity-50"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  options,
  optionLabels,
  onChange
}: {
  label: string;
  value: string;
  options: string[];
  optionLabels?: Record<string, string>;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-bold text-slate-400">{label}</span>
      <select
        className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {optionLabels?.[option] ?? option}
          </option>
        ))}
      </select>
    </label>
  );
}

function IndicatorSelect({
  label,
  value,
  indicators,
  onChange
}: {
  label: string;
  value: string;
  indicators: StrategyNode[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-bold text-slate-400">{label}</span>
      <select
        className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Choose indicator block...</option>
        {indicators.map((indicator) => (
          <option key={indicator.id} value={indicator.id}>
            {indicator.data.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function CompareRightEditor({
  value,
  indicators,
  onChange
}: {
  value: string | number | boolean | null | undefined;
  indicators: StrategyNode[];
  onChange: (value: string | number) => void;
}) {
  const valueText = typeof value === "string" ? value : "";
  const selectedIndicator = indicators.some((indicator) => indicator.id === valueText) ? valueText : "__constant__";
  const constantValue =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))
        ? Number(value)
        : 0;

  return (
    <div className="space-y-2">
      <label className="block">
        <span className="text-[11px] font-bold text-slate-400">Right value</span>
        <select
          className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white"
          value={selectedIndicator}
          onChange={(event) => {
            if (event.target.value === "__constant__") {
              onChange(constantValue);
            } else {
              onChange(event.target.value);
            }
          }}
        >
          <option value="__constant__">Number / threshold</option>
          {indicators.map((indicator) => (
            <option key={indicator.id} value={indicator.id}>
              {indicator.data.label}
            </option>
          ))}
        </select>
      </label>
      {selectedIndicator === "__constant__" ? (
        <NumberField label="Threshold number" value={constantValue} onChange={onChange} />
      ) : null}
    </div>
  );
}

function InfoBox({ children }: { children: ReactNode }) {
  return (
    <div className="rounded border border-sky-900 bg-sky-950/40 p-2 text-xs leading-5 text-sky-100">
      {children}
    </div>
  );
}

function ChartsPanel({
  chart,
  permutationValues,
  permutationRealValue,
  settings,
  metrics,
  isRunning,
  onRun,
  onStop,
  tourStep
}: {
  chart: ChartPayload | null;
  permutationValues: Array<number | null>;
  permutationRealValue: number | null;
  settings: BacktestSettings;
  metrics: Record<string, number | null>;
  isRunning: boolean;
  onRun: () => void;
  onStop: () => void;
  tourStep: number | null;
}) {
  return (
    <section id="tour-run-graphs" className={`rounded-lg border bg-slate-900 p-4 transition ${tourStep === 2 ? "border-red-400 shadow-lg shadow-red-500/20 ring-2 ring-red-500/60" : "border-slate-800"}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold">Live Visualization</h2>
          <p className="text-xs text-slate-300">Price, moving averages, trade markers, equity, drawdown, and permutation distribution update as messages arrive.</p>
        </div>
        <div className="flex gap-2">
          <button
            className="flex items-center justify-center gap-2 rounded-md bg-red-600 px-4 py-3 text-sm font-black text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isRunning}
            onClick={onRun}
          >
            <Play className="h-4 w-4" />
            Run Test
          </button>
          <button
            className="rounded-md border border-slate-700 px-4 py-3 text-sm font-bold text-slate-100 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!isRunning}
            onClick={onStop}
          >
            Stop
          </button>
        </div>
      </div>
      <MoneySummary chart={chart} settings={settings} />
      <div className="grid grid-cols-2 gap-4">
        <PlotPanel title="Price, MA Lines, Trades">
          <PriceChart chart={chart} />
        </PlotPanel>
        <PlotPanel title="Equity and Drawdown">
          <EquityChart chart={chart} />
        </PlotPanel>
      </div>
      <div className="mt-4">
        <PlotPanel
          title={`Permutation Distribution (${metricLabel(settings.objective_metric)})`}
          help={`The x-axis shows ${metricLabel(settings.objective_metric)} values from shuffled/permuted runs, not dates and not p-values. If the red real-strategy line is far to the right, few shuffled versions beat it, which is good evidence. If it is in the middle or left, the edge is weak.`}
        >
          <PermutationChart values={permutationValues} realValue={permutationRealValue} objectiveMetric={settings.objective_metric} />
        </PlotPanel>
      </div>
      <div id="tour-results" className="mt-4 scroll-mt-6">
        <MetricsGrid metrics={metrics} />
      </div>
    </section>
  );
}

function PlotPanel({ title, children, help }: { title: string; children: ReactNode; help?: string }) {
  return (
    <div className="rounded-md border border-slate-800 bg-slate-950 p-3">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-200">
        {title}
        {help ? <HelpTip text={help} /> : null}
      </h3>
      {children}
    </div>
  );
}

function MoneySummary({ chart, settings }: { chart: ChartPayload | null; settings: BacktestSettings }) {
  const [showCashDetails, setShowCashDetails] = useState(false);
  const accountValue = lastNumericPoint(chart?.account_value);
  const contributionValue = lastNumericPoint(chart?.cash_contributions);
  const investedValue = lastNumericPoint(chart?.invested_value);
  const cashValue = lastNumericPoint(chart?.cash_value);
  const cashInterest = lastNumericPoint(chart?.cash_interest_earned);
  const equity = lastNumericPoint(chart?.equity);
  const finalCapital =
    accountValue ?? (equity !== null && Number.isFinite(equity) ? settings.initial_capital * equity : null);
  const totalDeposited = contributionValue ?? settings.initial_capital;
  const pnl = finalCapital === null ? null : finalCapital - totalDeposited;
  const returnPct = pnl === null || totalDeposited <= 0 ? null : pnl / totalDeposited;
  const interestSource =
    settings.cash_interest_mode === "uk_base_rate"
      ? "Historical UK Bank Rate"
      : `${settings.cash_interest_annual_pct.toFixed(2)}% / yr`;
  const recurringText =
    settings.recurring_deposit_amount > 0 && settings.recurring_deposit_frequency !== "none"
      ? `${formatCurrency(settings.recurring_deposit_amount)} ${settings.recurring_deposit_frequency}`
      : "Off";

  return (
    <div className="mb-4 space-y-3">
      <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        <MoneyCard label="Total deposited" value={formatCurrency(totalDeposited)} />
        <MoneyCard label="Total account" value={finalCapital === null ? "--" : formatCurrency(finalCapital)} />
        <MoneyCard label="Invested value" value={investedValue === null ? "--" : formatCurrency(investedValue)} valueClass="text-emerald-300" />
        <MoneyCard
          label="Cash value"
          value={cashValue === null ? "--" : formatCurrency(cashValue)}
          subLabel="Click for cash details"
          valueClass="text-sky-300"
          active={showCashDetails}
          onClick={() => setShowCashDetails((open) => !open)}
        />
        <MoneyCard label="Net profit / loss" value={pnl === null ? "--" : formatCurrency(pnl)} valueClass={pnl !== null && pnl >= 0 ? "text-emerald-300" : "text-red-300"} />
        <MoneyCard label="Money return" value={returnPct === null ? "--" : `${(returnPct * 100).toFixed(2)}%`} subLabel={`DCA: ${recurringText}`} valueClass={returnPct !== null && returnPct >= 0 ? "text-emerald-300" : "text-red-300"} />
      </div>
      {showCashDetails ? (
        <div className="rounded-md border border-sky-900/70 bg-sky-950/30 p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-black uppercase tracking-wide text-sky-200">Cash details</div>
              <p className="mt-1 text-xs leading-5 text-slate-300">
                Cash is money in the account that has not been invested yet. Optional cash interest is added only to that idle cash.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCashDetails(false)}
              className="rounded border border-slate-700 px-2 py-1 text-xs font-bold text-slate-300 hover:border-sky-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <MoneyCard label="Cash value" value={cashValue === null ? "--" : formatCurrency(cashValue)} valueClass="text-sky-300" />
            <MoneyCard label="Cash interest earned" value={cashInterest === null ? "--" : formatCurrency(cashInterest)} valueClass="text-amber-300" />
            <MoneyCard
              label="Interest source"
              value={interestSource}
              subLabel={settings.cash_interest_mode === "uk_base_rate" ? "Rate changes by backtest date" : "Manual annual rate"}
              valueClass="text-amber-300"
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MoneyCard({
  label,
  value,
  subLabel,
  valueClass = "text-white",
  active = false,
  onClick
}: {
  label: string;
  value: string;
  subLabel?: string;
  valueClass?: string;
  active?: boolean;
  onClick?: () => void;
}) {
  const className = `w-full rounded-md border p-3 text-left transition ${active ? "border-sky-400 bg-sky-950/50" : "border-slate-800 bg-slate-950"} ${onClick ? "hover:border-sky-400 hover:bg-slate-900" : ""}`;
  const content = (
    <>
      <div className="text-[11px] font-bold uppercase text-slate-400">{label}</div>
      <div className={`mt-1 text-lg font-black ${valueClass}`}>{value}</div>
      {subLabel ? <div className="mt-1 text-[11px] font-semibold text-slate-500">{subLabel}</div> : null}
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {content}
      </button>
    );
  }
  return (
    <div className={className}>
      {content}
    </div>
  );
}

function lastNumericPoint(points: SeriesPoint[] | undefined): number | null {
  if (!points || points.length === 0) {
    return null;
  }
  const value = points[points.length - 1]?.value;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function PriceChart({ chart }: { chart: ChartPayload | null }) {
  const data = useMemo(() => {
    if (!chart) {
      return [];
    }
    const x = chart.price.map((bar) => bar.time);
    const traces: unknown[] = [
      {
        type: "candlestick",
        name: "Price",
        x,
        open: chart.price.map((bar) => bar.open),
        high: chart.price.map((bar) => bar.high),
        low: chart.price.map((bar) => bar.low),
        close: chart.price.map((bar) => bar.close),
        increasing: { line: { color: "#22c55e" } },
        decreasing: { line: { color: "#ef4444" } }
      }
    ];
    for (const [id, points] of Object.entries(chart.indicators)) {
      traces.push({
        type: "scatter",
        mode: "lines",
        name: points[0]?.label ?? id,
        x: points.map((point) => point.time),
        y: points.map((point) => point.value),
        line: { width: id.includes("fast") ? 2.6 : 2, dash: id.includes("slow") ? "dot" : "solid" }
      });
    }
    const entries = chart.trades.filter((trade) => trade.type !== "exit");
    const exits = chart.trades.filter((trade) => trade.type === "exit");
    traces.push({
      type: "scatter",
      mode: "markers",
      name: "Entries",
      x: entries.map((trade) => trade.time),
      y: entries.map((trade) => trade.price),
      marker: { color: "#22c55e", size: 11, symbol: "triangle-up" }
    });
    traces.push({
      type: "scatter",
      mode: "markers",
      name: "Exits",
      x: exits.map((trade) => trade.time),
      y: exits.map((trade) => trade.price),
      marker: { color: "#ef4444", size: 11, symbol: "triangle-down" }
    });
    return traces;
  }, [chart]);

  return (
    <Plot
      data={data as never[]}
      layout={{
        ...darkLayout(220),
        xaxis: {
          ...darkLayout(220).xaxis,
          title: { text: "Date" }
        },
        yaxis: {
          ...darkLayout(220).yaxis,
          title: { text: "Price" }
        }
      }}
      config={{ displayModeBar: false, responsive: true }}
      className="w-full"
    />
  );
}

function EquityChart({ chart }: { chart: ChartPayload | null }) {
  const minDrawdown = useMemo(() => {
    if (!chart) {
      return -0.05;
    }
    const values = chart.drawdown
      .map((point) => point.value)
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
    return Math.min(-0.01, ...values);
  }, [chart]);
  const data = useMemo(() => {
    if (!chart) {
      return [];
    }
    const accountSeries = chart.account_value && chart.account_value.length > 0 ? chart.account_value : null;
    const contributionSeries = chart.cash_contributions && chart.cash_contributions.length > 0 ? chart.cash_contributions : null;
    const investedSeries = chart.invested_value && chart.invested_value.length > 0 ? chart.invested_value : null;
    const cashSeries = chart.cash_value && chart.cash_value.length > 0 ? chart.cash_value : null;
    const valueTrace = accountSeries
      ? {
        type: "scatter",
        mode: "lines",
        name: "Account value",
        x: accountSeries.map((point) => point.time),
        y: accountSeries.map((point) => point.value),
        line: { color: "#38bdf8", width: 3 }
      }
      : {
        type: "scatter",
        mode: "lines",
        name: "Equity",
        x: chart.equity.map((point) => point.time),
        y: chart.equity.map((point) => point.value),
        line: { color: "#38bdf8", width: 3 }
      };
    const contributionTrace = contributionSeries
      ? [
        {
          type: "scatter",
          mode: "lines",
          name: "Total deposited",
          x: contributionSeries.map((point) => point.time),
          y: contributionSeries.map((point) => point.value),
          line: { color: "#94a3b8", width: 2, dash: "dot" }
        }
      ]
      : [];
    const allocationTraces = [
      ...(investedSeries
        ? [
          {
            type: "scatter",
            mode: "lines",
            name: "Invested value",
            x: investedSeries.map((point) => point.time),
            y: investedSeries.map((point) => point.value),
            line: { color: "#22c55e", width: 2 }
          }
        ]
        : []),
      ...(cashSeries
        ? [
          {
            type: "scatter",
            mode: "lines",
            name: "Cash value",
            x: cashSeries.map((point) => point.time),
            y: cashSeries.map((point) => point.value),
            line: { color: "#f59e0b", width: 2, dash: "dash" }
          }
        ]
        : [])
    ];
    return [
      valueTrace,
      ...contributionTrace,
      ...allocationTraces,
      {
        type: "scatter",
        mode: "lines",
        name: "Drawdown",
        x: chart.drawdown.map((point) => point.time),
        y: chart.drawdown.map((point) => point.value),
        yaxis: "y2",
        fill: "tozeroy",
        fillcolor: "rgba(251,113,133,0.20)",
        line: { color: "#fb7185", width: 2 }
      }
    ];
  }, [chart]);

  return (
    <Plot
      data={data as never[]}
      layout={{
        ...darkLayout(220),
        xaxis: {
          ...darkLayout(220).xaxis,
          title: { text: "Date" }
        },
        yaxis: {
          ...darkLayout(220).yaxis,
          title: { text: chart?.account_value?.length ? "Account £" : "Equity" }
        },
        yaxis2: {
          overlaying: "y",
          side: "right",
          title: { text: "Drawdown" },
          range: [minDrawdown * 1.15, 0],
          tickformat: ".0%",
          zeroline: true,
          zerolinecolor: "rgba(251,113,133,0.55)",
          gridcolor: "rgba(255,255,255,0.05)"
        }
      }}
      config={{ displayModeBar: false, responsive: true }}
      className="w-full"
    />
  );
}

function PermutationChart({
  values,
  realValue,
  objectiveMetric
}: {
  values: Array<number | null>;
  realValue: number | null;
  objectiveMetric: string;
}) {
  const cleanValues = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const meanValue = cleanValues.length > 0 ? cleanValues.reduce((total, value) => total + value, 0) / cleanValues.length : null;
  const objectiveLabel = metricLabel(objectiveMetric);
  const shapes = [
    ...(typeof meanValue === "number"
      ? [
        {
          type: "line" as const,
          x0: meanValue,
          x1: meanValue,
          y0: 0,
          y1: 1,
          yref: "paper" as const,
          line: { color: "#38bdf8", width: 4, dash: "dot" as const }
        }
      ]
      : []),
    ...(typeof realValue === "number"
      ? [
        {
          type: "line" as const,
          x0: realValue,
          x1: realValue,
          y0: 0,
          y1: 1,
          yref: "paper" as const,
          line: { color: "#ef4444", width: 4, dash: "dash" as const }
        }
      ]
      : [])
  ];
  const annotations = [
    ...(typeof meanValue === "number"
      ? [
        {
          x: meanValue,
          y: 0.86,
          yref: "paper" as const,
          text: "Permutation average",
          showarrow: true,
          arrowcolor: "#38bdf8",
          font: { color: "#dbeafe", size: 12 },
          bgcolor: "#0c4a6e"
        }
      ]
      : []),
    ...(typeof realValue === "number"
      ? [
        {
          x: realValue,
          y: 1,
          yref: "paper" as const,
          text: "Real strategy",
          showarrow: true,
          arrowcolor: "#ef4444",
          font: { color: "#fecaca", size: 12 },
          bgcolor: "#7f1d1d"
        }
      ]
      : [])
  ];

  return (
    <Plot
      data={[
        {
          type: "histogram",
          name: `Permutation ${objectiveLabel}`,
          x: cleanValues,
          marker: { color: "#a78bfa" }
        }
      ] as never[]}
      layout={{
        ...darkLayout(220),
        xaxis: {
          ...darkLayout(220).xaxis,
          title: { text: `${objectiveLabel} value from each permutation` }
        },
        yaxis: {
          ...darkLayout(220).yaxis,
          title: { text: "Number of permutations" }
        },
        shapes,
        annotations
      }}
      config={{ displayModeBar: false, responsive: true }}
      className="w-full"
    />
  );
}

function MetricsGrid({ metrics }: { metrics: Record<string, number | null> }) {
  const keys = ["sharpe", "sortino", "max_drawdown", "calmar", "total_return", "win_rate"];
  return (
    <div className="grid grid-cols-2 gap-2">
      {keys.map((key) => (
        <div key={key} className="rounded-md border border-slate-800 bg-slate-950 p-2">
          <div className="flex items-center gap-1 text-[11px] font-bold uppercase text-slate-400">
            {key.replace(/_/g, " ")}
            <HelpTip text={metricHelp[key]} />
          </div>
          <div className="mt-1 text-lg font-black text-white">{formatMetric(metrics[key])}</div>
        </div>
      ))}
    </div>
  );
}

function OverfittingGauge({
  pValue,
  metrics,
  permutationCount,
  tradeCount
}: {
  pValue: number | null;
  metrics: Record<string, number | null>;
  permutationCount: number;
  tradeCount: number;
}) {
  const rating = strategyRating(pValue, tradeCount, metrics);
  const score = rating.edgeScore;
  const performance = performanceRating(metrics, tradeCount);
  const risk = riskRating(metrics, tradeCount);
  const [expanded, setExpanded] = useState<"evidence" | "trading" | "risk" | null>(null);
  const cards = [
    {
      id: "evidence" as const,
      label: "Overfitting / Edge",
      score,
      colorClass: rating.scoreClass,
      text: rating.explanation,
      help: "Overfitting means the strategy may be too fitted to past data. Edge means the real strategy beat most shuffled/random versions. You generally want p < 0.05."
    },
    {
      id: "trading" as const,
      label: "Trading Score",
      score: performance.score,
      colorClass: performance.colorClass,
      text: performance.text,
      help: "Project heuristic based on profit and Sharpe. It is not an industry-standard score."
    },
    {
      id: "risk" as const,
      label: "Risk Score",
      score: risk.score,
      colorClass: risk.colorClass,
      text: risk.text,
      help: "Project heuristic based on drawdown and downside-adjusted return. It is not an industry-standard score."
    }
  ];
  const active = cards.find((card) => card.id === expanded);
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="font-bold">Scores</h3>
        <HelpTip text="Click a score to expand its gauge. These are project heuristics for guidance, not guarantees of future performance." />
      </div>
      <div className="grid gap-2">
        {cards.map((card) => (
          <button
            key={card.id}
            className="rounded-md border border-slate-800 bg-slate-900 p-3 text-left hover:border-slate-600"
            onClick={() => setExpanded(expanded === card.id ? null : card.id)}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-xs font-black uppercase text-slate-300">
                {card.label}
                <HelpTip text={card.help} />
              </span>
              <span className={`rounded px-2 py-1 text-xs font-black ${card.colorClass}`}>{card.score}/100</span>
            </div>
          </button>
        ))}
      </div>

      {active ? (
        <div className="mt-3 rounded-md border border-slate-800 bg-slate-900 p-3">
          <Plot
            data={[
              {
                type: "indicator",
                mode: "gauge+number",
                value: active.score,
                number: { suffix: "/100", font: { color: "#e2e8f0", size: 20 } },
                title: { text: active.label, font: { color: "#cbd5e1", size: 12 } },
                gauge: {
                  axis: {
                    range: [0, 100],
                    tickmode: "array",
                    tickvals: [0, 75, 90, 95, 100],
                    ticktext: ["bad", "weak", "ok", "good", "best"],
                    tickcolor: "#94a3b8",
                    tickfont: { color: "#cbd5e1", size: 9 }
                  },
                  bar: { color: gaugeColorForScore(active.score), thickness: 0.28 },
                  bgcolor: "#020617",
                  bordercolor: "#334155",
                  steps: [
                    { range: [0, 75], color: "#7f1d1d" },
                    { range: [75, 90], color: "#c2410c" },
                    { range: [90, 95], color: "#d97706" },
                    { range: [95, 99], color: "#84cc16" },
                    { range: [99, 100], color: "#059669" }
                  ],
                  threshold: {
                    line: { color: "#f8fafc", width: 3 },
                    thickness: 0.7,
                    value: active.score
                  }
                }
              }
            ] as never[]}
            layout={{
              ...darkLayout(165),
              margin: { l: 14, r: 14, t: 26, b: 8 }
            }}
            config={{ displayModeBar: false, responsive: true }}
            className="w-full"
          />
          <p className="mt-2 text-xs leading-5 text-slate-300">{active.text}</p>
          <div className="mt-3 grid gap-2 text-xs text-slate-300 md:grid-cols-2">
            <div>
              <span className="font-bold text-slate-100">p-value:</span> {formatMetric(pValue)}
            </div>
            <div>
              <span className="font-bold text-slate-100">trades:</span> {tradeCount || "--"}
            </div>
            <div>
              <span className="font-bold text-slate-100">perms:</span> {permutationCount || "--"}
            </div>
            <div>
              <span className="font-bold text-slate-100">max DD:</span> {formatMetric(metrics.max_drawdown)}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function strategyRating(pValue: number | null, tradeCount: number, metrics: Record<string, number | null>): {
  label: string;
  explanation: string;
  badgeClass: string;
  barClass: string;
  gaugeColor: string;
  scoreClass: string;
  edgeScore: number;
} {
  const totalReturn = metricNumber(metrics.total_return);
  const sharpe = metricNumber(metrics.sharpe);
  if (noCapitalDeployed(metrics)) {
    return {
      label: "No capital deployed",
      explanation: "The strategy did not invest any fake money. Deposits may have stayed in cash, so it should not receive a good edge score even if the position logic looked active.",
      badgeClass: "bg-slate-700 text-slate-100",
      barClass: "bg-slate-600",
      gaugeColor: "#64748b",
      scoreClass: "bg-slate-700 text-slate-100",
      edgeScore: 0
    };
  }
  if (tradeCount <= 0 || (Math.abs(totalReturn) < 1e-12 && Math.abs(sharpe) < 1e-12)) {
    return {
      label: "No tradable edge",
      explanation: "This strategy made no meaningful trades or produced flat returns. A flat strategy cannot have an excellent edge, even if a permutation p-value looks small by accident.",
      badgeClass: "bg-slate-700 text-slate-100",
      barClass: "bg-slate-600",
      gaugeColor: "#64748b",
      scoreClass: "bg-slate-700 text-slate-100",
      edgeScore: 0
    };
  }
  if (typeof pValue !== "number" || !Number.isFinite(pValue)) {
    return {
      label: "Not enough evidence yet",
      explanation: "Run the permutation test to compare the real strategy against shuffled/random versions.",
      badgeClass: "bg-slate-800 text-slate-200",
      barClass: "bg-slate-600",
      gaugeColor: "#64748b",
      scoreClass: "bg-slate-700 text-slate-100",
      edgeScore: 0
    };
  }
  const edgeScore = Math.max(0, Math.min(100, Math.round((1 - pValue) * 100)));
  if (pValue <= 0.01) {
    return {
      label: "Excellent evidence",
      explanation: "Excellent evidence: the real strategy is far to the right of most shuffled runs. Very few random permutations matched or beat it.",
      badgeClass: "bg-emerald-500 text-slate-950",
      barClass: "bg-emerald-400",
      gaugeColor: "#059669",
      scoreClass: "bg-emerald-500 text-slate-950",
      edgeScore
    };
  }
  if (pValue <= 0.05) {
    return {
      label: "Strong evidence",
      explanation: "Strong evidence: the strategy is likely to have a real edge, but still check costs, drawdowns, and walk-forward stability.",
      badgeClass: "bg-lime-400 text-slate-950",
      barClass: "bg-lime-400",
      gaugeColor: "#84cc16",
      scoreClass: "bg-lime-400 text-slate-950",
      edgeScore
    };
  }
  if (pValue <= 0.1) {
    return {
      label: "Promising, needs caution",
      explanation: "Promising: the real strategy is better than most permutations, but you should be cautious and look for robustness across assets and periods.",
      badgeClass: "bg-amber-300 text-slate-950",
      barClass: "bg-amber-300",
      gaugeColor: "#d97706",
      scoreClass: "bg-amber-300 text-slate-950",
      edgeScore
    };
  }
  if (pValue <= 0.25) {
    return {
      label: "Weak edge",
      explanation: "Weak edge: a lot of permutations match or beat it. The result could be noise, instability, or mild overfitting.",
      badgeClass: "bg-orange-400 text-slate-950",
      barClass: "bg-orange-400",
      gaugeColor: "#c2410c",
      scoreClass: "bg-orange-400 text-slate-950",
      edgeScore
    };
  }
  return {
    label: "High overfitting risk",
    explanation: "High overfitting risk: shuffled versions often match or beat the real strategy. Treat the result as indistinguishable from noise until proven otherwise.",
    badgeClass: "bg-red-600 text-white",
    barClass: "bg-red-500",
    gaugeColor: "#dc2626",
    scoreClass: "bg-red-600 text-white",
    edgeScore
  };
}

function performanceRating(metrics: Record<string, number | null>, tradeCount: number): {
  score: number;
  colorClass: string;
  text: string;
} {
  if (noCapitalDeployed(metrics)) {
    return { score: 0, colorClass: "bg-slate-700 text-slate-100", text: "No fake money was actually invested, so this cannot be rewarded as trading performance." };
  }
  if (tradeCount <= 0) {
    return { score: 0, colorClass: "bg-slate-700 text-slate-100", text: "No trades were made, so there is no trading performance to reward." };
  }
  const totalReturn = metricNumber(metrics.money_return) || metricNumber(metrics.total_return);
  const sharpe = metricNumber(metrics.sharpe);
  const score = clampScore(50 + totalReturn * 120 + sharpe * 12);
  const text =
    totalReturn > 0
      ? "Measures whether the strategy actually made money, adjusted a little by Sharpe."
      : "Returns are flat or negative. Evidence alone is not enough if the strategy does not make money.";
  return { score, colorClass: scoreColor(score), text };
}

function riskRating(metrics: Record<string, number | null>, tradeCount: number): {
  score: number;
  colorClass: string;
  text: string;
} {
  if (noCapitalDeployed(metrics)) {
    return { score: 0, colorClass: "bg-slate-700 text-slate-100", text: "No capital was exposed to the market, so the risk test is not meaningful yet." };
  }
  if (tradeCount <= 0) {
    return { score: 0, colorClass: "bg-slate-700 text-slate-100", text: "No trades were made, so risk is not meaningfully tested yet." };
  }
  const maxDrawdown = Math.abs(metricNumber(metrics.max_drawdown));
  const sortino = metricNumber(metrics.sortino);
  const score = clampScore(100 - maxDrawdown * 260 + Math.max(-20, Math.min(20, sortino * 4)));
  return {
    score,
    colorClass: scoreColor(score),
    text: "Rewards smaller drawdowns and better downside-adjusted returns. High profit with brutal drawdown should still be treated carefully."
  };
}

function metricNumber(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function noCapitalDeployed(metrics: Record<string, number | null>): boolean {
  const maxInvested = metricNumber(metrics.max_invested_value);
  const finalInvested = metricNumber(metrics.final_invested_value);
  return maxInvested <= 1e-9 && finalInvested <= 1e-9;
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function scoreColor(score: number): string {
  if (score >= 80) {
    return "bg-emerald-500 text-slate-950";
  }
  if (score >= 65) {
    return "bg-lime-400 text-slate-950";
  }
  if (score >= 45) {
    return "bg-amber-300 text-slate-950";
  }
  if (score >= 25) {
    return "bg-orange-400 text-slate-950";
  }
  return "bg-red-600 text-white";
}

function gaugeColorForScore(score: number): string {
  if (score >= 95) {
    return "#059669";
  }
  if (score >= 80) {
    return "#84cc16";
  }
  if (score >= 60) {
    return "#d97706";
  }
  if (score >= 35) {
    return "#c2410c";
  }
  return "#dc2626";
}

function HelpTip({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex">
      <HelpCircle className="h-3.5 w-3.5 cursor-help text-slate-500" />
      <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden w-56 -translate-x-1/2 rounded-md border border-slate-700 bg-slate-950 p-2 text-[11px] normal-case leading-4 text-slate-100 shadow-xl group-hover:block">
        {text}
      </span>
    </span>
  );
}

function LiveConsole({ logs }: { logs: string[] }) {
  return (
    <aside className="flex h-[230px] flex-col rounded-lg border border-slate-800 bg-slate-900 p-4">
      <h2 className="mb-3 shrink-0 font-bold">Live Console</h2>
      <div className="min-h-0 flex-1 overflow-auto rounded-md bg-black/70 p-3 font-mono text-xs leading-5 text-emerald-100">
        {logs.length === 0 ? <div className="text-slate-500">No messages yet.</div> : logs.map((line, index) => <div key={`${line}-${index}`}>{line}</div>)}
      </div>
    </aside>
  );
}

function ConsoleModal({ logs, onClose }: { logs: string[]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-6 backdrop-blur">
      <div className="flex h-[70vh] w-full max-w-5xl flex-col rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black">Live Console</h2>
            <p className="text-xs text-slate-300">Detailed backend messages, fold progress, and permutation updates.</p>
          </div>
          <button className="rounded-md border border-slate-700 p-2 hover:bg-slate-800" onClick={onClose}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto rounded-md bg-black/70 p-3 font-mono text-xs leading-5 text-emerald-100">
          {logs.length === 0 ? <div className="text-slate-500">No messages yet.</div> : logs.map((line, index) => <div key={`${line}-${index}`}>{line}</div>)}
        </div>
      </div>
    </div>
  );
}

function CodePreviewModal({
  code,
  onGenerate,
  onClose
}: {
  code: string;
  onGenerate: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-6 backdrop-blur">
      <div className="flex h-[78vh] w-full max-w-5xl flex-col rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black">Compiled Python Code</h2>
            <p className="text-xs text-slate-300">This is the Strategy Lab class produced from your visual blocks.</p>
          </div>
          <div className="flex gap-2">
            <button className="rounded-md border border-sky-700 px-3 py-2 text-xs font-bold text-sky-100 hover:bg-sky-950" onClick={onGenerate}>
              Refresh Code
            </button>
            <button className="rounded-md border border-slate-700 p-2 hover:bg-slate-800" onClick={onClose}>
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        {code ? (
          <pre className="min-h-0 flex-1 overflow-auto rounded bg-black/70 p-4 text-xs leading-5 text-emerald-100">{code}</pre>
        ) : (
          <div className="rounded bg-slate-950 p-4 text-sm text-slate-300">
            No compiled Python code is ready yet. Click Refresh Code to compile the current blocks.
          </div>
        )}
      </div>
    </div>
  );
}

function GuidedTutorial({
  step,
  onStepChange,
  onClose,
  onLoadTemplate,
  onRun
}: {
  step: number;
  onStepChange: (step: number) => void;
  onClose: () => void;
  onLoadTemplate: () => void;
  onRun: () => void;
}) {
  const steps = [
    {
      eyebrow: "Welcome to Strategy Lab! 👋",
      title: "Build Your First Strategy in 60 Seconds",
      body: "This quick guide shows the exact buttons to press: load an example, run the test, then read the results.",
      help: "Use the X to close the tutorial at any time.",
      primary: "Start Guided Tutorial",
      onPrimary: () => onStepChange(1)
    },
    {
      eyebrow: "Step 1 of 3",
      title: "Load an Example",
      body: "Choose an example from the highlighted strategy list. Start with Simple MA Crossover so the canvas is already connected.",
      help: "Examples are editable. Loading one just fills the canvas with blocks so you can see a working setup.",
      primary: "Load Simple MA Crossover Example",
      onPrimary: onLoadTemplate
    },
    {
      eyebrow: "Step 2 of 3",
      title: "Run the Test",
      body: "Press the highlighted Run Test button beside the graphs. The page will scroll here automatically when testing starts.",
      help: "The backend compiles the blocks, runs the backtest, updates charts live, and then runs permutations if enabled.",
      primary: "Run Test",
      onPrimary: () => {
        onRun();
        onStepChange(3);
      }
    },
    {
      eyebrow: "Step 3 of 3",
      title: "Read the Results",
      body: "Metrics now live under the charts. Hover the question marks for plain-English definitions, especially on the permutation chart and scores.",
      help: "If the real strategy line is far to the right of the permutation histogram, that is generally better evidence than being in the middle or left.",
      primary: "Finish",
      onPrimary: onClose
    }
  ];
  const active = steps[Math.max(0, Math.min(step, steps.length - 1))];
  const positionClass = tourPositionClass(step);

  return (
    <div className={`fixed z-50 max-h-[calc(100vh-32px)] w-[min(380px,calc(100vw-32px))] overflow-auto rounded-2xl border border-slate-600 bg-slate-950/98 p-4 shadow-2xl shadow-black/60 backdrop-blur ${positionClass}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wide text-emerald-300">
            <BookOpen className="h-4 w-4" />
            {active.eyebrow}
            <HelpTip text={active.help} />
          </div>
          <h2 className="mt-1 text-lg font-black text-white">{active.title}</h2>
          <p className="mt-1 text-sm leading-6 text-slate-200">{active.body}</p>
        </div>
        <button className="rounded-md border border-slate-700 p-2 text-slate-200 hover:bg-slate-800" onClick={onClose} title="Close tutorial">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {step > 0 ? (
          <button className="rounded-md border border-slate-700 px-4 py-2 text-sm font-bold text-slate-100 hover:bg-slate-800" onClick={() => onStepChange(step - 1)}>
            Back
          </button>
        ) : null}
        <button className="rounded-md bg-red-600 px-5 py-2 text-sm font-black text-white hover:bg-red-500" onClick={active.onPrimary}>
          {active.primary}
        </button>
      </div>

      <div className="mt-4 flex gap-2">
        {steps.map((item, index) => (
          <button
            key={item.title}
            className={`h-1.5 flex-1 rounded-full ${index <= step ? "bg-red-500" : "bg-slate-700"}`}
            onClick={() => onStepChange(index)}
            title={`Go to ${item.title}`}
          />
        ))}
      </div>
    </div>
  );
}

function tourPositionClass(step: number): string {
  if (step === 1) {
    return "left-[320px] top-[180px]";
  }
  if (step === 2) {
    return "right-[430px] top-[220px]";
  }
  if (step >= 3) {
    return "right-[430px] bottom-10";
  }
  return "right-[430px] top-[150px]";
}

function FlowLegend() {
  return (
    <div className="flex flex-wrap gap-2 text-xs font-bold">
      <span className="rounded bg-blue-100 px-2 py-1 text-blue-900">Indicators</span>
      <span className="rounded bg-orange-100 px-2 py-1 text-orange-900">Conditions</span>
      <span className="rounded bg-green-100 px-2 py-1 text-green-900">Actions</span>
      <span className="rounded bg-amber-100 px-2 py-1 text-amber-900">Logic</span>
    </div>
  );
}

function makeCanvasNode(blockType: BlockType, position: { x: number; y: number }, existingNodes: StrategyNode[]): StrategyNode {
  const node = makeStrategyNode(`${safeBlockId(blockType)}-${Date.now()}`, blockType, position);
  const indicators = existingNodes.filter((item) => item.data.blockType.startsWith("indicator."));

  if (blockType === "condition.crossover" && indicators.length >= 2) {
    const left = indicators[0];
    const right = indicators[1];
    node.data.params = { ...node.data.params, left: left.id, right: right.id, direction: "above" };
    node.data.label = `${left.data.label} crosses above ${right.data.label}`;
    node.data.description = "Crossover condition using the indicator blocks you already placed.";
  }

  if (blockType === "condition.compare" && indicators.length >= 1) {
    const left = indicators[0];
    const right = indicators[1];
    node.data.params = { ...node.data.params, left: left.id, operator: ">", right: right?.id ?? 0 };
    node.data.label = right ? `${left.data.label} > ${right.data.label}` : `${left.data.label} > 0`;
  }

  return node;
}

function safeBlockId(blockType: string): string {
  return blockType.replace(/[^a-zA-Z0-9]+/g, "-");
}

function inferEdgeBranch(target: StrategyNode | undefined): EdgeBranch {
  const targetBlockType = target?.data.blockType ?? "";
  if (targetBlockType.startsWith("action.")) {
    return "true";
  }
  return "input";
}

function labelForBranch(branch: EdgeBranch): EdgeLabel {
  if (branch === "input") {
    return "input";
  }
  if (branch === "false") {
    return "FALSE";
  }
  if (branch === "always") {
    return "always";
  }
  return "TRUE";
}

function restyleEdge(edge: StrategyEdge, branch: EdgeBranch): StrategyEdge {
  const styled = strategyEdge(edge.id, edge.source, edge.target, labelForBranch(branch), branch);
  return {
    ...edge,
    animated: styled.animated,
    label: styled.label,
    data: styled.data,
    style: styled.style,
    labelStyle: styled.labelStyle,
    markerEnd: styled.markerEnd
  };
}

function handleBacktestUpdate(
  update: BacktestUpdate,
  setStatus: (value: string) => void,
  setLogs: Dispatch<SetStateAction<string[]>>,
  setCompiledPythonCode: (value: string) => void,
  setChart: (value: ChartPayload | null) => void,
  setMetrics: (value: Record<string, number | null>) => void,
  setPermutationValues: (value: Array<number | null>) => void,
  setPermutationRealValue: (value: number | null) => void,
  setPermutationPValue: (value: number | null) => void
) {
  if (update.python_code) {
    setCompiledPythonCode(update.python_code);
  }
  if (update.chart) {
    setChart(update.chart);
  }
  if (update.metrics) {
    setMetrics(update.metrics);
  }
  if (update.distribution) {
    setPermutationValues(update.distribution);
  }
  if (typeof update.real_value === "number") {
    setPermutationRealValue(update.real_value);
  } else if (typeof update.objective_value === "number") {
    setPermutationRealValue(update.objective_value);
  }
  if (typeof update.p_value === "number") {
    setPermutationPValue(update.p_value);
  } else if (typeof update.p_value_so_far === "number") {
    setPermutationPValue(update.p_value_so_far);
  }

  if (update.type === "walk_forward_fold") {
    const message = `Fold ${update.fold}/${update.total_folds} complete.`;
    setStatus(message);
    appendLog(setLogs, message);
  } else if (update.type === "permutation_update") {
    const message = `Permutation ${update.permutation}/${update.total_permutations}: p=${formatMetric(update.p_value_so_far)}`;
    setStatus(message);
    appendLog(setLogs, message);
  } else {
    const message = update.message ?? update.type;
    setStatus(message);
    appendLog(setLogs, message);
  }
}

function appendLog(setLogs: Dispatch<SetStateAction<string[]>>, message: string) {
  const timestamp = new Date().toLocaleTimeString();
  setLogs((existing) => [`[${timestamp}] ${message}`, ...existing].slice(0, 200));
}

function formatParams(params: Record<string, string | number | boolean | null>) {
  const text = Object.entries(params)
    .slice(0, 3)
    .map(([key, value]) => `${key}: ${value ?? "none"}`)
    .join(" | ");
  return text || "No settings";
}

function paramString(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function paramNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function labelForValue(nodes: StrategyNode[], value: unknown): string {
  if (typeof value === "string") {
    return nodes.find((node) => node.id === value)?.data.label ?? value;
  }
  return String(value ?? "");
}

function crossoverLabel(nodes: StrategyNode[], params: Record<string, string | number | boolean | null>): string {
  const left = labelForValue(nodes, params.left) || "Left line";
  const right = labelForValue(nodes, params.right) || "Right line";
  const direction = params.direction === "below" ? "below" : "above";
  return `${left} crosses ${direction} ${right}`;
}

function compareLabel(nodes: StrategyNode[], params: Record<string, string | number | boolean | null>): string {
  const left = labelForValue(nodes, params.left) || "Left value";
  const operator = typeof params.operator === "string" ? params.operator : ">";
  const right = labelForValue(nodes, params.right) || "0";
  return `${left} ${operator} ${right}`;
}

function percentFromAverageLabel(params: Record<string, string | number | boolean | null>): string {
  const field = paramString(params.field, "close").toUpperCase();
  const threshold = paramNumber(params.threshold_pct, 3);
  const direction = paramString(params.direction, "above");
  const averageType = paramString(params.average_type, "sma").toUpperCase();
  const window = paramNumber(params.window, 20);
  return `${field} ${threshold}% ${direction} ${averageType} ${window}`;
}

function titleCase(value: string): string {
  return value.length === 0 ? value : `${value[0].toUpperCase()}${value.slice(1)}`;
}

function validateFlowReferences(strategy: StrategyFlowSpec): string | null {
  if (strategy.nodes.length === 0) {
    return "Blank strategy: drag at least one trigger or condition and an Enter Long action onto the canvas before testing.";
  }
  const hasCondition = strategy.nodes.some(
    (node) =>
      node.data.blockType === "trigger.start" ||
      node.data.blockType.startsWith("trigger.") ||
      node.data.blockType.startsWith("condition.") ||
      node.data.blockType.startsWith("logic.")
  );
  const hasEnterAction = strategy.nodes.some((node) => node.data.blockType === "action.enter_long");
  if (!hasCondition) {
    return "This strategy has no trade trigger yet. Add a condition block, such as Crossover or Compare, or use Always / Start for Buy and Hold.";
  }
  if (!hasEnterAction) {
    return "This strategy cannot trade yet. Add an Enter Long action and connect a condition to it with a TRUE arrow.";
  }

  const indicatorIds = new Set(
    strategy.nodes
      .filter((node) => node.data.blockType.startsWith("indicator."))
      .map((node) => node.id)
  );
  const actionIds = new Set(
    strategy.nodes
      .filter((node) => node.data.blockType.startsWith("action."))
      .map((node) => node.id)
  );
  const hasActionRule = strategy.edges.some((edge) => {
    const branch = edge.data?.branch ?? "true";
    return actionIds.has(edge.target) && (branch === "true" || branch === "always");
  });
  if (!hasActionRule) {
    return "Your action block is not connected to a rule. Connect a condition to Enter Long with a TRUE arrow before testing.";
  }

  for (const node of strategy.nodes) {
    const params = node.data.params;
    if (node.data.blockType === "condition.crossover") {
      const left = typeof params.left === "string" ? params.left : "";
      const right = typeof params.right === "string" ? params.right : "";
      if (!indicatorIds.has(left) || !indicatorIds.has(right)) {
        return `Crossover "${node.data.label}" needs real indicator blocks. Click the Crossover block, then choose Left line and Right line in Selected block.`;
      }
    }

    if (node.data.blockType === "condition.compare") {
      const left = typeof params.left === "string" ? params.left : "";
      const right = params.right;
      const rightIsNumber = typeof right === "number" || (typeof right === "string" && right.trim() !== "" && Number.isFinite(Number(right)));
      const rightIsIndicator = typeof right === "string" && indicatorIds.has(right);
      if (!indicatorIds.has(left) || (!rightIsIndicator && !rightIsNumber)) {
        return `Compare "${node.data.label}" has an invalid value. Click the block and pick indicator blocks or a numeric threshold.`;
      }
    }
  }

  return null;
}

function formatMetric(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "--";
  }
  return Math.abs(value) < 1 ? value.toFixed(3) : value.toFixed(2);
}

function metricLabel(metric: string | null | undefined): string {
  const labels: Record<string, string> = {
    sharpe: "Sharpe ratio",
    sortino: "Sortino ratio",
    max_drawdown: "Max drawdown",
    calmar: "Calmar ratio",
    total_return: "Total return",
    win_rate: "Win rate",
    profit_factor: "Profit factor",
    money_return: "Money return"
  };
  return labels[metric ?? ""] ?? titleCase(String(metric ?? "metric").replace(/_/g, " "));
}

function ukBankRateSummaryForPeriod(startText: string, endText: string): string {
  const startDate = parseDateOrFallback(startText, new Date(defaultMarket.start));
  const endDate = parseDateOrFallback(endText, new Date());
  const start = startDate <= endDate ? startDate : endDate;
  const end = endDate >= startDate ? endDate : startDate;
  const startRate = ukBankRateForDate(start);
  const endRate = ukBankRateForDate(end);
  const changes = ukBankRateHistory.filter((item) => {
    const date = new Date(`${item.date}T00:00:00`);
    return date > start && date <= end;
  });
  const changedText = changes.length === 0 ? "no rate changes inside the selected range" : `${changes.length} rate change${changes.length === 1 ? "" : "s"} inside the selected range`;
  return `${startRate.toFixed(2)}% on ${formatDateLabel(start)} → ${endRate.toFixed(2)}% on ${formatDateLabel(end)} (${changedText})`;
}

function ukBankRateForDate(date: Date): number {
  let rate: number = ukBankRateHistory[0].rate;
  for (const item of ukBankRateHistory) {
    const effectiveDate = new Date(`${item.date}T00:00:00`);
    if (effectiveDate > date) {
      break;
    }
    rate = item.rate;
  }
  return rate;
}

function parseDateOrFallback(value: string | null | undefined, fallback: Date): Date {
  if (!value) {
    return fallback;
  }
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isFinite(parsed.getTime()) ? parsed : fallback;
}

function formatDateLabel(value: string | Date): string {
  const date = typeof value === "string" ? new Date(`${value}T00:00:00`) : value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  }).format(date);
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 2
  }).format(value);
}

function darkLayout(height: number): Partial<Layout> {
  return {
    height,
    autosize: true,
    paper_bgcolor: "#020617",
    plot_bgcolor: "#020617",
    font: { color: "#e2e8f0" },
    margin: { l: 42, r: 30, t: 12, b: 38 },
    xaxis: { gridcolor: "rgba(255,255,255,0.06)", rangeslider: { visible: false } },
    yaxis: { gridcolor: "rgba(255,255,255,0.06)", zerolinecolor: "rgba(255,255,255,0.12)" },
    legend: { orientation: "h", y: -0.2 }
  };
}
