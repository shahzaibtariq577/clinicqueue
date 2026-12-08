// Small helper that talks to the backend. It adds the login token automatically.

const BASE = import.meta.env.VITE_API_URL ?? '';
const TOKEN_KEY = 'clinicqueue_token';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);

export const setToken = (token: string | null): void => {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
};

interface ErrorBody {
  error?: string;
  details?: { path: string; message: string }[];
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is the backend running on port 5000?');
  }

  const data = (await res.json().catch(() => ({}))) as ErrorBody & T;

  if (!res.ok) {
    const message = data.details?.length
      ? data.details.map((d) => `${d.path}: ${d.message}`).join(' | ')
      : data.error ?? 'Something went wrong';
    throw new ApiError(res.status, message);
  }
  return data as T;
}
