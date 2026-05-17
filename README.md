# Strategy Lab

## Install

Create a Python environment from the project root:

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Install the frontend dependencies:

```bash
cd frontend
npm install
```

## Run

Start the backend from the project root:

```bash
python -m uvicorn strategy_lab.api.main:app --reload --host 0.0.0.0 --port 8000
```

Start the frontend in a second terminal:

```bash
cd frontend
npm run dev
```

Open the frontend URL printed by Vite, usually:

```text
http://localhost:5173
```

## Project Structure

```text
frontend/
  src/
    App.tsx
    components/StrategyFlowBuilder.tsx
    lib/api.ts
    lib/simpleMaTemplate.ts
    lib/types.ts

strategy_lab/
  api/
    main.py        FastAPI routes and WebSocket endpoint
    models.py      API request/response schemas
    runner.py      validation runner and streamed updates
  builder/
    blocks.py      visual block catalog
    compiler.py    visual spec to executable strategy/compiler logic
    samples.py     built-in sample strategies
  core/
    backtest.py    backtest engine
    metrics.py     performance metrics
    permutation.py shuffled OHLC permutation testing
  utils/
    data.py        OHLC data helpers
```
