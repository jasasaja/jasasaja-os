// SERVER-ONLY. Aturan single-owner, paritas dengan OWNER_EMAILS pada auth lama.
import { APIError } from "better-auth/api";

export function parseOwnerEmails(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedOwnerEmail(email: string, ownerEmails: string[]): boolean {
  return ownerEmails.includes(email.trim().toLowerCase());
}

export function assertOwnerUser(
  user: { email: string; emailVerified?: boolean | null },
  ownerEmails: string[],
): void {
  // Jangan sertakan daftar owner di pesan/error response.
  if (user.emailVerified !== true) {
    console.warn(JSON.stringify({ level: "warn", scope: "auth.owner_denied", reason: "email_unverified" }));
    throw new APIError("FORBIDDEN", { message: "Email belum terverifikasi." });
  }
  if (!isAllowedOwnerEmail(user.email, ownerEmails)) {
    console.warn(JSON.stringify({ level: "warn", scope: "auth.owner_denied", reason: "not_owner" }));
    throw new APIError("FORBIDDEN", { message: "Akun ini tidak memiliki akses." });
  }
}
