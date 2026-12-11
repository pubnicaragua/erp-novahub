import { useState, type ReactNode } from 'react';
import { ArrowUpRight, Building2, CalendarDays, ChevronRight, Eye, FileText, History, UserRound } from 'lucide-react';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '../ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { AuditHistoryModal } from '../ui/AuditHistoryModal';
import { PdfDownloadButton, type PdfDownloadExtraOptions } from '../ui/PdfDownloadButton';
import type { PdfDownloadFormat } from '../../utils/pdfDownloadFormats';
import { getSalesStatusColor } from '../../utils/salesStatus';
import { CurrencyRateDetails } from '../ui/CurrencyValuation';
import { managerStatusLabel } from '../../utils/managerLabels';
import { normalizeEstimateImages } from '../../types';
import { EstimateImageGallery } from './EstimateImageGallery';
import { CustomerCreditInstallmentSchedule } from './CustomerCreditInstallmentSchedule';
import { SalesActionTooltip, SalesActionTooltips } from './SalesActionTooltip';
import { formatDateOnly } from '../../utils/dateFormat';
import { formatCurrencyAmount, formatQuantityNumber } from '../../utils/currency';

export interface SalesDocumentPanelLine {
  id: string;
  description: string;
  productCode?: string | null;
  variantSku?: string | null;
  quantity?: number;
  unitPriceLabel?: string;
  totalLabel?: string;
  secondaryLabel?: string;
}

export interface SalesDocumentPanelMeta {
  label: string;
  value: string;
}

export interface SalesDocumentPanelCharge {
  id: string;
  label: string;
  value: string;
}

export interface SalesDocumentPanelData {
  id: string;
  number: string;
  title: string;
  customerName: string;
  hideCustomer?: boolean;
  status: string;
  overdueBalance?: number | string;
  sourceLabel?: string;
  totalLabel: string;
  sourceCurrency?: string;
  sourceExchangeRate?: number;
  summaryDetails?: SalesDocumentPanelMeta[];
  metadata?: SalesDocumentPanelMeta[];
  additionalCharges?: SalesDocumentPanelCharge[];
  lines?: SalesDocumentPanelLine[];
  notes?: string;
  reason?: string;
  history?: any[];
  paymentHistory?: Array<any>;
  installments?: Array<any>;
  installmentAmount?: number | null;
  images?: Array<{ id?: string; url: string; name?: string; caption?: string }>;
}

export function getSalesLineIdentifiers(item: any, products: any[] = []): { productCode: string | null; variantSku: string | null } {
  const product = products.find((candidate) => candidate?.id === item?.productId);
  const variant = product?.variants?.find((candidate: any) => candidate?.id === item?.variantId);
  return {
    productCode: item?.productCode || item?.product?.code || item?.code || product?.code || null,
    variantSku: item?.variantSku || item?.variant?.sku || variant?.sku || null,
  };
}

interface SalesDocumentDetailSheetProps {
  document: SalesDocumentPanelData | null;
  entity: string;
  open: boolean;
  onClose: () => void;
  onOpenDocument?: () => void;
  onGoToBranch?: () => void;
  onWhatsApp?: () => void;
  hasWhatsApp?: boolean;
  onDownloadPdf?: (format: PdfDownloadFormat, scope?: any, filter?: any, options?: PdfDownloadExtraOptions) => void;
  extraActions?: ReactNode;
  /** Bloque propio del documento, debajo de las líneas y notas. */
  extraContent?: ReactNode;
}

const statusLabels: Record<string, string> = {
  DRAFT: 'Borrador',
  IN_PROCESS: 'Borrador',
  SENT: 'Borrador',
  PENDING: 'Pendiente',
  PENDING_REVIEW: 'Borrador',
  PENDING_APPROVAL: 'Pendiente de aprobación',
  SUBMITTED: 'Enviada',
  IN_REVIEW: 'En revisión',
  IN_QUOTATION: 'En cotización',
  RETURNED_FOR_CORRECTION: 'Devuelta para corrección',
  CONVERTED_TO_ORDER: 'Convertida a orden',
  CLOSED: 'Cerrada',
  CONFIRMED: 'Aprobada',
  IN_PROGRESS: 'Borrador',
  SHIPPED: 'Aprobada',
  DELIVERED: 'Aprobada',
  ACTIVE: 'Activo',
  PAUSED: 'Pausada',
  EXPIRED: 'Vencida',
  APPROVED: 'Aprobada',
  PROCESSED: 'Aplicada',
  REJECTED: 'Rechazada',
  WITH_INCIDENTS: 'Con incidencias',
  ISSUED: 'Activo',
  CREDIT: 'A crédito',
  OVERDUE: 'A crédito · Atrasada',
  PARTIAL: 'A crédito',
  APPLIED: 'Aplicada',
  PAID: 'Pagada',
  REFUNDED: 'Reembolsada',
  VOIDED: 'Anulada',
  CANCELLATION_REQUESTED: 'Enviada a anulación',
  CANCELLED: 'Cancelada',
  INACTIVE: 'Inactiva',
  ARCHIVED: 'Archivada',
  SUCCESS: 'Exitosa',
  FAILED: 'Fallida',
  SKIPPED: 'Omitida',
  POSTED: 'Registrada',
};

export function SalesDocumentDetailSheet({
  document,
  entity,
  open,
  onClose,
  onOpenDocument,
  onGoToBranch,
  onWhatsApp,
  hasWhatsApp = true,
  onDownloadPdf,
  extraActions,
  extraContent,
}: SalesDocumentDetailSheetProps) {
  const [activeTab, setActiveTab] = useState('general');

  if (!document) return null;

  const hasCancellationRequest = (document as any).cancellationRequests?.some((request: any) => ['PENDING', 'PROCESSING', 'FAILED'].includes(String(request.status || '').toUpperCase()));
  const status = hasCancellationRequest ? 'CANCELLATION_REQUESTED' : String(document.status || '').toUpperCase();
  const statusLabel = status === 'ACTIVE' && Number((document as any).overdueBalance || 0) > 0.01
    ? 'Activo (Atrasado)'
    : status === 'PAID' && entity === 'CREDIT_NOTE'
      ? 'Pagado'
      : statusLabels[status] || managerStatusLabel(document.status);
  const statusColor = status;

  return (
    <Sheet open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}>
      <SheetContent side="right" className="erp-detail-panel erp-detail-panel--compact flex w-full min-w-0 flex-col gap-0 overflow-hidden border-l border-border/50 bg-background p-0">
        <SheetHeader className="sticky top-0 z-10 space-y-3 border-b border-border/50 bg-background/95 px-5 py-5 pr-12 backdrop-blur-md sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <FileText className="size-5" />
            </div>
            <div className="min-w-0">
              <SheetTitle className="flex min-w-0 flex-wrap items-center gap-2 text-lg font-black uppercase tracking-tight">
                <span className="break-words">{document.title} {document.number}</span>
                <Badge className={`border-none px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${getSalesStatusColor(statusColor)}`}>
                  {statusLabel}
                </Badge>
              </SheetTitle>
              {document.sourceLabel && <Badge className="mt-1 w-fit max-w-full border-none bg-primary/10 px-1.5 py-0.5 text-[8px] font-black uppercase text-primary">{document.sourceLabel}</Badge>}
              <SheetDescription className="mt-1 truncate text-xs">{document.customerName}</SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto p-5 sm:p-6">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
            <TabsList className="h-10 w-full justify-start overflow-x-auto rounded-xl border border-border/40 bg-muted/40 p-1 font-bold text-xs">
              <TabsTrigger value="general" className="shrink-0 gap-1.5 rounded-lg px-3 py-1 text-xs font-bold"><FileText className="size-3.5" /> General</TabsTrigger>
              <TabsTrigger value="historial" className="shrink-0 gap-1.5 rounded-lg px-3 py-1 text-xs font-bold"><History className="size-3.5" /> Historial</TabsTrigger>
            </TabsList>

            <TabsContent value="general" className="mt-0 space-y-4 outline-none">
              <section className="rounded-2xl border border-primary/20 bg-primary/[0.06] p-4">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Total del documento</p>
                <p className="mt-1 text-3xl font-black tabular-nums text-primary">{document.totalLabel}</p>
                <CurrencyRateDetails sourceCurrency={document.sourceCurrency} sourceExchangeRate={document.sourceExchangeRate} className="mt-3 border-t border-primary/15 pt-2" />
                {!!document.summaryDetails?.length && (
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                    {document.summaryDetails.map((detail) => (
                      <span key={`${detail.label}-${detail.value}`}>{detail.label}: <strong className="text-foreground">{detail.value}</strong></span>
                    ))}
                  </div>
                )}
              </section>

              <section className="flex flex-wrap gap-2">
                {onOpenDocument && <SalesActionTooltip label={`Abrir ${document.title.toLowerCase()}`}><Button type="button" variant="outline" className="gap-2 rounded-xl text-xs" aria-label={`Abrir ${document.title.toLowerCase()}`} onClick={onOpenDocument}>
                  <Eye className="size-4 shrink-0 text-primary" /> Abrir
                </Button></SalesActionTooltip>}
                {onGoToBranch && <SalesActionTooltip label="Ir a la sucursal del documento"><Button type="button" variant="outline" aria-label="Ir a la sucursal" className="gap-2 rounded-xl text-xs text-primary hover:text-primary" onClick={() => { onClose(); onGoToBranch(); }}>
                  <Building2 className="size-4 shrink-0" /> Sucursal <ArrowUpRight className="size-3.5 shrink-0" />
                </Button></SalesActionTooltip>}
                {onWhatsApp && <SalesActionTooltip label={hasWhatsApp ? `Enviar ${document.title.toLowerCase()} por WhatsApp` : `Cliente sin teléfono para enviar ${document.title.toLowerCase()} por WhatsApp`}><Button type="button" variant="outline" aria-label={hasWhatsApp ? `Enviar ${document.title.toLowerCase()} por WhatsApp` : 'Cliente sin teléfono'} className="gap-2 rounded-xl text-xs text-emerald-600 hover:text-emerald-700 dark:text-emerald-400 dark:hover:text-emerald-300" disabled={!hasWhatsApp} onClick={onWhatsApp}>
                  <WhatsAppIcon fontSize="inherit" className="size-4 shrink-0" aria-hidden="true" /> WhatsApp
                </Button></SalesActionTooltip>}
                {extraActions && <SalesActionTooltips documentLabel={document.title}>{extraActions}</SalesActionTooltips>}
                {onDownloadPdf && (
                  <SalesActionTooltip label={`Imprimir ${document.title.toLowerCase()}`}>
                    <span className="inline-flex"><PdfDownloadButton
                      onDownload={onDownloadPdf}
                      includePageSizes
                      includeRoll
                      label="Imprimir"
                      action="print"
                      hasImages={Boolean(normalizeEstimateImages(document.images).items.length)}
                      imagesCount={normalizeEstimateImages(document.images).items.length}
                    /></span>
                  </SalesActionTooltip>
                )}
              </section>

              <section className="rounded-2xl border border-border/50 p-4">
                <p className="mb-3 text-[10px] font-black uppercase tracking-widest text-muted-foreground">Información general</p>
                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  {!document.hideCustomer && <div className="flex min-w-0 gap-2"><UserRound className="mt-0.5 size-4 shrink-0 text-primary" /><div className="min-w-0"><p className="text-[10px] text-muted-foreground">Cliente</p><p className="mt-1 break-words font-semibold">{document.customerName}</p></div></div>}
                  {!!document.metadata?.length && document.metadata.map((detail) => (
                    <div key={`${detail.label}-${detail.value}`} className="flex min-w-0 gap-2"><CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" /><div className="min-w-0"><p className="text-[10px] text-muted-foreground">{detail.label}</p><p className="mt-1 break-words font-semibold">{detail.value}</p></div></div>
                  ))}
                </div>
              </section>

              {normalizeEstimateImages(document.images).items.length > 0 && (
                <EstimateImageGallery
                  images={document.images}
                  readOnly
                />
              )}

              {normalizeEstimateImages(document.images).customFields?.length > 0 && (
                <section className="rounded-2xl border border-border/50 p-4">
                  <p className="mb-3 text-[10px] font-black uppercase tracking-widest text-muted-foreground">Campos adicionales</p>
                  <div className="grid gap-2 text-sm sm:grid-cols-2">
                    {normalizeEstimateImages(document.images).customFields.map((field, idx) => (
                      <div key={idx} className="rounded-lg border border-border/40 bg-muted/10 p-2.5">
                        <p className="text-[10px] font-bold uppercase text-primary">{field.title}</p>
                        <p className="mt-0.5 text-xs text-foreground font-medium">{field.description}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="rounded-2xl border border-border/50 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Productos y servicios</p>
                  <span className="text-xs font-bold text-muted-foreground">{document.lines?.length || 0} línea{document.lines?.length === 1 ? '' : 's'}</span>
                </div>
                <div className="divide-y divide-border/50">
                  {document.lines?.length ? document.lines.map((line) => (
                    <div key={line.id} className="flex min-w-0 items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-foreground">{line.description || 'Artículo sin descripción'}</p>
                        {line.productCode && <p className="mt-1 break-words font-mono text-[10px] font-semibold text-primary">Código: {line.productCode}</p>}
                        {line.variantSku && <p className="mt-1 break-words font-mono text-[10px] text-muted-foreground">SKU variante: {line.variantSku}</p>}
                        <p className="mt-1 break-words text-xs text-muted-foreground">{formatQuantityNumber(line.quantity ?? 0, true)}{line.unitPriceLabel ? ` × ${line.unitPriceLabel}` : ''}</p>
                        {line.secondaryLabel && <p className="mt-1 text-[11px] font-medium text-muted-foreground">{line.secondaryLabel}</p>}
                      </div>
                      {line.totalLabel && <p className="shrink-0 text-sm font-black tabular-nums">{line.totalLabel}</p>}
                    </div>
                  )) : <p className="text-sm text-muted-foreground">No hay líneas de detalle disponibles.</p>}
                </div>
              </section>

              {!!document.installments?.length && <CustomerCreditInstallmentSchedule
                installments={document.installments}
                currency={document.sourceCurrency || 'NIO'}
                formatAmount={(amount) => formatCurrencyAmount(amount, document.sourceCurrency || 'NIO')}
                principalAmount={document.installments.reduce((sum, item) => sum + Number(item.principalAmount || 0), 0)}
                interestAmount={document.installments.reduce((sum, item) => sum + Number(item.interestAmount || 0), 0)}
                totalAmount={document.installments.reduce((sum, item) => sum + Number(item.totalAmount || 0), 0)}
                installmentAmount={document.installmentAmount}
                finalDueDate={document.installments[document.installments.length - 1]?.dueDate}
                frequencyLabel={document.metadata?.find((item) => item.label === 'Frecuencia')?.value}
              />}

              {!!document.paymentHistory?.length && <section className="space-y-3 rounded-2xl border border-border/50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Historial de abonos</p><span className="text-xs font-bold text-muted-foreground">{document.paymentHistory.length} registro(s)</span></div>
                <div className="space-y-3">{document.paymentHistory.map((payment: any) => <article key={payment.id} className="min-w-0 rounded-xl border border-border/40 bg-muted/10 p-3">
                    <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"><div className="min-w-0"><p className="break-words text-sm font-bold">{payment.number || 'Abono'}{payment.reversed ? ' · REVERTIDO' : ''} · {payment.method || 'Método no indicado'}</p><p className="mt-1 text-xs text-muted-foreground">Fecha del pago: {formatDateOnly(payment.paymentDate) || '—'} · Registrado: {payment.registeredAt ? new Date(payment.registeredAt).toLocaleString('es-NI') : '—'}{payment.reversedAt ? ` · Revertido: ${new Date(payment.reversedAt).toLocaleString('es-NI')}` : ''}</p><p className="mt-1 break-words text-xs text-muted-foreground">Registró: {payment.registeredBy || 'Usuario no identificado'}{payment.reference ? ` · Referencia: ${payment.reference}` : ''}</p></div><p className="shrink-0 text-sm font-black tabular-nums">{formatCurrencyAmount(payment.amount, payment.currency || document.sourceCurrency || 'NIO')}</p></div>
                  {!!payment.allocations?.length && <div className="mt-2 space-y-1 border-t border-border/40 pt-2">{payment.allocations.map((allocation: any, index: number) => <p key={`${payment.id}-${index}`} className="break-words text-[11px] text-muted-foreground">Cuota #{allocation.installmentNumber || '—'} · Capital {formatCurrencyAmount(allocation.principalAmount, payment.currency || document.sourceCurrency || 'NIO')} · Interés {formatCurrencyAmount(allocation.interestAmount, payment.currency || document.sourceCurrency || 'NIO')}{allocation.reversedAt ? ' · Asignación revertida' : ''}</p>)}</div>}
                  {!!payment.auditEvents?.length && <details className="mt-2"><summary className="cursor-pointer text-[10px] font-bold text-primary">Ver auditoría del pago ({payment.auditEvents.length})</summary><ul className="mt-2 space-y-1">{payment.auditEvents.map((event: any, index: number) => <li key={`${payment.id}-audit-${index}`} className="break-words text-[10px] text-muted-foreground">{event.at ? new Date(event.at).toLocaleString('es-NI') : '—'} · {event.userName || event.userEmail || 'Sistema'} · {event.action}{event.description ? ` · ${event.description}` : ''}{event.metadata ? <pre className="mt-1 whitespace-pre-wrap break-all text-[9px]">{JSON.stringify(event.metadata)}</pre> : null}</li>)}</ul></details>}
                </article>)}</div>
              </section>}

              {!!document.additionalCharges?.length && <section className="rounded-2xl border border-border/50 bg-muted/10 p-4">
                <p className="mb-3 text-[10px] font-black uppercase tracking-widest text-muted-foreground">Cargos seleccionados</p>
                <div className="space-y-2 text-sm">
                  {document.additionalCharges.map((charge) => <div key={charge.id} className="flex min-w-0 justify-between gap-3"><span className="break-words text-muted-foreground">{charge.label}</span><span className="shrink-0 font-black tabular-nums">{charge.value}</span></div>)}
                </div>
              </section>}

              {(document.notes || document.reason) && (
                <section className="rounded-2xl border border-border/50 bg-muted/10 p-4">
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">{document.reason ? 'Motivo' : 'Notas'}</p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm">{document.reason || document.notes}</p>
                </section>
              )}
              {extraContent}
            </TabsContent>

            <TabsContent value="historial" className="mt-0 outline-none">
              <AuditHistoryModal
                isOpen={activeTab === 'historial'}
                onClose={() => setActiveTab('general')}
                entity={entity}
                entityId={document.id}
                title={`Historial de ${document.title.toLowerCase()}`}
                presentation="inline"
                logs={document.history}
              />
            </TabsContent>
          </Tabs>
        </div>
        <SheetFooter className="border-t border-border/50 bg-background/95 px-5 py-3 backdrop-blur-md sm:px-6">
          <Button type="button" variant="outline" size="sm" onClick={onClose} className="ml-auto gap-1.5 rounded-xl font-bold text-xs">
            Cerrar <ChevronRight className="size-3" />
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
