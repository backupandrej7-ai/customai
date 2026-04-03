import { logger } from "@/lib/audit/audit-logger";
import { isDatabaseAvailable } from "@/lib/db";
import { listProfilesForBackgroundSync } from "@/lib/email/email-repository";
import { syncEmailProfile } from "@/lib/email/gmail-service";
import { env } from "@/lib/env";

let loopStarted = false;
let passRunning = false;
const inFlightProfiles = new Set<string>();

async function runBackgroundSyncPass() {
  if (passRunning) {
    return;
  }

  passRunning = true;

  try {
    if (!(await isDatabaseAvailable())) {
      logger.warn("Skipping background email sync because the database is unavailable.");
      return;
    }

    const staleBefore = new Date(Date.now() - env.BACKGROUND_EMAIL_SYNC_INTERVAL_MS);
    const profiles = await listProfilesForBackgroundSync({
      staleBefore
    });

    for (const profile of profiles) {
      if (inFlightProfiles.has(profile.id)) {
        continue;
      }

      inFlightProfiles.add(profile.id);

      try {
        logger.info(
          {
            workspaceId: profile.workspaceId,
            profileId: profile.id,
            emailAddress: profile.emailAddress
          },
          "Running background email sync."
        );
        await syncEmailProfile(profile.id, profile.workspaceId);
      } catch (error) {
        logger.error(
          {
            err: error,
            workspaceId: profile.workspaceId,
            profileId: profile.id,
            emailAddress: profile.emailAddress
          },
          "Background email sync failed."
        );
      } finally {
        inFlightProfiles.delete(profile.id);
      }
    }
  } finally {
    passRunning = false;
  }
}

export function startBackgroundEmailSyncLoop() {
  if (loopStarted || env.BACKGROUND_EMAIL_SYNC_ENABLED !== "true") {
    return;
  }

  loopStarted = true;
  logger.info(
    {
      intervalMs: env.BACKGROUND_EMAIL_SYNC_INTERVAL_MS
    },
    "Starting background email sync loop."
  );

  void runBackgroundSyncPass();

  const timer = setInterval(() => {
    void runBackgroundSyncPass();
  }, env.BACKGROUND_EMAIL_SYNC_INTERVAL_MS);

  timer.unref?.();
}
