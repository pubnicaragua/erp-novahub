import type { PdfTemplateChart } from '../services/pdf-template-definition';

export type ReportPdfContentMode = 'charts' | 'tables' | 'both';

export interface ReportPdfChartDescriptor {
  id: string;
  title: string;
  type: PdfTemplateChart['type'];
  elementIncludesTitle?: boolean;
}

export async function captureReportPdfCharts(
  descriptors: ReportPdfChartDescriptor[],
): Promise<PdfTemplateChart[]> {
  await document.fonts?.ready;
  const { capturePdfChartSnapshot } = await import('./pdf-template-renderer');
  const charts: PdfTemplateChart[] = [];

  for (const descriptor of descriptors) {
    const { elementIncludesTitle = true, ...chartDescriptor } = descriptor;
    const element = document.getElementById(descriptor.id);
    if (!element) {
      throw new Error(`No se encontró el gráfico «${descriptor.title}» para exportarlo.`);
    }

    const bounds = element.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) {
      throw new Error(`El gráfico «${descriptor.title}» no está visible para capturarlo.`);
    }
    try {
      charts.push({
        ...chartDescriptor,
        labels: [],
        imageIncludesTitle: elementIncludesTitle,
        ...await capturePdfChartSnapshot(element, 2.5),
      });
    } catch (error) {
      console.error(error);
      throw new Error(`No se pudo preparar el gráfico «${descriptor.title}».`, { cause: error });
    }
  }

  return charts;
}
