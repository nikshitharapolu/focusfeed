from datetime import timedelta

from temporalio import workflow
from temporalio.common import RetryPolicy


@workflow.defn
class DigestWorkflow:
    @workflow.run
    async def run(self, user_id: str) -> dict:
        return await workflow.execute_activity(
            "build_digest", user_id,
            start_to_close_timeout=timedelta(hours=1),
            schedule_to_close_timeout=timedelta(hours=4),
            heartbeat_timeout=timedelta(seconds=30),
            retry_policy=RetryPolicy(
                initial_interval=timedelta(seconds=2), maximum_attempts=5,
            ),
        )
