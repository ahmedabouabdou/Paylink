export function billerUrl(name: string, port: number): string {
  return process.env[name] || `http://localhost:${port}`;
}

export function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
}

// A non-2xx answer does not prove failure, so callers treat the throw as "unknown".
export async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    throw new Error(`Biller returned HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export function postJson(url: string, body: unknown): Promise<Response> {
  return fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
