import { prisma } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";

function readArgument(flag: string) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  const email = readArgument("--email")?.trim();
  const password = readArgument("--password");

  if (!email || !password) {
    throw new Error("Usage: npm run user:set-password -- --email you@example.com --password <value>");
  }

  const user = await prisma.user.findFirst({
    where: {
      email: {
        equals: email,
        mode: "insensitive"
      }
    }
  });

  if (!user) {
    throw new Error(`User not found for email ${email}.`);
  }

  await prisma.user.update({
    where: {
      id: user.id
    },
    data: {
      passwordHash: await hashPassword(password)
    }
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        userId: user.id,
        email: user.email
      },
      null,
      2
    )
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
