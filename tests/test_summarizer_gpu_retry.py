import json
import httpx
import pytest

import app.rag_summarizer as summarizer


def article_with_text(article):
    return {**article, "full_text": "An evidenced article. " * 40, "evidence_type": "full_article"}


def test_gpu_failure_retries_on_cpu(monkeypatch):
    monkeypatch.setattr(summarizer, "extract_article_text", article_with_text)
    requests = []

    def handle(request):
        payload = json.loads(request.content)
        requests.append(payload)
        if len(requests) == 1:
            return httpx.Response(500, json={"error": "failed to create command queue"})
        return httpx.Response(200, json={"message": {"content": json.dumps({
            "headline": "Test", "summary": "An evidenced article.", "key_points": [],
            "why_relevant": "", "evidence_sufficient": True,
        })}})

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        result = summarizer._summarize_article(client, {"url": "https://example.test/story"})
    assert len(requests) == 2
    assert "num_gpu" not in requests[0]["options"]
    assert requests[1]["options"]["num_gpu"] == 0
    assert requests[0]["messages"] == requests[1]["messages"]
    assert result["evidence_type"] == "full_article"
    assert result["evidence_sufficient"] is True


def test_missing_model_is_not_retried(monkeypatch):
    monkeypatch.setattr(summarizer, "extract_article_text", article_with_text)
    requests = []

    def handle(request):
        requests.append(request)
        return httpx.Response(404, json={"error": "model missing"})

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        with pytest.raises(httpx.HTTPStatusError):
            summarizer._summarize_article(client, {"url": "https://example.test/story"})
    assert len(requests) == 1



def test_metrics_report_generation_failures(tmp_path):
    from app.evaluation import compute_metrics
    (tmp_path / "briefing.json").write_text(json.dumps({
        "items": [], "failure_count": 2,
        "failures": [{"stage": "model_generation"}, {"stage": "summarization"}],
    }))
    metrics = compute_metrics(tmp_path)
    assert metrics["summarization_failures"] == 2
    assert metrics["model_generation_failures"] == 1
