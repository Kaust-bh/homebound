export function apiErrorMessage(body: unknown, fallback: string): string {
  if (!body || typeof body !== "object" || !("detail" in body)) return fallback;
  const detail = (body as { detail?: unknown }).detail;
  if (typeof detail === "string" && detail.trim()) return detail;
  if (Array.isArray(detail)) {
    const messages = detail.map((item) => {
      if (!item || typeof item !== "object") return typeof item === "string" ? item : "";
      const error = item as { loc?: unknown[]; msg?: unknown };
      const location = Array.isArray(error.loc) ? error.loc.filter((part) => part !== "body").join(".") : "";
      const message = typeof error.msg === "string" ? error.msg : "Invalid input";
      return location ? `${location}: ${message}` : message;
    }).filter(Boolean);
    if (messages.length) return messages.join("; ");
  }
  if (detail && typeof detail === "object") {
    const error = detail as { message?: unknown; msg?: unknown };
    if (typeof error.message === "string") return error.message;
    if (typeof error.msg === "string") return error.msg;
  }
  return fallback;
}
