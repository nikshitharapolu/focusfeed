from time import perf_counter
from typing import Any

from app.content_collector import collect_content
from app.database import read_digest_run, save_digest_run
from app.evaluation import compute_metrics
from app.pipeline_state import state_workspace
from app.rag_summarizer import generate_briefing
from app.ranker import rank_articles
from app.storage import read_json

def run_pipeline(user_id: str, workflow_id: str) -> dict[str, Any]:
    existing = read_digest_run(workflow_id, user_id)
    if existing is not None:
        return existing
    started = perf_counter()
    with state_workspace(user_id, ("profile", "feedback")) as path:
        collected = collect_content(path)
        ranked = rank_articles(data_dir=path)
        briefing = generate_briefing(data_dir=path)
        metrics = compute_metrics(path)
        outputs = {key: read_json(path / f"{key}.json") for key in ("articles", "digest", "briefing")}
    candidates = ranked["candidate_count"]
    removed = candidates - ranked["deduplicated_count"]
    metrics.update({
        "pipeline_seconds": round(perf_counter() - started, 3),
        "near_duplicates_removed": removed,
        "near_duplicate_rate": round(removed / candidates, 4) if candidates else 0,
    })
    outputs["metrics"] = metrics
    result = {
        "status": "completed",
        "collected_articles": collected["article_count"],
        "ranked_articles": ranked["result_count"],
        "summary_count": briefing["summary_count"],
        "failure_count": briefing.get("failure_count", 0),
        "metrics": metrics,
    }
    return save_digest_run(workflow_id, user_id, outputs, result)
