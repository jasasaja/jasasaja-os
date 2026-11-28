// SERVER-ONLY. Ekstrak HANYA nama/kode error untuk log; jangan pernah menyertakan
// message, stack, env, URL, header, body, email, atau nilai rahasia lainnya.
export interface SafeErrorFields {
  name?: string;
  code?: string;
  causeName?: string;
  causeCode?: string;
}

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  cause?: unknown;
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function readFields(value: unknown): Pick<SafeErrorFields, "name" | "code"> {
  if (typeof value !== "object" || value === null) return {};
  const candidate = value as ErrorLike;
  return { name: readString(candidate.name), code: readString(candidate.code) };
}

/** Mengembalikan empat field safe saja; aman untuk nilai unknown dan non-Error. */
export function safeError(error: unknown): SafeErrorFields {
  const top = readFields(error);
  const cause = typeof error === "object" && error !== null ? (error as ErrorLike).cause : undefined;
  const nested = readFields(cause);

  return {
    name: top.name,
    code: top.code,
    causeName: nested.name,
    causeCode: nested.code,
  };
}
