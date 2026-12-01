// SERVER-ONLY — jangan diimpor dari komponen client.
// Memakai pool DB yang SAMA dengan kode Fastify (getDb), bukan pool baru.
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { getDb } from "../../../server/src/modules/shared/core/db.ts";
import * as authSchema from "../../../server/src/db/schema/auth.ts";
import { readAuthEnv } from "./env.ts";
import { safeError } from "../log/safe-error.ts";
import { assertOwnerUser } from "./owner.ts";

function createAuth() {
  const env = readAuthEnv();
  const { db } = getDb();

  return betterAuth({
    baseURL: env.baseUrl,
    secret: env.secret,
    trustedOrigins: [env.baseUrl],
    database: drizzleAdapter(db, { provider: "pg", schema: authSchema }),
    socialProviders: {
      google: {
        clientId: env.googleClientId,
        clientSecret: env.googleClientSecret,
      },
    },
    // emailAndPassword sengaja tidak diaktifkan. Satu-satunya plugin: nextCookies(),
    // dan harus menjadi plugin terakhir.
    plugins: [nextCookies()],
    // Mekanisme resmi Better Auth 1.7.28 (onAPIError.onError): menggantikan logger
    // default yang mencatat message error. Tidak mengubah respons ke klien.
    onAPIError: {
      onError: (error) => {
        console.error(JSON.stringify({ level: "error", scope: "auth.handler", ...safeError(error) }));
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            assertOwnerUser(user, env.ownerEmails);
            return { data: user };
          },
        },
      },
    },
  });
}

type AuthInstance = ReturnType<typeof createAuth>;

// Cache di globalThis agar HMR(dev) tidak membuat banyak pool/auth instance.
const globalForAuth = globalThis as typeof globalThis & { __jasasajaAuth?: AuthInstance };

export function getAuth(): AuthInstance {
  globalForAuth.__jasasajaAuth ??= createAuth();
  return globalForAuth.__jasasajaAuth;
}

// Resolved lazily pada request pertama agar `next build` tidak membutuhkan secret.
// Fail-fast environment tetap berlaku saat instance dipakai.
export const auth = {
  handler: (request: Request) => getAuth().handler(request),
  get api() {
    return getAuth().api;
  },
};
