import type { BacktestSettings, BacktestUpdate, MarketSettings, StrategyFlowSpec } from "./types";
const httpBase = import.meta.env.VITE_API_BASE ?? "http://localhost:8000";
const wsBase = import.meta.env.VITE_WS_BASE ?? "ws://localhost:8000";

export async function compileStrategy(strategy: StrategyFlowSpec): Promise<string> {
  const endpoint = `${httpBase}/compile`;
  let response: Response;

  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ strategy })
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Network request failed.";
    throw new Error(
      `Could not reach backend at ${endpoint}. Your React app may be running at http://localhost:5173, but the Python FastAPI backend must also be running on http://localhost:8000. Start it with: python -m uvicorn strategy_lab.api.main:app --reload --host 0.0.0.0 --port 8000. ${message}`
    );
  }

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new Error(`Compile failed (${response.status}) at ${endpoint}: ${detail || response.statusText}`);
  }

  const payload = (await response.json()) as { python_code: string };
  return payload.python_code;
}

export function streamBacktest(
  strategy: StrategyFlowSpec,
  settings: BacktestSettings,
  market: MarketSettings,
  handlers: {
    onUpdate: (update: BacktestUpdate) => void;
    onError: (message: string) => void;
    onClose?: () => void;
  }
): WebSocket {
  const endpoint = `${wsBase}/ws/backtests`;
  let socket: WebSocket;

  try {
    socket = new WebSocket(endpoint);
  } catch (error) {
    const message = error instanceof Error ? error.message : "WebSocket connection failed.";
    handlers.onError(
      `Could not reach backend WebSocket at ${endpoint}. Your React app may be running at http://localhost:5173, but the Python FastAPI backend must also be running on http://localhost:8000. Start it with: python -m uvicorn strategy_lab.api.main:app --reload --host 0.0.0.0 --port 8000. ${message}`
    );
    throw error;
  }

  socket.onopen = () => {
    socket.send(JSON.stringify({ strategy, settings, market }));
  };

  socket.onmessage = (event) => {
    const update = JSON.parse(event.data) as BacktestUpdate;
    if (update.type === "error") {
      handlers.onError(update.message ?? "Unknown backend error");
      return;
    }
    handlers.onUpdate(update);
  };

  socket.onerror = () => {
    handlers.onError(
      `Could not reach backend WebSocket at ${endpoint}. Your React app may be running at http://localhost:5173, but the Python FastAPI backend must also be running on http://localhost:8000.`
    );
  };

  socket.onclose = () => {
    handlers.onClose?.();
  };

  return socket;
}

async function readErrorDetail(response: Response): Promise<string> {
  const text = await response.text();
  if (!text) {
    return "";
  }
  try {
    const parsed = JSON.parse(text) as { detail?: unknown };
    return typeof parsed.detail === "string" ? parsed.detail : text;
  } catch {
    return text;
  }
}
