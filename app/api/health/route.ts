import { jsonOk } from "@/lib/api/route-helpers";
import { isDatabaseAvailable } from "@/lib/db";
import { isRedisAvailable } from "@/lib/queue/supreme-ai-queue";

export async function GET() {
  const [database, redis] = await Promise.all([
    isDatabaseAvailable(),
    isRedisAvailable()
  ]);
  const status = database && redis ? "ok" : "degraded";

  return jsonOk({
    service: "supreme-ai",
    status,
    phase: 1,
    checks: {
      database,
      redis
    }
  }, {
    status: status === "ok" ? 200 : 503
  });
}
