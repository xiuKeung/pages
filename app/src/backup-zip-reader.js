import { ZipReader, BlobReader, BlobWriter, TextWriter, Data64URIWriter } from '@zip.js/zip.js';

// BlobReader 只读取 ZIP 目录和当前条目的片段，绝不将整包转成 ArrayBuffer/Base64。
export async function openBackupArchive(file) {
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false, checkSignature: true });
  try {
    const entries = new Map();
    for (const entry of await reader.getEntries()) {
      if (entry.directory) continue;
      if (entries.has(entry.filename)) throw new Error('备份存在重复文件名');
      entries.set(entry.filename, entry);
    }
    return {
      file(name) {
        const entry = entries.get(name);
        if (!entry) return null;
        return {
          async async(type) {
            if (type === 'text') {
              if (entry.uncompressedSize > 8 * 1024 * 1024) throw new Error('备份元数据过大');
              return entry.getData(new TextWriter());
            }
            if (type === 'blob') return entry.getData(new BlobWriter('image/jpeg'));
            if (type === 'base64') {
              const uri = await entry.getData(new Data64URIWriter('application/octet-stream'));
              return uri.slice(uri.indexOf(',') + 1);
            }
            throw new Error('不支持的备份读取方式');
          }
        };
      },
      close: () => reader.close()
    };
  } catch (error) {
    await reader.close();
    throw error;
  }
}
