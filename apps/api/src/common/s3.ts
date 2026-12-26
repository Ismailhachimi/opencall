import { createHash } from 'node:crypto';
import { createReadStream, openAsBlob } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { AwsClient } from 'aws4fetch';

export interface S3Options {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** The three requests we need from an S3-compatible storage. Why not the AWS SDK: docs/decisions/0013-storage.md */
export class S3 {
  private readonly client: AwsClient;

  constructor(private readonly options: S3Options) {
    const { accessKeyId, secretAccessKey, region } = options;
    // No retries here: what fails is tried again later, by RecordingMover.
    this.client = new AwsClient({ accessKeyId, secretAccessKey, region, service: 's3', retries: 0 });
  }

  async put(key: string, path: string, signal?: AbortSignal): Promise<void> {
    // The storage refuses the file if what it received does not match.
    const hash = createHash('sha256');
    await pipeline(createReadStream(path), hash);
    const limit = AbortSignal.timeout(30 * 60_000);
    const response = await this.client.fetch(this.url(key), {
      method: 'PUT',
      body: await openAsBlob(path),
      headers: { 'X-Amz-Content-Sha256': hash.digest('hex'), 'Content-Type': 'audio/mpeg' },
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    await this.expect(response, [200]);
  }

  /** Answers 200, 206, 404 or 416, like the storage. Anything else is an error. */
  async get(key: string, range?: string): Promise<Response> {
    // Only for the headers: a long recording may take its time.
    const slow = new AbortController();
    const timer = setTimeout(() => slow.abort(new Error('No answer in 15 seconds')), 15_000);
    try {
      const response = await this.client.fetch(this.url(key), {
        headers: range ? { Range: range } : {},
        signal: slow.signal,
      });
      if (![200, 206].includes(response.status)) await this.expect(response, [404, 416]);
      return response;
    } finally {
      clearTimeout(timer);
    }
  }

  async delete(key: string): Promise<void> {
    const signal = AbortSignal.timeout(15_000);
    await this.expect(await this.client.fetch(this.url(key), { method: 'DELETE', signal }), [200, 204, 404]);
  }

  /** Whether the bucket keeps a hidden copy of what we delete. */
  async keepsVersions(): Promise<boolean> {
    const signal = AbortSignal.timeout(15_000);
    const response = await this.client.fetch(`${this.url('').slice(0, -1)}?versioning`, { signal });
    return /<Status>Enabled</.test(await this.expect(response, [200]));
  }

  /** The bucket goes in the path and not in the host name: every provider we know accepts it, Garage included. */
  private url(key: string) {
    const { endpoint, bucket } = this.options;
    return `${endpoint}/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
  }

  /** Reads the answer whole, so that the connection can serve again. */
  private async expect(response: Response, statuses: number[]): Promise<string> {
    const body = await response.text();
    if (statuses.includes(response.status)) return body;
    const code = /<Code>(\w+)<\/Code>/.exec(body)?.[1] ?? '';
    throw new Error(`The storage answered ${response.status} ${code}`.trim());
  }
}
