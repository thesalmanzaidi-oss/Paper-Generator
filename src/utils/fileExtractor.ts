import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import type { SheetPageImage, SourceFileType, UploadedTextFile } from '../types/paper';
import { extractPdfTextWithGeminiVision } from '../services/geminiService';

pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;

const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
const DIRECT_VISION_MAX_BYTES = 12 * 1024 * 1024;
const MAX_VISION_RENDER_PAGES = 15;

function normalizeExtractedText(raw: string): string {
  // Strip UTF-8 BOM and normalize Arabic Presentation Forms-A/B back to standard Urdu/Arabic Unicode
  // so RTL ligatures render cleanly and text remains accurate for exam generation.
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/[\uFB50-\uFDFF\uFE70-\uFEFF]/g, (ch) => ch.normalize('NFKC'))
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectFileType(file: File): SourceFileType {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.txt') || file.type === 'text/plain') {
    return 'TXT';
  }
  if (
    lower.endsWith('.docx') ||
    file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'DOCX';
  }
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    return 'PDF';
  }
  if (lower.endsWith('.doc') || file.type === 'application/msword') {
    throw new Error(
      `"${file.name}" uses the legacy .doc format, which cannot be read in the browser. Please save it as .docx or .pdf and upload again.`
    );
  }
  throw new Error(
    `"${file.name}" is an unsupported file type. Please upload .txt, .docx (Word), or .pdf files.`
  );
}

async function extractTxt(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const decoded = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  const cleaned = normalizeExtractedText(decoded);
  if (!cleaned) {
    throw new Error(`"${file.name}" is empty or contains only blank spaces.`);
  }
  return cleaned;
}

async function extractDocx(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const header = new Uint8Array(buffer.slice(0, 4));

  // Encrypted Office OpenXML files use OLE2 compound binary signature (D0 CF 11 E0)
  if (
    header.length >= 4 &&
    header[0] === 0xd0 &&
    header[1] === 0xcf &&
    header[2] === 0x11 &&
    header[3] === 0xe0
  ) {
    throw new Error(
      `"${file.name}" appears to be password-protected or encrypted. Please remove the password and re-upload.`
    );
  }

  // Valid .docx files are ZIP archives starting with PK (0x50 0x4B)
  if (header.length < 2 || header[0] !== 0x50 || header[1] !== 0x4b) {
    throw new Error(
      `"${file.name}" appears to be corrupted or is not a valid Word (.docx) document.`
    );
  }

  try {
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    const cleaned = normalizeExtractedText(result.value || '');
    if (!cleaned) {
      throw new Error(
        `"${file.name}" contains no readable text (it may only contain images or blank pages).`
      );
    }
    return cleaned;
  } catch (err) {
    if (err instanceof Error && err.message.includes(file.name)) {
      throw err;
    }
    throw new Error(
      `Could not read "${file.name}". The Word document may be corrupted.`
    );
  }
}

export async function extractDocxRawText(file: File): Promise<string> {
  if (file.size === 0) {
    throw new Error(`"${file.name}" is empty (0 bytes).`);
  }
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.docx')) {
    throw new Error(`Please upload a Word (.docx) file for pattern learning.`);
  }
  return extractDocx(file);
}

interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
  transform?: number[];
}

async function extractPdf(
  file: File
): Promise<{ text: string; pageCount: number; isScanned: boolean }> {
  const buffer = await file.arrayBuffer();
  const data = new Uint8Array(buffer);

  let pdfDoc: pdfjsLib.PDFDocumentProxy;
  try {
    const loadingTask = pdfjsLib.getDocument({ data });
    pdfDoc = await loadingTask.promise;
  } catch (err) {
    const pdfErr = err as { name?: string; message?: string; code?: number };
    const msg = (pdfErr?.message || '').toLowerCase();
    if (
      pdfErr?.name === 'PasswordException' ||
      msg.includes('password') ||
      pdfErr?.code === 1 ||
      pdfErr?.code === 2
    ) {
      throw new Error(
        `"${file.name}" is password-protected. Please unlock the PDF before uploading.`
      );
    }
    throw new Error(
      `"${file.name}" appears to be corrupted or is not a valid PDF file.`
    );
  }

  const pageCount = pdfDoc.numPages;
  if (pageCount === 0) {
    throw new Error(`"${file.name}" contains 0 pages.`);
  }

  const pageTexts: string[] = [];

  try {
    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const lines: string[] = [];
      let currentLine = '';
      let lastY: number | null = null;

      for (const rawItem of textContent.items) {
        const item = rawItem as PdfTextItem;
        const str = item.str ?? '';
        const y = Array.isArray(item.transform) ? item.transform[5] : null;

        if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) {
          if (currentLine.trim()) {
            lines.push(currentLine.trim());
          }
          currentLine = '';
        }

        if (str) {
          if (
            currentLine &&
            !currentLine.endsWith(' ') &&
            !str.startsWith(' ')
          ) {
            currentLine += ' ';
          }
          currentLine += str;
        }

        if (item.hasEOL) {
          if (currentLine.trim()) {
            lines.push(currentLine.trim());
          }
          currentLine = '';
        }

        if (y !== null) {
          lastY = y;
        }
      }

      if (currentLine.trim()) {
        lines.push(currentLine.trim());
      }

      const pageText = lines.join('\n').trim();
      if (pageText) {
        pageTexts.push(pageText);
      }
    }
  } finally {
    await pdfDoc.cleanup();
  }

  const combined = normalizeExtractedText(pageTexts.join('\n\n'));
  const meaningfulChars = combined.replace(/[\s\d.,\-_/\\|()[\]]/g, '').length;

  return {
    text: combined,
    pageCount,
    isScanned: combined.length === 0 || meaningfulChars < 10,
  };
}

export async function extractFileEntry(file: File): Promise<UploadedTextFile> {
  if (file.size === 0) {
    throw new Error(`"${file.name}" is empty (0 bytes). Please upload a non-empty file.`);
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(
      `"${file.name}" is larger than 25 MB. Please split large textbooks into smaller chapters.`
    );
  }

  const fileType = detectFileType(file);
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  if (fileType === 'TXT') {
    const content = await extractTxt(file);
    return {
      id,
      name: file.name,
      fileType,
      size: file.size,
      content,
      status: 'ready',
    };
  }

  if (fileType === 'DOCX') {
    const content = await extractDocx(file);
    return {
      id,
      name: file.name,
      fileType,
      size: file.size,
      content,
      status: 'ready',
    };
  }

  // PDF extraction
  const pdfResult = await extractPdf(file);
  if (pdfResult.isScanned) {
    return {
      id,
      name: file.name,
      fileType: 'PDF',
      size: file.size,
      content: '',
      pageCount: pdfResult.pageCount,
      status: 'scanned',
      statusMessage:
        'This PDF appears to be scanned or image-based (no selectable text was found).',
      rawFile: file,
    };
  }

  return {
    id,
    name: file.name,
    fileType: 'PDF',
    size: file.size,
    content: pdfResult.text,
    pageCount: pdfResult.pageCount,
    status: 'ready',
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function renderPdfPagesAsImages(
  file: File
): Promise<Array<{ mimeType: string; base64Data: string }>> {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdfDoc = await pdfjsLib.getDocument({ data }).promise;
  const images: Array<{ mimeType: string; base64Data: string }> = [];
  const limit = Math.min(pdfDoc.numPages, MAX_VISION_RENDER_PAGES);

  try {
    for (let pageNum = 1; pageNum <= limit; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const base64Data = dataUrl.split(',')[1] || '';
      if (base64Data) {
        images.push({ mimeType: 'image/jpeg', base64Data });
      }
    }
  } finally {
    await pdfDoc.cleanup();
  }

  return images;
}

export async function extractScannedPdfWithVision(file: File): Promise<string> {
  if (file.size <= DIRECT_VISION_MAX_BYTES) {
    const buffer = await file.arrayBuffer();
    const extracted = await extractPdfTextWithGeminiVision({
      fileName: file.name,
      mimeType: 'application/pdf',
      base64Data: arrayBufferToBase64(buffer),
    });
    return normalizeExtractedText(extracted);
  }

  const images = await renderPdfPagesAsImages(file);
  if (images.length === 0) {
    throw new Error(`Could not render pages from "${file.name}" for Gemini Vision.`);
  }

  const extracted = await extractPdfTextWithGeminiVision({
    fileName: file.name,
    images,
  });
  return normalizeExtractedText(extracted);
}

async function compressImageFileToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(`Could not load image "${file.name}".`));
      img.src = objectUrl;
    });

    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize image canvas.');
    }
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function convertSheetFilesToImages(
  fileList: FileList | File[]
): Promise<SheetPageImage[]> {
  const files = Array.from(fileList);
  const pages: SheetPageImage[] = [];

  for (const file of files) {
    if (file.size === 0) {
      throw new Error(`"${file.name}" is empty (0 bytes).`);
    }

    const lower = file.name.toLowerCase();
    const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';
    const isImage =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(lower);

    if (isImage) {
      const dataUrl = await compressImageFileToDataUrl(file);
      pages.push({
        id: `page-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        label: file.name,
        dataUrl,
        mimeType: 'image/jpeg',
      });
    } else if (isPdf) {
      const buffer = await file.arrayBuffer();
      const data = new Uint8Array(buffer);
      let pdfDoc: pdfjsLib.PDFDocumentProxy;
      try {
        pdfDoc = await pdfjsLib.getDocument({ data }).promise;
      } catch (err) {
        const pdfErr = err as { name?: string; message?: string; code?: number };
        if (
          pdfErr?.name === 'PasswordException' ||
          (pdfErr?.message || '').toLowerCase().includes('password')
        ) {
          throw new Error(`"${file.name}" is password-protected. Please unlock it first.`);
        }
        throw new Error(`"${file.name}" appears to be corrupted or is not a valid PDF.`);
      }

      try {
        const limit = Math.min(pdfDoc.numPages, MAX_VISION_RENDER_PAGES);
        for (let pageNum = 1; pageNum <= limit; pageNum++) {
          const page = await pdfDoc.getPage(pageNum);
          const viewport = page.getViewport({ scale: 1.5 });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          pages.push({
            id: `page-${Date.now()}-${pageNum}-${Math.random().toString(36).slice(2, 6)}`,
            label: `${file.name} (Page ${pageNum})`,
            dataUrl,
            mimeType: 'image/jpeg',
          });
        }
      } finally {
        await pdfDoc.cleanup();
      }
    } else {
      throw new Error(
        `"${file.name}" is not supported here. Please upload JPG, PNG, WebP images or PDF files.`
      );
    }
  }

  return pages;
}

