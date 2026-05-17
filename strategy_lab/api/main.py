from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from strategy_lab.api.models import BacktestRequest, CompileRequest, CompileResponse
from strategy_lab.api.runner import compile_strategy, run_validation_stream
from strategy_lab.builder.samples import get_sample_strategy


app = FastAPI(title="Strategy Lab API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/templates/simple-ma-crossover")
async def simple_ma_crossover_template() -> dict[str, Any]:
    return get_sample_strategy("Simple MA Crossover")


@app.post("/compile", response_model=CompileResponse)
async def compile_visual_strategy(request: CompileRequest) -> CompileResponse:
    try:
        spec, code = compile_strategy(request.strategy)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return CompileResponse(normalized_spec=spec, python_code=code)


@app.post("/backtests/run-once")
async def run_once(request: BacktestRequest) -> dict[str, Any]:
    updates: list[dict[str, Any]] = []
    async for update in run_validation_stream(request):
        updates.append(update)
    return {"updates": updates}


@app.websocket("/ws/backtests")
async def websocket_backtest(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        payload = await websocket.receive_json()
        request = BacktestRequest.model_validate(payload)
        async for update in run_validation_stream(request):
            await websocket.send_json(update)
    except WebSocketDisconnect:
        return
    except Exception as exc:
        await websocket.send_json({"type": "error", "message": str(exc)})
    finally:
        await websocket.close()
