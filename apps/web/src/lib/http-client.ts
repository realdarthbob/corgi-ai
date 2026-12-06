export class HttpClient {
  static url(path: string, params: Record<string, string | number | undefined>): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) search.set(key, String(value));
    }
    const text = search.toString();
    return text === '' ? path : `${path}?${text}`;
  }

  static async request<T>(
    fetch: typeof globalThis.fetch,
    url: string,
    schema: { parse(data: unknown): T },
    init?: RequestInit,
    expectedStatus?: number
  ): Promise<T> {
    const body = await HttpClient.send(fetch, url, init, expectedStatus);
    if (body === null) throw new Error('Request failed with status 404');
    return schema.parse(body);
  }

  static async find<T>(
    fetch: typeof globalThis.fetch,
    url: string,
    schema: { parse(data: unknown): T },
    init?: RequestInit
  ) {
    const body = await HttpClient.send(fetch, url, init);
    return body === null ? null : schema.parse(body);
  }

  private static async send(
    fetch: typeof globalThis.fetch,
    url: string,
    init?: RequestInit,
    expectedStatus?: number
  ): Promise<unknown> {
    const response = await fetch(url, init);
    if (response.status === 404) return null;
    if (expectedStatus === undefined ? !response.ok : response.status !== expectedStatus)
      throw new Error(`Request failed with status ${String(response.status)}`);
    return await response.json();
  }
}
