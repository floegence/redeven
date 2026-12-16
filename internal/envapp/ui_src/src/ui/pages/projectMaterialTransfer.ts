import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { fetchSessionHTTP, fetchSessionJSON } from '../services/sessionHTTP';
import type { ProjectMaterial } from './ProjectMaterials';

const chunkSize = 2 * 1024 * 1024;

export class MaterialTransfer {
  private readonly url: string;
  private readonly headers: Record<string,string>;
  private manifest?: string;

  constructor(project: string, readonly file: File, readonly name: string, private readonly revision: number) {
    this.url = `/_redeven_proxy/api/projects/${project}/uploads/${crypto.randomUUID()}`;
    this.headers = {'X-Redeven-Project-ID':project};
  }

  get confirming() { return !!this.manifest; }

  async send(signal: AbortSignal, progress: (offset:number) => void) {
    if (!this.manifest) {
      const hash = sha256.create();
      let offset = 0;
      do {
        signal.throwIfAborted();
        const data = await this.file.slice(offset,offset+chunkSize).arrayBuffer();
        signal.throwIfAborted();
        if (data.byteLength !== Math.min(chunkSize,this.file.size-offset)) throw new Error('File changed');
        hash.update(new Uint8Array(data));
        const result = await fetchSessionJSON<{offset:number}>(`${this.url}/${offset}`,{
          method:'PUT', signal, body:data,
          headers:{...this.headers,'Content-Type':'application/octet-stream'},
        });
        offset += data.byteLength;
        if (result.offset !== offset) throw new Error('Unexpected upload offset');
        progress(offset);
      } while (offset < this.file.size);
      signal.throwIfAborted();
      this.manifest = JSON.stringify({name:this.name, revision:this.revision, size:this.file.size, sha256:bytesToHex(hash.digest())});
    }
    const confirmation = await fetchSessionJSON<{offset:number}>(this.url,{
      method:'POST',headers:this.headers,signal:AbortSignal.any([signal,AbortSignal.timeout(120000)]),body:this.manifest,
    });
    if (confirmation.offset !== this.file.size) throw new Error('Unexpected upload confirmation');
  }

  async discard() {
    await fetchSessionHTTP(this.url,{method:'DELETE',headers:this.headers,signal:AbortSignal.timeout(5000)}).catch(() => undefined);
  }
}

export async function downloadMaterial(project: string, item: ProjectMaterial, signal: AbortSignal) {
  const path = `/_redeven_proxy/api/projects/${project}/materials/${item.id}`;
  const parts: Blob[] = [];
  const hash = sha256.create();
  const ranged = item.size > chunkSize;
  let offset = 0;
  do {
    const end = Math.min(offset + chunkSize, item.size);
    const result = await fetchSessionHTTP(path,{signal, headers:ranged ? {Range:`bytes=${offset}-${end-1}`} : {}});
    if (result.status !== (ranged ? 206 : 200)) throw new Error('Material unavailable');
    const chunk = await result.blob();
    if (chunk.size !== end-offset) throw new Error('Incomplete material');
    hash.update(new Uint8Array(await chunk.arrayBuffer()));
    parts.push(chunk);
    offset = end;
  } while (offset < item.size);
  if (!item.sha256 || bytesToHex(hash.digest()) !== item.sha256) throw new Error('Material checksum mismatch');
  return new Blob(parts,{type:'application/octet-stream'});
}
