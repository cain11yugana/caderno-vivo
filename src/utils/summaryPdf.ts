import { jsPDF } from 'jspdf';
import type { StudyNotebook, StudySource } from '../types/study';
import { normalizeMarkdownBlock } from './studyAnalytics';

export type PdfBlockKind =
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'numbered'
  | 'paragraph'
  | 'feynman'
  | 'takeaway';

export interface PdfContentBlock {
  kind: PdfBlockKind;
  text: string;
  prefix?: string;
}

export function buildSummaryPdfFilename(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `resumo-${slug || 'caderno-vivo'}.pdf`;
}

export function sanitizeForPdfFont(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

export function buildSummaryPdfBlocks(notebook: StudyNotebook): PdfContentBlock[] {
  const blocks: PdfContentBlock[] = [];
  const summaryRaw = normalizeMarkdownBlock(notebook.summaryMarkdown || '');

  if (summaryRaw) {
    for (const rawLine of summaryRaw.split('\n')) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;

      if (trimmed.startsWith('## ')) {
        blocks.push({
          kind: 'h2',
          text: sanitizeForPdfFont(trimmed.slice(3)),
        });
      } else if (trimmed.startsWith('### ')) {
        blocks.push({
          kind: 'h3',
          text: sanitizeForPdfFont(trimmed.slice(4)),
        });
      } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        blocks.push({
          kind: 'bullet',
          prefix: '•',
          text: sanitizeForPdfFont(trimmed.slice(2)),
        });
      } else {
        const numMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
        if (numMatch) {
          blocks.push({
            kind: 'numbered',
            prefix: numMatch[1],
            text: sanitizeForPdfFont(numMatch[2]),
          });
        } else {
          blocks.push({
            kind: 'paragraph',
            text: sanitizeForPdfFont(trimmed),
          });
        }
      }
    }
  }

  if (notebook.feynmanSummary.trim()) {
    blocks.push({
      kind: 'h2',
      text: 'Explicação Intuitiva (Método Feynman)',
    });
    blocks.push({
      kind: 'feynman',
      text: sanitizeForPdfFont(notebook.feynmanSummary),
    });
  }

  if (notebook.keyTakeaways.length > 0) {
    blocks.push({
      kind: 'h2',
      text: 'Pontos-Chave de Retenção',
    });
    notebook.keyTakeaways.forEach((point, idx) => {
      blocks.push({
        kind: 'takeaway',
        prefix: `${idx + 1}.`,
        text: sanitizeForPdfFont(point),
      });
    });
  }

  return blocks;
}

export interface PdfAttachedImage {
  title: string;
  dataUrl: string;
}

export function generateSummaryPdfBlob(
  notebook: StudyNotebook,
  sources: StudySource[],
  sourceImages: PdfAttachedImage[] = []
): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 48;
  const maxWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 54;

  let y = 52;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > bottomLimit) {
      doc.addPage();
      y = 52;
    }
  };

  // Top Header Banner
  doc.setFillColor(240, 253, 250); // soft teal paper tint
  doc.setDrawColor(153, 246, 228);
  doc.roundedRect(marginX, y - 16, maxWidth, 72, 8, 8, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 118, 110);
  doc.text(
    sanitizeForPdfFont(`CADERNO VIVO  |  MATERIA: ${notebook.subject}`),
    marginX + 14,
    y + 4
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(sanitizeForPdfFont(notebook.title), maxWidth - 28) as string[];
  doc.text(titleLines.slice(0, 2), marginX + 14, y + 26);

  y += 74;

  if (sources.length > 0) {
    const sourceLine = sanitizeForPdfFont(
      `Fontes conectadas (${sources.length}): ${sources.map((s) => s.title).join(', ')}`
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    const wrappedSources = doc.splitTextToSize(sourceLine, maxWidth) as string[];
    ensureSpace(wrappedSources.length * 13 + 8);
    doc.text(wrappedSources, marginX, y);
    y += wrappedSources.length * 13 + 10;
  }

  const blocks = buildSummaryPdfBlocks(notebook);

  if (blocks.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(71, 85, 105);
    doc.text('Nenhum resumo estruturado foi gerado ainda neste caderno.', marginX, y + 10);
  } else {
    for (const block of blocks) {
      if (block.kind === 'h2') {
        ensureSpace(34);
        y += 10;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13.5);
        doc.setTextColor(19, 78, 74);
        const lines = doc.splitTextToSize(block.text, maxWidth) as string[];
        doc.text(lines, marginX, y);
        y += lines.length * 17;
        doc.setDrawColor(203, 213, 225);
        doc.line(marginX, y - 8, pageWidth - marginX, y - 8);
        y += 6;
      } else if (block.kind === 'h3') {
        ensureSpace(26);
        y += 6;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11.5);
        doc.setTextColor(154, 52, 18);
        const lines = doc.splitTextToSize(block.text, maxWidth) as string[];
        doc.text(lines, marginX, y);
        y += lines.length * 15 + 4;
      } else if (block.kind === 'bullet' || block.kind === 'numbered' || block.kind === 'takeaway') {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10.5);
        doc.setTextColor(30, 41, 59);
        const prefix = block.prefix || '•';
        const indent = 18;
        const lines = doc.splitTextToSize(block.text, maxWidth - indent) as string[];
        ensureSpace(lines.length * 14.5 + 6);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(5, 150, 105);
        doc.text(prefix, marginX + 2, y);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(30, 41, 59);
        doc.text(lines, marginX + indent, y);
        y += lines.length * 14.5 + 5;
      } else if (block.kind === 'feynman') {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10.5);
        const lines = doc.splitTextToSize(block.text, maxWidth - 24) as string[];
        const boxHeight = lines.length * 14.5 + 20;
        ensureSpace(boxHeight + 8);
        doc.setFillColor(255, 251, 235);
        doc.setDrawColor(252, 211, 77);
        doc.roundedRect(marginX, y - 10, maxWidth, boxHeight, 6, 6, 'FD');
        doc.setTextColor(51, 65, 85);
        doc.text(lines, marginX + 12, y + 6);
        y += boxHeight + 4;
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10.5);
        doc.setTextColor(51, 65, 85);
        const lines = doc.splitTextToSize(block.text, maxWidth) as string[];
        ensureSpace(lines.length * 14.5 + 6);
        doc.text(lines, marginX, y);
        y += lines.length * 14.5 + 6;
      }
    }
  }

  // Attached Study Images / Board Snapshots
  const validImages = sourceImages.filter((img) => img.dataUrl.startsWith('data:image/'));
  if (validImages.length > 0) {
    ensureSpace(44);
    y += 12;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(19, 78, 74);
    doc.text('Imagens e Esquemas do Material', marginX, y);
    y += 14;

    for (const item of validImages.slice(0, 12)) {
      try {
        const format = item.dataUrl.includes('image/png') ? 'PNG' : 'JPEG';
        const imgHeight = 190;
        const imgWidth = Math.min(maxWidth, 320);
        ensureSpace(imgHeight + 36);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(71, 85, 105);
        doc.text(sanitizeForPdfFont(item.title), marginX, y);
        y += 10;
        doc.addImage(item.dataUrl, format, marginX, y, imgWidth, imgHeight, undefined, 'FAST');
        y += imgHeight + 18;
      } catch {
        // Ignore malformed image data URLs gracefully
      }
    }
  }

  // Footer across all pages
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      sanitizeForPdfFont(`Caderno Vivo · ${notebook.subject}`),
      marginX,
      pageHeight - 24
    );
    doc.text(
      `Página ${page} de ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 24,
      { align: 'right' }
    );
  }

  return doc.output('blob');
}
