const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "https://defi-alert-worker.aj-ryder.workers.dev";
const SESSION_KEY = "defi_alert_session_token";

export function getSessionToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(SESSION_KEY);
}

export function setSessionToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(SESSION_KEY, token);
  else window.localStorage.removeItem(SESSION_KEY);
}

export class ApiError extends Error {
  status: number;
  detail?: string;
  constructor(message: string, status: number, detail?: string) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

async function request<T>(path: string, options: RequestInit = {}, authed = false): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (authed) {
    const token = getSessionToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers: { ...headers, ...(options.headers as Record<string, string>) } });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      (data && (data as { error?: string; message?: string }).error) ||
      (data && (data as { error?: string; message?: string }).message) ||
      `Request failed (${res.status})`;
    const detail = data && typeof data === "object" && "detail" in data ? String((data as { detail?: string }).detail) : undefined;
    throw new ApiError(message, res.status, detail);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string, authed = false) => request<T>(path, { method: "GET" }, authed),
  post: <T>(path: string, body?: unknown, authed = false) =>
    request<T>(path, { method: "POST", body: body !== undefined ? JSON.stringify(body) : undefined }, authed),
  patch: <T>(path: string, body?: unknown, authed = false) =>
    request<T>(path, { method: "PATCH", body: body !== undefined ? JSON.stringify(body) : undefined }, authed),
  del: <T>(path: string, authed = false) => request<T>(path, { method: "DELETE" }, authed),
};
