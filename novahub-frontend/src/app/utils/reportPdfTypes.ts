import type { PdfTemplateChart } from '../services/pdf-template-definition';

export type ReportPdfContentMode = 'charts' | 'tables' | 'both';

export interface ReportPdfChartDescriptor {
  id: string;
  title: string;
  type: PdfTemplateChart['type'];
}

function createEmptyChartSnapshot() {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 680;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar la página vacía del gráfico.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = '#d7dee7';
  context.lineWidth = 2;
  for (let index = 1; index <= 3; index += 1) {
    const y = (canvas.height / 4) * index;
    context.beginPath();
    context.moveTo(48, y);
    context.lineTo(canvas.width - 48, y);
    context.stroke();
  }
  context.fillStyle = '#000';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = '600 32px Montserrat, Arial, sans-serif';
  context.fillText('Sin datos para mostrar', canvas.width / 2, canvas.height / 2);
  const imageDataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return { imageDataUrl, imageAspectRatio: 1200 / 680 };
}

export async function captureReportPdfCharts(
  descriptors: ReportPdfChartDescriptor[],
): Promise<PdfTemplateChart[]> {
  await document.fonts?.ready;
  const { capturePdfChartSnapshot } = await import('./pdf-template-renderer');
  const charts: PdfTemplateChart[] = [];

  for (const descriptor of descriptors) {
    const element = document.getElementById(descriptor.id);
    if (!element) {
      throw new Error(`No se encontró el gráfico «${descriptor.title}» para exportarlo.`);
    }

    const plotElements = element.matches('.recharts-responsive-container')
      ? [element]
      : Array.from(element.querySelectorAll<HTMLElement>('.recharts-responsive-container'));
    if (!plotElements.length) {
      charts.push({ ...descriptor, labels: [], ...createEmptyChartSnapshot() });
      continue;
    }

    for (const [index, target] of plotElements.entries()) {
      const bounds = target.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) {
        throw new Error(`El gráfico «${descriptor.title}» no está visible para capturarlo.`);
      }
      const title = plotElements.length > 1 ? `${descriptor.title} (${index + 1})` : descriptor.title;
      try {
        charts.push({
          ...descriptor,
          id: plotElements.length > 1 ? `${descriptor.id}-${index + 1}` : descriptor.id,
          title,
          labels: [],
          ...await capturePdfChartSnapshot(target, 2.5),
        });
      } catch (error) {
        console.error(error);
        throw new Error(`No se pudo preparar el gráfico «${title}».`, { cause: error });
      }
    }
  }

  return charts;
}
