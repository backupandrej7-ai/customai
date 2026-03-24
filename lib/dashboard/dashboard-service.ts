import { listEmailProfiles } from "@/lib/email/email-profile-service";
import { listExtractedDatasetsWithRows } from "@/lib/extractions/repository";
import { toExtractedDatasetView } from "@/lib/extractions/view";
import { listProcessingRuns } from "@/lib/processing/monitor-service";
import { listRules } from "@/lib/rules/rule-service";

export async function getDashboardHomeData(workspaceId: string) {
  const processingRuns = await listProcessingRuns(workspaceId, 5);

  return {
    processingRuns
  };
}

export async function getRulesPageData(workspaceId: string, actorUserId: string) {
  const [emailProfiles, rules] = await Promise.all([
    listEmailProfiles(workspaceId, actorUserId),
    listRules(workspaceId)
  ]);

  return {
    emailProfiles: emailProfiles.map((profile) => ({
      id: profile.id,
      emailAddress: profile.emailAddress
    })),
    rules
  };
}

export async function getEmailDataPageData(workspaceId: string) {
  const [processingRuns, extractedDatasets] = await Promise.all([
    listProcessingRuns(workspaceId, 20),
    listExtractedDatasetsWithRows({
      workspaceId,
      limitDatasets: 8,
      rowsPerDataset: 20
    })
  ]);

  return {
    processingRuns,
    extractedDatasets: extractedDatasets.map(toExtractedDatasetView)
  };
}
