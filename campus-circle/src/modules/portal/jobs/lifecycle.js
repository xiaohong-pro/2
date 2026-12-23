import { randomUUID } from 'node:crypto';
import { cleanupSessions } from '../repositories/sessions.js';
import { cleanupAudit, appendAudit } from '../repositories/audit.js';
import { cleanupIdempotency } from '../repositories/idempotency.js';
import { dueDeletionRequests, executeDeletionRequest } from '../repositories/deletion.js';
import { refreshPortalRankings } from '../services/rankings.js';
import { PartnerCacheAdapter } from '../adapters/partner-cache.js';

const timers = [];
let lifecycleRunning = false;
let rankingRunning = false;

async function runLifecycle() {
  if (lifecycleRunning) return;
  lifecycleRunning = true;
  try {
    cleanupSessions();
    cleanupAudit();
    cleanupIdempotency();
    const due = dueDeletionRequests();
    let executed = 0;
    for (const request of due) {
      if (executeDeletionRequest(request, `deleted_${request.user_id}_${randomUUID()}`)) {
        executed += 1;
        appendAudit({
          actorRole: 'system',
          action: 'account.deletion.execute',
          targetType: 'user',
          targetId: request.user_id,
          requestId: `job_${randomUUID()}`,
          metadata: { deletionId: request.id }
        });
      }
    }
    if (executed) PartnerCacheAdapter.invalidateRankings();
  } finally {
    lifecycleRunning = false;
  }
}

async function runRankingRefresh() {
  if (rankingRunning) return;
  rankingRunning = true;
  try {
    await refreshPortalRankings();
  } finally {
    rankingRunning = false;
  }
}

function schedule(work, intervalMs) {
  const timer = setInterval(() => {
    void work().catch((error) => console.error('[portal-job]', error.message));
  }, intervalMs);
  timer.unref();
  timers.push(timer);
}

export function startPortalJobs() {
  schedule(runLifecycle, 60_000);
  schedule(runRankingRefresh, 60_000);
  void runLifecycle().catch((error) => console.error('[portal-job]', error.message));
}

export function stopPortalJobs() {
  while (timers.length) clearInterval(timers.pop());
}
