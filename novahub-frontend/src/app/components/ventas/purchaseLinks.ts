/** Remisiones y órdenes de compra amarradas a la venta (las envía el servidor desde los datos del viaje). */
export const purchaseLinkDetails = (doc: any): Array<{ label: string; value: string }> => [
  { label: 'Orden de compra', value: (doc.purchaseOrderNumbers || []).join(', ') },
  { label: 'Pedido proveedor', value: (doc.supplierOrderNumbers || []).join(', ') },
  { label: 'Remisión', value: (doc.remisionNumbers || []).join(', ') },
].filter((detail) => detail.value);

export const matchesSalesDocumentSearch = (doc: any, search: string) => [
  doc.number,
  doc.customer?.name,
  ...(doc.purchaseOrderNumbers || []),
  ...(doc.supplierOrderNumbers || []),
  ...(doc.remisionNumbers || []),
].some((value) => String(value || '').toLowerCase().includes(search.toLowerCase()));
