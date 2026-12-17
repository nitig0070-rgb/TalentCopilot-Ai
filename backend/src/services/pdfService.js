import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env.js';

const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse/lib/pdf-parse.js');

const PDF_MAGIC_HEADER = '%PDF-';

export function computeSha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function validatePdfBuffer(buffer, originalName = '', maxBytes = env.maxFileSizeBytes) {
  if (!buffer || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }
  if (buffer.length > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    throw new Error(`File exceeds maximum allowed size of ${maxMb} MB.`);
  }
  const ext = path.extname(originalName).toLowerCase();
  if (ext && ext !== '.pdf') {
    throw new Error('Invalid file extension. Only PDF resumes are accepted.');
  }
  const header = buffer.subarray(0, 5).toString('ascii');
  if (header !== PDF_MAGIC_HEADER) {
    throw new Error('Invalid PDF signature. File contents do not start with %PDF-.');
  }
}

export async function extractTextFromPdfBuffer(buffer) {
  let parsed;
  try {
    // Copy into an isolated Uint8Array (byteOffset === 0) so pdf.js does not read Node's Buffer slab pool
    const isolatedBytes = Uint8Array.from(buffer);
    parsed = await pdfParse(isolatedBytes);
  } catch (err) {
    throw new Error(`Failed to parse PDF document: ${err.message}`);
  }

  const text = (parsed?.text || '').replace(/\u0000/g, '').trim();
  if (!text || text.length < 20) {
    throw new Error('PDF appears empty or contains only scanned images without extractable text.');
  }
  return {
    text,
    numPages: parsed.numpages || 1,
  };
}

export function saveSecurePdf(buffer, uploadDir = env.uploadDir) {
  fs.mkdirSync(uploadDir, { recursive: true });
  const safeFilename = `${uuidv4()}.pdf`;
  const targetPath = path.join(uploadDir, safeFilename);
  fs.writeFileSync(targetPath, buffer, { mode: 0o600 });
  return {
    safeFilename,
    storedPath: safeFilename,
    absolutePath: targetPath,
  };
}

export function resolveStoredPdfPath(storedPath, uploadDir = env.uploadDir) {
  if (!storedPath) return null;
  const base = path.basename(storedPath);
  const resolved = path.resolve(uploadDir, base);
  const resolvedRoot = path.resolve(uploadDir);
  if (!resolved.startsWith(resolvedRoot + path.sep)) {
    throw new Error('Invalid resume storage path.');
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}
