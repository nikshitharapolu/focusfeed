"""Integration checks against a real Temporal dev server and a disposable Postgres database.

Run with FOCUSFEED_TEST_DATABASE_URL set. Never point this at a production database.
"""
import asyncio
import os
from pathlib import Path
import subprocess
import sys
from uuid import uuid4

import pytest

ROOT = Path(__file__).resolve().parents[1]
DATABASE_URL = os.getenv("FOCUSFEED_TEST_DATABASE_URL")

# Subprocess uses the production workflow, activity heartbeat loop, and commit logic.
# A tiny fixture replaces article retrieval and model inference for deterministic failures.
WORKER_CODE = r"""
import asyncio
import os
import sys
import time
import types
from pathlib import Path
from app.database import read_digest_run, save_digest_run

def run_pipeline(user_id, workflow_id):
    existing = read_digest_run(workflow_id, user_id)
    if existing is not None:
        return existing
    Path(os.environ["TEST_MARKER"]).write_text("processing")
    time.sleep(float(os.environ.get("TEST_DELAY", "0")))
    result = {"status": "completed", "summary_count": 1}
    outputs = {"articles": {"article_count": 1}, "digest": {"result_count": 1},
               "briefing": {"summary_count": 1, "items": [{"headline": "Fixture story"}]},
               "metrics": {"pipeline_seconds": 0}}
    result = save_digest_run(workflow_id, user_id, outputs, result)
    if os.environ.get("TEST_CRASH_AFTER_COMMIT") == "1":
        os._exit(70)
    return result

module = types.ModuleType("app.digest_pipeline")
module.run_pipeline = run_pipeline
sys.modules["app.digest_pipeline"] = module
from app.temporal_worker import main
asyncio.run(main())
"""


@pytest.mark.skipif(not DATABASE_URL, reason="Set FOCUSFEED_TEST_DATABASE_URL to run recovery integration tests")
@pytest.mark.parametrize("crash_after_commit", [False, True])
def test_worker_restart_saves_one_digest(tmp_path, monkeypatch, crash_after_commit):
    monkeypatch.setenv("DATABASE_URL", DATABASE_URL)
    from app import database
    monkeypatch.setattr(database, "DATABASE_URL", DATABASE_URL)
    from temporalio.testing import WorkflowEnvironment
    from app.digest_workflow import DigestWorkflow

    database.initialize_database()
    user_id = str(uuid4())
    workflow_id = f"refresh:{user_id}:{uuid4()}"
    with database.connection() as db:
        db.execute(
            "INSERT INTO users (id, email, password_hash) VALUES (%s, %s, %s)",
            (user_id, f"{user_id}@recovery.test", "test-only"),
        )

    async def run():
        async with await WorkflowEnvironment.start_local() as env:
            marker = tmp_path / "processing"
            process_env = dict(
                os.environ, DATABASE_URL=DATABASE_URL,
                TEMPORAL_ADDRESS=env.client.service_client.config.target_host,
                TEST_MARKER=str(marker), TEST_DELAY="2" if crash_after_commit else "60",
                TEST_CRASH_AFTER_COMMIT="1" if crash_after_commit else "0",
            )
            log = (tmp_path / "worker.log").open("w")
            def start_worker():
                return subprocess.Popen(
                    [sys.executable, "-c", WORKER_CODE], cwd=ROOT, env=process_env,
                    stdout=log, stderr=subprocess.STDOUT,
                )
            process = start_worker()
            try:
                handle = await env.client.start_workflow(
                    DigestWorkflow.run, user_id, id=workflow_id, task_queue="focusfeed",
                )
                async with asyncio.timeout(60):
                    while not marker.exists():
                        if process.poll() is not None:
                            raise AssertionError((tmp_path / "worker.log").read_text())
                        await asyncio.sleep(0.2)
                if crash_after_commit:
                    async with asyncio.timeout(20):
                        while process.poll() is None:
                            await asyncio.sleep(0.2)
                    assert process.returncode == 70
                else:
                    process.kill()
                    await asyncio.to_thread(process.wait)
                process_env.update(TEST_DELAY="0", TEST_CRASH_AFTER_COMMIT="0")
                process = start_worker()
                result = await asyncio.wait_for(handle.result(), timeout=100)
                assert result["summary_count"] == 1
                history = await handle.fetch_history()
                assert any(
                    e.HasField("activity_task_started_event_attributes")
                    and e.activity_task_started_event_attributes.attempt >= 2
                    for e in history.events
                )
                with database.connection() as db:
                    assert db.execute(
                        "SELECT count(*) AS count FROM digest_runs WHERE workflow_id = %s",
                        (workflow_id,),
                    ).fetchone()["count"] == 1
                    assert db.execute(
                        "SELECT count(*) AS count FROM user_state WHERE user_id = %s",
                        (user_id,),
                    ).fetchone()["count"] == 4
                # The production save function must preserve the first committed result.
                assert database.save_digest_run(workflow_id, user_id, {}, {"wrong": True}) == result
                assert database.read_state(user_id, "briefing")["summary_count"] == 1
            finally:
                if process.poll() is None:
                    process.kill()
                await asyncio.to_thread(process.wait)
                log.close()

    try:
        asyncio.run(run())
    finally:
        with database.connection() as db:
            db.execute("DELETE FROM users WHERE id = %s", (user_id,))


@pytest.mark.skipif(not DATABASE_URL, reason="Set FOCUSFEED_TEST_DATABASE_URL to run persistence integration tests")
def test_concurrent_saves_and_rollback(monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from app import database

    monkeypatch.setattr(database, "DATABASE_URL", DATABASE_URL)
    database.initialize_database()
    user_id = str(uuid4())
    workflow_id = f"refresh:{user_id}:{uuid4()}"
    with database.connection() as db:
        db.execute(
            "INSERT INTO users (id, email, password_hash) VALUES (%s, %s, %s)",
            (user_id, f"{user_id}@recovery.test", "test-only"),
        )
    try:
        def save(number):
            return database.save_digest_run(
                workflow_id, user_id, {"briefing": {"version": number}}, {"version": number},
            )
        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(save, [1, 2]))
        assert results[0] == results[1]
        assert database.read_state(user_id, "briefing") == results[0]
        failed_id = f"refresh:{user_id}:{uuid4()}"
        with pytest.raises(TypeError):
            database.save_digest_run(failed_id, user_id, {"briefing": object()}, {})
        assert database.read_digest_run(failed_id, user_id) is None
        assert database.read_state(user_id, "briefing") == results[0]
    finally:
        with database.connection() as db:
            db.execute("DELETE FROM users WHERE id = %s", (user_id,))
