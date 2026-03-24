import { clearCurrentSession } from "@/lib/auth/session";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";

export async function POST() {
  try {
    await clearCurrentSession();
    return jsonOk({
      ok: true
    });
  } catch (error) {
    return jsonError(error);
  }
}
