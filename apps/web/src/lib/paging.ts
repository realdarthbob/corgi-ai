export class Paging {
  static slice<T>(items: readonly T[], page: number, pageSize: number): T[] {
    return items.slice((page - 1) * pageSize, page * pageSize);
  }

  static pageCount(total: number, pageSize: number): number {
    return Math.max(1, Math.ceil(total / pageSize));
  }
}
