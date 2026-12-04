import asyncio

from temporalio import activity
from temporalio.client import Client
from temporalio.worker import Worker

from app.digest_workflow import DigestWorkflow
from app.jobs import TASK_QUEUE, TEMPORAL_ADDRESS


@activity.defn
async def build_digest(user_id: str) -> dict:
    # Keep model/network work off the event loop so heartbeats continue during inference.
    from app.digest_pipeline import run_pipeline

    info = activity.info()
    task = asyncio.create_task(asyncio.to_thread(run_pipeline, user_id, info.workflow_id))
    while not task.done():
        activity.heartbeat()
        await asyncio.wait({task}, timeout=5)
    return await task


async def main() -> None:
    client = await Client.connect(TEMPORAL_ADDRESS)
    async with Worker(
        client, task_queue=TASK_QUEUE,
        workflows=[DigestWorkflow], activities=[build_digest],
        max_concurrent_activities=2,
    ):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
