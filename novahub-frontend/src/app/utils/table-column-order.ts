export function reorderColumnKeys(
  keys: string[],
  activeKey: string,
  targetKey: string,
  fixedKeys: string[] = [],
): string[] {
  if (activeKey === targetKey || fixedKeys.includes(activeKey) || fixedKeys.includes(targetKey)) return keys;

  const activeIndex = keys.indexOf(activeKey);
  const targetIndex = keys.indexOf(targetKey);
  if (activeIndex < 0 || targetIndex < 0) return keys;

  const next = [...keys];
  next.splice(activeIndex, 1);
  next.splice(targetIndex, 0, activeKey);
  return next;
}

export function applyColumnOrder<T>(columns: T[], getKey: (column: T) => string, savedKeys?: string[], fixedKeys: string[] = []): T[] {
  if (!savedKeys?.length) return columns;
  const positions = new Map(savedKeys.map((key, index) => [key, index]));
  const movableColumns = columns.filter((column) => !fixedKeys.includes(getKey(column)));
  const fixedColumns = columns.filter((column) => fixedKeys.includes(getKey(column)));
  const orderedColumns = movableColumns
    .map((column, index) => ({ column, index, position: positions.get(getKey(column)) }))
    .sort((left, right) => {
      if (left.position === undefined && right.position === undefined) return left.index - right.index;
      if (left.position === undefined) return 1;
      if (right.position === undefined) return -1;
      return left.position - right.position;
    })
    .map(({ column }) => column);
  return [...orderedColumns, ...fixedColumns];
}
