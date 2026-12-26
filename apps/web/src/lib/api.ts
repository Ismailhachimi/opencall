export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The whole answer: some refusals say more than their message. */
    readonly data?: unknown,
  ) {
    super(message);
  }
}

type Options = { method?: string; body?: unknown };

/** Every call to our API. A Blob is sent as is, anything else as JSON. */
export async function api<T = void>(path: string, { method, body }: Options = {}): Promise<T> {
  const raw = body instanceof Blob;
  const response = await fetch(`/api${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers:
      body === undefined ? {} : { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError(0, 'The server cannot be reached');
  });
  const text = await response.text();
  const data = text ? safeJson(text) : undefined;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      (data as { message?: string })?.message ?? `Error ${response.status}`,
      data,
    );
  }
  return data as T;
}

const safeJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
export const post = <T = void>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
