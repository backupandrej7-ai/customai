import { z } from "zod";
import { authenticateUserWithPassword, createSessionForUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { jsonError, jsonOk, parseJsonBody } from "@/lib/api/route-helpers";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1)
});

export async function POST(request: Request) {
  try {
    const input = await parseJsonBody(request, loginSchema);

    const user = await authenticateUserWithPassword(input);
    if (!user) {
      throw new AppError("Invalid email or password.", 401);
    }

    const session = await createSessionForUser(user.id);
    return jsonOk({
      session
    });
  } catch (error) {
    return jsonError(error);
  }
}
