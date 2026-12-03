import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  detectSourceTypeFromFilename,
  extractDocxText,
  extractPptxSlidesText,
  formatFriendlySourceError,
  parseDataUrlPayload,
  safeReadApiJson,
  SOURCE_FILE_ACCEPT,
} from './fileParser.ts';

test('SOURCE_FILE_ACCEPT includes MIME types and extensions for mobile pickers', () => {
  assert.ok(SOURCE_FILE_ACCEPT.includes('application/pdf'));
  assert.ok(SOURCE_FILE_ACCEPT.includes('image/*'));
  assert.ok(SOURCE_FILE_ACCEPT.includes('audio/*'));
  assert.ok(SOURCE_FILE_ACCEPT.includes('.docx'));
  assert.ok(SOURCE_FILE_ACCEPT.includes('.heic'));
});

test('detectSourceTypeFromFilename uses filename and falls back to MIME type', () => {
  assert.equal(detectSourceTypeFromFilename('apostila.pdf'), 'pdf');
  assert.equal(detectSourceTypeFromFilename('documento', 'application/pdf'), 'pdf');
  assert.equal(detectSourceTypeFromFilename('lamina.heic'), 'image');
  assert.equal(detectSourceTypeFromFilename('camera-blob', 'image/jpeg'), 'image');
  assert.equal(detectSourceTypeFromFilename('aula', 'audio/mp4'), 'audio');
  assert.equal(detectSourceTypeFromFilename('slides.pptx'), 'slides');
  assert.equal(detectSourceTypeFromFilename('resumo.docx'), 'text');
});

test('extractDocxText parses Word document XML paragraphs cleanly', async () => {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>Histologia</w:t><w:tab/><w:t>Epitelial</w:t></w:r></w:p>
        <w:p><w:r><w:t>Células &amp; lâminas basais.</w:t></w:r></w:p>
      </w:body>
    </w:document>`
  );
  const buf = await zip.generateAsync({ type: 'arraybuffer' });
  const text = await extractDocxText(buf);
  assert.equal(text, 'Histologia Epitelial\n\nCélulas & lâminas basais.');
});

test('extractPptxSlidesText parses slides in order', async () => {
  const zip = new JSZip();
  zip.file('ppt/slides/slide2.xml', '<p:sld><a:t>Mitose</a:t></p:sld>');
  zip.file('ppt/slides/slide1.xml', '<p:sld><a:t>Ciclo Celular</a:t></p:sld>');
  const buf = await zip.generateAsync({ type: 'arraybuffer' });
  const text = await extractPptxSlidesText(buf);
  assert.equal(text, 'Slide 1: Ciclo Celular\n\nSlide 2: Mitose');
});

test('safeReadApiJson translates 413 HTML proxy responses cleanly', async () => {
  const res = new Response('<html><body>413 Request Entity Too Large</body></html>', {
    status: 413,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(() => safeReadApiJson(res, 'Fallback'), /32 MB/i);
});

test('formatFriendlySourceError translates Firestore JSON error strings', () => {
  const firestoreJson = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    operationType: 'create',
    path: 'users/123/notebooks/nb/sources/src',
  });
  const friendly = formatFriendlySourceError(new Error(firestoreJson));
  assert.match(friendly, /permissão/i);
  assert.ok(!friendly.includes('operationType'));
});

test('parseDataUrlPayload splits mimeType and base64 payload', () => {
  const parsed = parseDataUrlPayload('data:image/jpeg;base64,/9j/4AAQ=');
  assert.deepEqual(parsed, { mimeType: 'image/jpeg', base64Data: '/9j/4AAQ=' });
});
