import { useEffect, useMemo, useState } from 'react';
import ExcelJS from 'exceljs';
import { Download, Loader2, Printer } from 'lucide-react';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { toast } from '@/app/services/toast';
import { invoicesService } from '../../services/ventas.service';
import type { Invoice } from '../../types';

const OPEN = new Set(['PENDING', 'PARTIAL', 'OVERDUE', 'CREDIT', 'ISSUED', 'SENT', 'UNPAID']);
const DAY = 86_400_000;

type Row = { id: string; date: string; number: string; order: string; terms: number; due: string; total: number; paid: number; balance: number; late: number; currency: string };

const dayOnly = (value?: string | null) => String(value || '').slice(0, 10);
const shortDate = (value: string) => { const [y, m, d] = value.split('-'); return d && m && y ? `${d}/${m}/${y}` : value; };
const money = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const currencyName = (code: string) => (code === 'USD' ? 'Dólares' : code === 'NIO' ? 'Córdobas' : code);

/** Estado de cuenta del cliente: facturas con saldo, plazo, vencimiento y días de atraso, por moneda. */
export function CustomerStatementTab({ customerId, customerName, customerDoc }: { customerId: string; customerName: string; customerDoc?: string | null }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setRows(null); setFailed(false);
    (async () => {
      const all: Invoice[] = [];
      for (let page = 1; page <= 20; page += 1) {
        const res: any = await invoicesService.getAll({ customerId, page, pageSize: 200 } as any);
        const batch: Invoice[] = res?.data || [];
        all.push(...batch);
        if (batch.length < 200) break;
      }
      const today = Date.now();
      const next = all
        .filter((invoice: any) => Number(invoice.balance) > 0.01 && OPEN.has(String(invoice.status).toUpperCase()))
        .map((invoice: any): Row => {
          const date = dayOnly(invoice.date); const due = dayOnly(invoice.dueDate) || date;
          const terms = Math.max(0, Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / DAY));
          const late = Math.max(0, Math.floor((today - Date.parse(`${due}T23:59:59`)) / DAY));
          const total = Number(invoice.total || 0); const balance = Number(invoice.balance || 0);
          return { id: invoice.id, date, number: String(invoice.number || ''), order: String(invoice.salesOrder?.number || invoice.orderNumber || '0'), terms, due, total, paid: Math.max(0, total - balance), balance, late, currency: String(invoice.currency || 'NIO') };
        })
        .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));
      if (live) setRows(next);
    })().catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [customerId]);

  const groups = useMemo(() => {
    const map = new Map<string, Row[]>();
    (rows || []).forEach((row) => map.set(row.currency, [...(map.get(row.currency) || []), row]));
    return [...map.entries()];
  }, [rows]);

  const title = `${customerName}${customerDoc ? `  ${customerDoc}` : ''}`;
  const sum = (list: Row[], key: 'total' | 'paid' | 'balance') => list.reduce((acc, row) => acc + row[key], 0);

  const downloadExcel = async () => {
    try {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Estado de cuenta');
      sheet.addRow([title]).font = { bold: true, size: 14, name: 'Arial' };
      sheet.addRow([`Corte al ${shortDate(new Date().toISOString().slice(0, 10))}`]);
      groups.forEach(([currency, list]) => {
        sheet.addRow([]);
        sheet.addRow([currencyName(currency)]).font = { bold: true, name: 'Arial' };
        const head = sheet.addRow(['Fecha', 'Factura', 'Pedido', 'Plazo', 'Vencimiento', 'Total', 'Pagos', 'Saldo', 'Atraso']);
        head.font = { bold: true, name: 'Arial' };
        list.forEach((row) => sheet.addRow([shortDate(row.date), row.number, row.order, row.terms, shortDate(row.due), row.total, row.paid, row.balance, row.late]));
        const first = head.number + 1; const last = head.number + list.length;
        const totals = sheet.addRow(['', '', '', '', 'Totales', { formula: `SUM(F${first}:F${last})` }, { formula: `SUM(G${first}:G${last})` }, { formula: `SUM(H${first}:H${last})` }, '']);
        totals.font = { bold: true, name: 'Arial' };
        for (let r = first; r <= totals.number; r += 1) [6, 7, 8].forEach((c) => { sheet.getRow(r).getCell(c).numFmt = '#,##0.00'; });
      });
      sheet.columns = [{ width: 12 }, { width: 18 }, { width: 10 }, { width: 8 }, { width: 14 }, { width: 16 }, { width: 14 }, { width: 16 }, { width: 8 }];
      const buffer = await workbook.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const link = document.createElement('a');
      link.href = url; link.download = `Estado de cuenta - ${customerName.replace(/[\\/:*?"<>|]/g, ' ').trim()}.xlsx`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch { toast.error('No se pudo generar el Excel.'); }
  };

  const printPdf = () => {
    const esc = (value: string) => value.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const body = groups.map(([currency, list]) => `<h3>${esc(currencyName(currency))}</h3><table><thead><tr><th>Fecha</th><th>Factura</th><th>Pedido</th><th>Plazo</th><th>Vencimiento</th><th class="n">Total</th><th class="n">Pagos</th><th class="n">Saldo</th><th class="n">Atraso</th></tr></thead><tbody>${list.map((row) => `<tr><td>${shortDate(row.date)}</td><td>${esc(row.number)}</td><td>${esc(row.order)}</td><td>${row.terms}</td><td>${shortDate(row.due)}</td><td class="n">${money(row.total)}</td><td class="n">${money(row.paid)}</td><td class="n">${money(row.balance)}</td><td class="n">${row.late}</td></tr>`).join('')}</tbody><tfoot><tr><td colspan="5"></td><td class="n">${money(sum(list, 'total'))}</td><td class="n">${money(sum(list, 'paid'))}</td><td class="n">${money(sum(list, 'balance'))}</td><td></td></tr></tfoot></table>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>Estado de cuenta</title><style>body{font-family:Arial,sans-serif;font-size:11px;margin:24px}h2{margin:0}h3{margin:18px 0 6px}table{width:100%;border-collapse:collapse}th,td{padding:3px 6px;text-align:left}th{border-bottom:1px solid #000}.n{text-align:right}tfoot td{border-top:1px solid #000;font-weight:bold}</style></head><body><h2>${esc(title)}</h2><div>Corte al ${shortDate(new Date().toISOString().slice(0, 10))}</div>${body}</body></html>`;
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    document.body.appendChild(frame);
    const doc = frame.contentDocument; const view = frame.contentWindow;
    if (!doc || !view) { frame.remove(); toast.error('No se pudo abrir la impresión.'); return; }
    doc.open(); doc.write(html); doc.close();
    view.addEventListener('afterprint', () => frame.remove());
    setTimeout(() => { view.focus(); view.print(); }, 200);
  };

  return (
    <Card className="rounded-2xl border-border/60 bg-card p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-black uppercase tracking-widest">Estado de cuenta</h3>
          <p className="text-xs text-muted-foreground">Facturas con saldo pendiente. Plazo y atraso se cuentan en días.</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" className="gap-1.5 rounded-xl text-xs font-bold" disabled={!rows?.length} onClick={() => void downloadExcel()}><Download className="size-3.5" /> Excel</Button>
          <Button type="button" variant="outline" size="sm" className="gap-1.5 rounded-xl text-xs font-bold" disabled={!rows?.length} onClick={printPdf}><Printer className="size-3.5" /> Imprimir / PDF</Button>
        </div>
      </div>
      {rows === null && !failed && <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Cargando estado de cuenta…</p>}
      {failed && <p className="text-xs font-bold text-rose-600">No se pudo cargar el estado de cuenta. Intente de nuevo.</p>}
      {rows && !rows.length && <p className="text-xs text-muted-foreground">Este cliente no tiene facturas con saldo pendiente.</p>}
      {groups.map(([currency, list]) => (
        <div key={currency} className="mb-5 overflow-x-auto">
          <p className="mb-1 text-sm font-black">{currencyName(currency)}</p>
          <table className="w-full min-w-[720px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-foreground/70 text-left font-black">
                <th className="px-2 py-1.5">Fecha</th><th className="px-2 py-1.5">Factura</th><th className="px-2 py-1.5">Pedido</th><th className="px-2 py-1.5">Plazo</th><th className="px-2 py-1.5">Vencimiento</th>
                <th className="px-2 py-1.5 text-right">Total</th><th className="px-2 py-1.5 text-right">Pagos</th><th className="px-2 py-1.5 text-right">Saldo</th><th className="px-2 py-1.5 text-right">Atraso</th>
              </tr>
            </thead>
            <tbody>
              {list.map((row) => (
                <tr key={row.id} className="border-b border-border/40 tabular-nums">
                  <td className="px-2 py-1.5">{shortDate(row.date)}</td><td className="px-2 py-1.5 font-semibold">{row.number}</td><td className="px-2 py-1.5">{row.order}</td><td className="px-2 py-1.5">{row.terms}</td><td className="px-2 py-1.5">{shortDate(row.due)}</td>
                  <td className="px-2 py-1.5 text-right">{money(row.total)}</td><td className="px-2 py-1.5 text-right">{money(row.paid)}</td><td className="px-2 py-1.5 text-right font-bold">{money(row.balance)}</td>
                  <td className={`px-2 py-1.5 text-right ${row.late > 0 ? 'font-black text-rose-600' : ''}`}>{row.late}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-foreground/70 font-black tabular-nums">
                <td colSpan={5} className="px-2 py-1.5 text-right">Totales</td>
                <td className="px-2 py-1.5 text-right">{money(sum(list, 'total'))}</td><td className="px-2 py-1.5 text-right">{money(sum(list, 'paid'))}</td><td className="px-2 py-1.5 text-right">{money(sum(list, 'balance'))}</td><td />
              </tr>
            </tfoot>
          </table>
        </div>
      ))}
    </Card>
  );
}
