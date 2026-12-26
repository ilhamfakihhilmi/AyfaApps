const SHARE_CACHE = 'ayfa-share-target-v1';

/**
 * Mengambil dan membersihkan gambar/teks yang dibagikan dari aplikasi lain (Android Web Share Target).
 * Mengembalikan { file, title, text, url } atau null bila tidak ada data share baru.
 */
export async function consumeSharedReceipt() {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(SHARE_CACHE);
    const metaRes = await cache.match('/__shared_meta__');
    const fileRes = await cache.match('/__shared_receipt__');

    if (!metaRes && !fileRes) return null;

    let meta = { title: '', text: '', url: '', fileName: 'bukti-transfer.jpg' };
    if (metaRes) {
      meta = { ...meta, ...(await metaRes.json().catch(() => ({}))) };
    }

    let file = null;
    if (fileRes) {
      const blob = await fileRes.blob();
      const rawName = fileRes.headers.get('X-Filename');
      const fileName = rawName ? decodeURIComponent(rawName) : meta.fileName || 'bukti-transfer.jpg';
      file = new File([blob], fileName, { type: blob.type || fileRes.headers.get('Content-Type') || 'image/jpeg' });
    }

    await cache.delete('/__shared_meta__');
    await cache.delete('/__shared_receipt__');

    return {
      file,
      title: meta.title || '',
      text: meta.text || '',
      url: meta.url || '',
    };
  } catch {
    return null;
  }
}

/**
 * Membaca teks dari gambar bukti transfer / struk secara lokal di browser memakai Tesseract.js.
 */
export async function extractTextWithOCR(file, onProgress) {
  if (!file) return '';
  const { createWorker } = await import('tesseract.js');
  let worker = null;
  try {
    worker = await createWorker('ind+eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number' && onProgress) {
          onProgress(Math.round(m.progress * 100));
        }
      },
    });
    const { data } = await worker.recognize(file);
    return (data?.text || '').trim();
  } finally {
    if (worker) {
      await worker.terminate().catch(() => {});
    }
  }
}
