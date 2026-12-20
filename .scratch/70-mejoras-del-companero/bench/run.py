"""Asks one engine for every case, as the companion would, and keeps what it
answered and how long it took. Usage: run.py claude | ollama MODEL THINK"""

import asyncio
import json
import sys
import time
import urllib.request
from pathlib import Path

BACKEND = Path("/Users/yemilgr/Projects/trading/trade-gamma/backend")
sys.path.insert(0, str(BACKEND))
from src.companion import INSTRUCTIONS, SCHEMA_OF, Answer, _unfenced  # noqa: E402

HERE = Path(__file__).parent
PLAYBOOK = (BACKEND / "data" / "playbook.md").read_text()
SYSTEM = f"{INSTRUCTIONS}{SCHEMA_OF}{json.dumps(Answer.model_json_schema())}\n\n{PLAYBOOK}"
CTX = 16384


def ollama(model: str, think, system: str, prompt: str) -> tuple[str, dict]:
    body = {
        "model": model,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": prompt}],
        "stream": False,
        "format": Answer.model_json_schema(),
        "think": think,
        "keep_alive": "30m",
        "options": {"num_ctx": CTX, "num_predict": 3000},
    }
    request = urllib.request.Request(
        "http://localhost:11434/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(request, timeout=180) as response:
        out = json.loads(response.read())
    ns = 1e9
    stats = {
        "load_s": out.get("load_duration", 0) / ns,
        "prompt_tokens": out.get("prompt_eval_count"),
        "prompt_s": out.get("prompt_eval_duration", 0) / ns,
        "output_tokens": out.get("eval_count"),
        "output_s": out.get("eval_duration", 0) / ns,
        "thinking_chars": len(out["message"].get("thinking") or ""),
        "done_reason": out.get("done_reason"),
    }
    return out["message"]["content"], stats


async def main():
    engine = sys.argv[1]
    cases = json.loads((HERE / "cases.json").read_text())
    if engine == "claude":
        from src.claude_engine import ClaudeEngine

        claude = ClaudeEngine(HERE / "claude-cwd")
        name = "claude-sonnet-low"
    else:
        model = sys.argv[2]
        think = {"false": False, "true": True}.get(sys.argv[3], sys.argv[3])
        name = f"{model}-think-{sys.argv[3]}".replace(":", "_")
        # Load it first, so the cases measure answering only
        started = time.monotonic()
        urllib.request.urlopen(urllib.request.Request("http://localhost:11434/api/generate", json.dumps({"model": model, "prompt": "hi", "stream": False, "keep_alive": "30m", "options": {"num_ctx": CTX, "num_predict": 1}}).encode()), timeout=180).read()
        print(f"loaded in {time.monotonic() - started:.1f} s", flush=True)
    results = []
    for case in cases:
        prompt = json.dumps(case["briefing"])
        started = time.monotonic()
        stats: dict = {}
        try:
            if engine == "claude":
                text = await claude.ask(SYSTEM, prompt)
            else:
                text, stats = ollama(model, think, SYSTEM, prompt)
            error = None
        except Exception as failure:  # noqa: BLE001
            text, error = "", f"{type(failure).__name__}: {failure}"
        seconds = time.monotonic() - started
        try:
            answer = Answer.model_validate_json(_unfenced(text)).model_dump()
            valid = True
        except Exception as failure:  # noqa: BLE001
            answer, valid = None, False
            error = error or f"invalid: {str(failure)[:200]}"
        results.append(
            {"id": case["id"], "seconds": round(seconds, 2), "valid": valid, "error": error,
             "answer": answer, "raw": text[:2000], **stats}
        )
        brief = [(r["action"], r["rule"], r["confidence"]) for r in (answer or {}).get("recommendations", [])]
        print(f"{case['id']:28} {seconds:6.1f}s valid={valid} {brief} {error or ''}", flush=True)
    if engine == "claude":
        print("usage", {k: vars(v) for k, v in claude.usage.items()})
    (HERE / f"results-{name}.json").write_text(json.dumps(results, indent=1))


asyncio.run(main())
