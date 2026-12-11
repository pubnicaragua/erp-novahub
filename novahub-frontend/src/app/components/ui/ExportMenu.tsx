import { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Download, FileSpreadsheet, FileText, ReceiptText } from 'lucide-react';
import { Button } from './button';
import { cn } from './utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from './dropdown-menu';
import { PDF_DOWNLOAD_OPTIONS, type PdfPaperFormat } from '../../utils/pdfDownloadFormats';
import { beginPdfBrowserPreview, showPdfBrowserPreviewFailure } from '../../utils/pdfBrowserPreview';
import type { ReportPdfContentMode } from '../../utils/reportPdfTypes';

export interface ExportMenuProps {
  onPdf?: (format: PdfPaperFormat, contentMode?: ReportPdfContentMode) => void | Promise<void>;
  onExcel?: () => void;
  disabled?: boolean;
  className?: string;
  label?: string;
  size?: 'default' | 'sm' | 'lg';
  pdfLabel?: string;
  excelLabel?: string;
  pdfDescription?: string;
  excelDescription?: string;
  showRollFormats?: boolean;
  preopenPdfPreview?: boolean;
  pdfContentModes?: readonly { value: ReportPdfContentMode; label: string }[];
}

/** Menú común para salidas lógicas de una vista. Los botones especializados
 * de tickets/rollos siguen usando su renderer físico separado. */
export function ExportMenu({ onPdf, onExcel, disabled = false, className, label = 'Exportar', size = 'sm', pdfLabel = 'Exportar PDF', excelLabel = 'Exportar Excel', excelDescription = 'Todos los registros filtrados', showRollFormats = true, preopenPdfPreview = true, pdfContentModes }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [menuPage, setMenuPage] = useState<'content' | 'paper'>('content');
  const [selectedContentMode, setSelectedContentMode] = useState<ReportPdfContentMode>();
  const hasPdf = Boolean(onPdf);
  const hasExcel = Boolean(onExcel);
  if (!hasPdf && !hasExcel) return null;

  const exportPdf = (format: PdfPaperFormat, contentMode?: ReportPdfContentMode) => {
    const contentLabel = pdfContentModes?.find((mode) => mode.value === contentMode)?.label;
    const preview = preopenPdfPreview
      ? beginPdfBrowserPreview(contentLabel ? `Reporte PDF · ${contentLabel}` : `Reporte PDF · ${format}`)
      : null;
    const exportTask = onPdf?.(format, contentMode);
    if (pdfContentModes && exportTask) {
      const finishPreview = () => showPdfBrowserPreviewFailure(preview);
      void exportTask.then(finishPreview, finishPreview);
    }
  };

  const standardPaperOptions = (contentMode?: ReportPdfContentMode) => PDF_DOWNLOAD_OPTIONS
    .filter((option) => option.group === 'standard')
    .map((option) => (
      <DropdownMenuItem key={option.value} onClick={() => exportPdf(option.value, contentMode)} className="gap-2.5 rounded-xl py-2">
        <Download className="size-3.5 text-primary" />
        <span className="min-w-0 flex-1 truncate font-medium">{option.name}</span>
        <span className="shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums text-muted-foreground">{option.dimensions}</span>
      </DropdownMenuItem>
    ));

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    setMenuPage('content');
    setSelectedContentMode(undefined);
  };

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size={size} disabled={disabled} className={cn('gap-1.5 rounded-xl', className)} aria-label={`${label} PDF o Excel`}>
          <Download className="size-4 shrink-0 text-primary" />
          <span>{label}</span>
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[min(80vh,34rem)] w-64 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-2xl p-1.5">
        {hasPdf && <>
          <DropdownMenuLabel className="flex items-center gap-1.5 px-2 py-1.5 text-[9px] uppercase tracking-[0.16em] text-popover-foreground/75"><FileText className="size-3.5 text-rose-600" />{pdfLabel}</DropdownMenuLabel>
          {pdfContentModes?.length && menuPage === 'paper' ? <>
            <DropdownMenuItem onSelect={(event) => { event.preventDefault(); setMenuPage('content'); setSelectedContentMode(undefined); }} className="gap-2 rounded-xl py-2">
              <ChevronLeft className="size-4" /> Volver a opciones de PDF
            </DropdownMenuItem>
            <DropdownMenuLabel className="px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider">{pdfContentModes.find((mode) => mode.value === selectedContentMode)?.label} · tamaño</DropdownMenuLabel>
            {standardPaperOptions(selectedContentMode)}
          </> : pdfContentModes?.length ? pdfContentModes.map((mode) => (
            <DropdownMenuItem key={mode.value} onSelect={(event) => { event.preventDefault(); setSelectedContentMode(mode.value); setMenuPage('paper'); }} className="gap-2.5 rounded-xl py-2">
              <span className="min-w-0 flex-1">{mode.label}</span>
              <ChevronRight className="size-4 opacity-60" />
            </DropdownMenuItem>
          )) : standardPaperOptions()}
          {!pdfContentModes?.length && showRollFormats && <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="flex items-center gap-1.5 px-2 py-1.5 text-[9px] uppercase tracking-[0.16em] text-popover-foreground/75"><ReceiptText className="size-3.5" />Rollos / Voucher</DropdownMenuLabel>
            {PDF_DOWNLOAD_OPTIONS.filter((option) => option.group === 'roll').map((option) => (
              <DropdownMenuItem key={option.value} onClick={() => exportPdf(option.value)} className="gap-2.5 rounded-xl py-2">
                <ReceiptText className="size-3.5 text-primary" />
                <span className="min-w-0 flex-1 truncate font-medium">{option.name}</span>
                <span className="shrink-0 whitespace-nowrap text-right text-[11px] tabular-nums text-muted-foreground">{option.dimensions}</span>
              </DropdownMenuItem>
            ))}
          </>}
        </>}
        {hasPdf && hasExcel && <DropdownMenuSeparator />}
        {hasExcel && <DropdownMenuItem onClick={onExcel} className="gap-2 rounded-xl py-2.5">
          <FileSpreadsheet className="size-4 text-primary" />
          <span className="min-w-0 flex-1"><span className="block font-bold">{excelLabel}</span><span className="block text-[10px] text-popover-foreground/75">{excelDescription}</span></span>
        </DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

