import os
from uuid import uuid4

from temporalio.client import Client, WorkflowExecutionStatus

TEMPORAL_ADDRESS = os.getenv("TEMPORAL_ADDRESS", "localhost:7233")
TASK_QUEUE = "focusfeed"


async def enqueue_refresh(user_id: str) -> str:
    client = await Client.connect(TEMPORAL_ADDRESS)
    job_id = f"refresh:{user_id}:{uuid4()}"
    await client.start_workflow(
        "DigestWorkflow", user_id, id=job_id, task_queue=TASK_QUEUE,
    )
    return job_id


async def get_refresh_status(job_id: str) -> dict:
    client = await Client.connect(TEMPORAL_ADDRESS)
    handle = client.get_workflow_handle(job_id)
    description = await handle.describe()
    if description.status == WorkflowExecutionStatus.COMPLETED:
        return {"status": "finished", "result": await handle.result()}
    status = "started" if description.status == WorkflowExecutionStatus.RUNNING else "failed"
    return {"status": status, "result": None}
