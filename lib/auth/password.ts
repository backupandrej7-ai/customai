import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "crypto";

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 1;
const PASSWORD_HASH_PREFIX = "scrypt";

function serializeHash(input: { salt: Buffer; derivedKey: Buffer }) {
  return [
    PASSWORD_HASH_PREFIX,
    String(SCRYPT_COST),
    String(SCRYPT_BLOCK_SIZE),
    String(SCRYPT_PARALLELIZATION),
    input.salt.toString("base64url"),
    input.derivedKey.toString("base64url")
  ].join("$");
}

function parseStoredHash(passwordHash: string) {
  const [prefix, cost, blockSize, parallelization, salt, derivedKey] = passwordHash.split("$");
  if (
    prefix !== PASSWORD_HASH_PREFIX ||
    !cost ||
    !blockSize ||
    !parallelization ||
    !salt ||
    !derivedKey
  ) {
    return null;
  }

  const parsedCost = Number.parseInt(cost, 10);
  const parsedBlockSize = Number.parseInt(blockSize, 10);
  const parsedParallelization = Number.parseInt(parallelization, 10);
  if (
    !Number.isSafeInteger(parsedCost) ||
    !Number.isSafeInteger(parsedBlockSize) ||
    !Number.isSafeInteger(parsedParallelization)
  ) {
    return null;
  }

  return {
    cost: parsedCost,
    blockSize: parsedBlockSize,
    parallelization: parsedParallelization,
    salt: Buffer.from(salt, "base64url"),
    derivedKey: Buffer.from(derivedKey, "base64url")
  };
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const derivedKey = await new Promise<Buffer>((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      SCRYPT_KEY_LENGTH,
      {
        N: SCRYPT_COST,
        r: SCRYPT_BLOCK_SIZE,
        p: SCRYPT_PARALLELIZATION
      },
      (error, key) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(key);
      }
    );
  });

  return serializeHash({
    salt,
    derivedKey
  });
}

export async function verifyPassword(password: string, passwordHash: string) {
  const parsed = parseStoredHash(passwordHash);
  if (!parsed) {
    return false;
  }

  const candidateDerivedKey = await new Promise<Buffer>((resolve, reject) => {
    scryptCallback(
      password,
      parsed.salt,
      parsed.derivedKey.length,
      {
        N: parsed.cost,
        r: parsed.blockSize,
        p: parsed.parallelization
      },
      (error, key) => {
        if (error) {
          reject(error);
          return;
        }

        resolve(key);
      }
    );
  });

  return timingSafeEqual(candidateDerivedKey, parsed.derivedKey);
}
