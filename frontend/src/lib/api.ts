import { fetchAuthSession } from "aws-amplify/auth";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function getAuthHeaders(hasBody: boolean): Promise<Record<string, string>> {
  let token: string | undefined;
  let organizationId: string | undefined;
  let email: string | undefined;

  try {
    const session = await fetchAuthSession();
    token = session.tokens?.accessToken?.toString();
    organizationId =
      (session.tokens?.accessToken?.payload?.['custom:organizationId'] as string) ||
      (session.tokens?.idToken?.payload?.['custom:organizationId'] as string) ||
      undefined;
    email =
      (session.tokens?.idToken?.payload?.email as string) ||
      (session.tokens?.accessToken?.payload?.email as string) ||
      undefined;
  } catch {
    // Unauthenticated or SSR
  }

  const headers: Record<string, string> = {};

  if (hasBody) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  if (organizationId) {
    headers["x-organization-id"] = organizationId;
  }

  if (email) {
    headers["x-user-email"] = email;
  }

  return headers;
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown
): Promise<T> {
  const hasBody = body !== undefined;
  const headers = await getAuthHeaders(hasBody);

  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: hasBody ? JSON.stringify(body) : undefined,
  });

  if (response.status === 401) {
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
    throw new ApiError("Unauthorized", 401);
  }

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ApiError(
      error.message || `Request failed with status ${response.status}`,
      response.status
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

async function requestBlob(
  method: string,
  path: string,
  body?: unknown
): Promise<Blob> {
  const hasBody = body !== undefined;
  const headers = await getAuthHeaders(hasBody);

  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: hasBody ? JSON.stringify(body) : undefined,
  });

  if (response.status === 401) {
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
    throw new ApiError("Unauthorized", 401);
  }

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new ApiError(
      error.message || `Request failed with status ${response.status}`,
      response.status
    );
  }

  return response.blob();
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  delete: <T>(path: string, body?: unknown) => request<T>("DELETE", path, body),
  getBlob: (path: string) => requestBlob("GET", path),
  postBlob: (path: string, body: unknown) => requestBlob("POST", path, body),
};
