// SERVER-ONLY. Konfigurasi Better Auth: semua nilai dibaca dari environment.
// Pesan error sengaja hanya menyebut NAMA variabel, tidak pernah nilainya.

export type AuthEnv = {
  baseUrl: string;
  secret: string;
  ownerEmails: string[];
  googleClientId: string;
  googleClientSecret: string;
};

const REQUIRED = [
  "BETTER_AUTH_URL",
  "BETTER_AUTH_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "DATABASE_URL",
] as const;

function readRequired(env: NodeJS.ProcessEnv, name: (typeof REQUIRED)[number]): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing required auth environment variable: ${name}`);
  return value;
}

export function readAuthEnv(env: NodeJS.ProcessEnv = process.env): AuthEnv {
  const values = Object.fromEntries(REQUIRED.map((name) => [name, readRequired(env, name)])) as Record<
    (typeof REQUIRED)[number],
    string
  >;

  if (values.BETTER_AUTH_SECRET.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be at least 32 characters");
  }

  // Semantik sama dengan server/src/modules/shared/core/auth/config.ts.
  const ownerEmails = (env.OWNER_EMAILS ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  return {
    baseUrl: values.BETTER_AUTH_URL.replace(/\/$/, ""),
    secret: values.BETTER_AUTH_SECRET,
    ownerEmails,
    googleClientId: values.GOOGLE_CLIENT_ID,
    googleClientSecret: values.GOOGLE_CLIENT_SECRET,
  };
}
