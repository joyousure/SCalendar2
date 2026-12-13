/**
 * Android 9–15 WebView & Desktop Safe UTF-8 Chunked Base64 JSON Backup Helper.
 * Strictly avoids direct `btoa(str)` and spread `String.fromCharCode(...bytes)`.
 */

export const SAFE_DATA_URI_MAX_BYTES = Math.floor(1.8 * 1024 * 1024); // 1.8 MB

export function formatBackupDateTag(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

export function buildCalendarBackupFilename(date = new Date()): string {
  return `calendar_backup_${formatBackupDateTag(date)}.json`;
}

/**
 * Encodes any Unicode / Chinese JSON string to Base64 via TextEncoder and 8192-byte chunking.
 */
export function encodeUtf8ToBase64Chunked(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const CHUNK_SIZE = 8192;
  const binaryParts: string[] = [];

  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const slice = bytes.subarray(offset, Math.min(offset + CHUNK_SIZE, bytes.length));
    let chunk = '';
    for (let i = 0; i < slice.length; i += 1) {
      chunk += String.fromCharCode(slice[i]);
    }
    binaryParts.push(chunk);
  }

  return btoa(binaryParts.join(''));
}

export async function copyTextToClipboardSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }

  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(ta);
      if (copied) return true;
    } catch {}
  }

  return false;
}

export interface SafeJsonBackupExportResult {
  ok: boolean;
  method: 'download' | 'clipboard' | 'failed';
  filename: string;
  dataUriBytes: number;
  message: string;
}

/**
 * Exports JSON text using UTF-8 8192-byte chunked Base64 Data URI.
 * - <= 1.8 MB: triggers `<a download="calendar_backup_YYYYMMDD.json">` native download.
 * - > 1.8 MB: degrades automatically to clipboard copy and prompts user to paste/save manually.
 */
export async function exportJsonBackupSafe(
  jsonText: string,
  filename: string = buildCalendarBackupFilename()
): Promise<SafeJsonBackupExportResult> {
  try {
    const b64 = encodeUtf8ToBase64Chunked(jsonText);
    const dataUri = `data:application/json;base64,${b64}`;
    const dataUriBytes = dataUri.length;

    if (dataUriBytes <= SAFE_DATA_URI_MAX_BYTES && typeof document !== 'undefined') {
      const a = document.createElement('a');
      a.href = dataUri;
      a.download = filename;
      a.rel = 'noopener noreferrer';
      a.style.position = 'fixed';
      a.style.left = '-9999px';
      a.style.opacity = '0';
      a.style.pointerEvents = 'none';
      document.body.appendChild(a);
      a.click();
      window.setTimeout(() => {
        try {
          document.body.removeChild(a);
        } catch {}
      }, 2000);

      return {
        ok: true,
        method: 'download',
        filename,
        dataUriBytes,
        message: `已触发下载 ${filename}（可至系统 Download 目录查看）`,
      };
    }

    const copied = await copyTextToClipboardSafe(jsonText);
    if (copied) {
      return {
        ok: true,
        method: 'clipboard',
        filename,
        dataUriBytes,
        message: '备份体积超过 1.8MB，已自动复制完整 JSON 到剪贴板，请手动粘贴保存',
      };
    }

    return {
      ok: false,
      method: 'failed',
      filename,
      dataUriBytes,
      message: '备份体积超过 1.8MB 且剪贴板受限，请在下方文本框全选手动复制保存',
    };
  } catch (err) {
    const copied = await copyTextToClipboardSafe(jsonText);
    if (copied) {
      return {
        ok: true,
        method: 'clipboard',
        filename,
        dataUriBytes: jsonText.length,
        message: '已自动将完整备份 JSON 复制至剪贴板，请手动粘贴保存',
      };
    }
    return {
      ok: false,
      method: 'failed',
      filename,
      dataUriBytes: 0,
      message: err instanceof Error ? err.message : '导出备份失败，请手动复制 JSON',
    };
  }
}

/**
 * Picks a local .json backup file via `<input type="file" accept=".json,application/json">`.
 */
export function pickJsonFileText(): Promise<{ name: string; text: string } | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(null);
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.opacity = '0';
    input.style.pointerEvents = 'none';
    document.body.appendChild(input);

    let settled = false;
    const finish = (val: { name: string; text: string } | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', handleWindowFocus, true);
      window.setTimeout(() => {
        try {
          document.body.removeChild(input);
        } catch {}
      }, 200);
      resolve(val);
    };

    const handleWindowFocus = () => {
      window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish(null);
        }
      }, 400);
    };

    input.addEventListener(
      'change',
      async () => {
        const file = input.files?.[0];
        if (!file) {
          finish(null);
          return;
        }
        try {
          const text = await file.text();
          finish({ name: file.name, text });
        } catch {
          finish(null);
        }
      },
      { once: true }
    );

    input.addEventListener('cancel', () => finish(null), { once: true });
    window.addEventListener('focus', handleWindowFocus, true);
    input.click();
  });
}
