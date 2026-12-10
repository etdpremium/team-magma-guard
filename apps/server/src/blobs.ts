/**
 * Blob storage abstraction.
 *  - NodeBlobStore   → filesystem under data/ (served from /blobs/:key)
 *  - R2BlobStore     → Cloudflare R2 bucket (public URL via env)
 */

export interface BlobStore {
  put(key: string, data: Uint8Array, contentType: string): Promise<string>; // returns public url
  get(key: string): Promise<Uint8Array | null>;
}

export class NodeBlobStore implements BlobStore {
  constructor(
    private readonly dir: string,
    private readonly publicBaseUrl: string,
    private readonly fs: {
      mkdir: (p: string, opts: { recursive: boolean }) => Promise<unknown>;
      writeFile: (p: string, data: Uint8Array) => Promise<unknown>;
      readFile: (p: string) => Promise<Uint8Array>;
    },
  ) {}

  async put(key: string, data: Uint8Array, _contentType: string): Promise<string> {
    const filePath = `${this.dir}/${key}`;
    const slash = filePath.lastIndexOf('/');
    if (slash > this.dir.length) {
      await this.fs.mkdir(filePath.substring(0, slash), { recursive: true });
    } else {
      await this.fs.mkdir(this.dir, { recursive: true });
    }
    await this.fs.writeFile(filePath, data);
    return `${this.publicBaseUrl}/blobs/${key}`;
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      return await this.fs.readFile(`${this.dir}/${key}`);
    } catch {
      return null;
    }
  }
}

// Minimal structural typing for the R2 binding.
interface R2ObjectBody {
  arrayBuffer(): Promise<ArrayBuffer>;
}
interface R2Bucket {
  put(key: string, body: ReadableStream | ArrayBuffer | Uint8Array, opts?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
}

export class R2BlobStore implements BlobStore {
  constructor(
    private readonly bucket: R2Bucket,
    private readonly publicUrl: string, // e.g. https://pub-xxx.r2.dev or custom domain
  ) {}

  async put(key: string, data: Uint8Array, contentType: string): Promise<string> {
    await this.bucket.put(key, data, { httpMetadata: { contentType } });
    return `${this.publicUrl}/${key}`;
  }

  async get(key: string): Promise<Uint8Array | null> {
    const obj = await this.bucket.get(key);
    if (!obj) return null;
    return new Uint8Array(await obj.arrayBuffer());
  }
}
