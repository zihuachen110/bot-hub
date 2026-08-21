/**
 * 轻量 multipart/form-data 解析（二进制安全），供知识库上传使用。
 */

const DEFAULT_MAX = 12 * 1024 * 1024;

export function readRequestBody(req, maxBytes = DEFAULT_MAX) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) {
        const err = new Error(`上传超过 ${Math.round(maxBytes / 1024 / 1024)}MB 限制`);
        err.code = 'LIMIT';
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/**
 * @returns {{ fields: Record<string, string>, files: Array<{ fieldName: string, filename: string, mime: string, buffer: Buffer }> }}
 */
export function parseMultipart(buffer, contentType) {
  const m = String(contentType || '').match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!m) throw new Error('无效的 multipart 请求（缺少 boundary）');
  const boundary = (m[1] || m[2]).trim();
  const sep = Buffer.from(`--${boundary}`);
  const parts = [];
  let offset = 0;
  while (offset < buffer.length) {
    const idx = buffer.indexOf(sep, offset);
    if (idx < 0) break;
    if (offset > 0 && idx > offset) {
      parts.push(buffer.subarray(offset, idx));
    }
    offset = idx + sep.length;
    if (buffer[offset] === 0x2d && buffer[offset + 1] === 0x2d) break;
    if (buffer[offset] === 0x0d) offset += 1;
    if (buffer[offset] === 0x0a) offset += 1;
  }

  const fields = {};
  const files = [];

  for (const part of parts) {
    const splitAt = indexOfDoubleCrlf(part);
    if (splitAt < 0) continue;
    const header = part.subarray(0, splitAt).toString('utf8');
    let body = part.subarray(splitAt + 4);
    if (body.length >= 2 && body[body.length - 2] === 0x0d && body[body.length - 1] === 0x0a) {
      body = body.subarray(0, body.length - 2);
    }
    const name = matchHeader(header, /name="([^"]+)"/i);
    if (!name) continue;
    const filename = matchHeader(header, /filename="([^"]*)"/i);
    const mime = matchHeader(header, /content-type:\s*([^\r\n]+)/i) || '';
    if (filename != null && filename !== '') {
      files.push({
        fieldName: name,
        filename: filename.replace(/\\"/g, '"'),
        mime: mime.trim(),
        buffer: Buffer.from(body),
      });
    } else {
      fields[name] = body.toString('utf8');
    }
  }

  return { fields, files };
}

function matchHeader(header, re) {
  const m = header.match(re);
  return m ? m[1] : null;
}

function indexOfDoubleCrlf(buf) {
  for (let i = 0; i < buf.length - 3; i++) {
    if (buf[i] === 0x0d && buf[i + 1] === 0x0a && buf[i + 2] === 0x0d && buf[i + 3] === 0x0a) {
      return i;
    }
  }
  return -1;
}
