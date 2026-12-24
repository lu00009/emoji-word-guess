const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function readCookie(name: string): string | null {
  const prefix = `${encodeURIComponent(name)}=`;
  const parts = document.cookie.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.slice(prefix.length));
    }
  }
  return null;
}

let cachedCsrfToken: string | null = null;

export async function getCsrfToken(): Promise<string> {
  const fromCookie = readCookie("emq_csrf");
  if (fromCookie && fromCookie.length >= 16) {
    cachedCsrfToken = fromCookie;
    return fromCookie;
  }

  if (cachedCsrfToken) {
    return cachedCsrfToken;
  }

  const res = await fetch("/api/auth/csrf", { credentials: "include" });
  if (!res.ok) {
    throw new Error("Could not initialize CSRF protection");
  }
  const data = (await res.json()) as { csrfToken: string };
  cachedCsrfToken = data.csrfToken;
  return data.csrfToken;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export interface ApiResult<T> {
  data: T;
  headers: Headers;
}

async function rawRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<ApiResult<T>> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);

  if (options.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (!SAFE_METHODS.has(method)) {
    const csrfToken = await getCsrfToken();
    headers.set("X-CSRF-Token", csrfToken);
  }

  const response = await fetch(path, {
    ...options,
    method,
    headers,
    credentials: "include"
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload?.error) {
        message = payload.error;
      }
    } catch {
      // keep fallback message
    }
    throw new ApiError(response.status, message);
  }

  const data = (await response.json()) as T;
  return { data, headers: response.headers };
}

let refreshInFlight: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        await rawRequest("/api/auth/refresh", { method: "POST" });
        return true;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

export async function apiRequestWithHeaders<T>(
  path: string,
  options: RequestInit = {},
  allowRefresh = true
): Promise<ApiResult<T>> {
  try {
    return await rawRequest<T>(path, options);
  } catch (error) {
    if (
      allowRefresh &&
      error instanceof ApiError &&
      error.status === 401 &&
      !path.startsWith("/api/auth/refresh") &&
      !path.startsWith("/api/auth/logout")
    ) {
      const refreshed = await tryRefreshSession();
      if (refreshed) {
        return await rawRequest<T>(path, options);
      }
    }
    throw error;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const { data } = await apiRequestWithHeaders<T>(path, options);
  return data;
}
