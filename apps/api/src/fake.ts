export function fake<T extends object>(partial: Partial<T>): T {
  return new Proxy(partial, {
    get(target, prop) {
      if (prop in target) return target[prop as keyof T];
      throw new Error(`Unexpected call to fake.${String(prop)}`);
    }
  }) as T;
}
