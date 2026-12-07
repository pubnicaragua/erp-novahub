export function appendPdfPageCopies(doc: any, requestedCopies: number) {
  const copies = Math.max(1, Math.min(99, Math.floor(Number(requestedCopies) || 1)));
  if (copies <= 1) return;
  const sourcePageNumber = Number(doc.internal.getCurrentPageInfo().pageNumber || 1);
  const sourcePage = doc.internal.pages[sourcePageNumber];
  if (!Array.isArray(sourcePage)) return;
  for (let index = 1; index < copies; index += 1) {
    doc.addPage();
    const pageNumber = Number(doc.internal.getCurrentPageInfo().pageNumber);
    doc.internal.pages[pageNumber] = [...sourcePage];
  }
}
