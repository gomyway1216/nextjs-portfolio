// Minimal in-memory Firestore for the kaimono/settli route tests: enough of
// doc/get/update/delete/add/where/orderBy/limit/batch for those routes.

type Data = Record<string, unknown>;
type Filter = { field: string; op: string; value: unknown };

export class FakeShareFirestore {
  collections = new Map<string, Map<string, Data>>();
  private nextId = 1;

  seed(collection: string, id: string, data: Data) {
    this.col(collection).set(id, structuredClone(data));
  }

  get(collection: string, id: string): Data | undefined {
    return this.col(collection).get(id);
  }

  all(collection: string): Array<{ id: string; data: Data }> {
    return [...this.col(collection).entries()].map(([id, data]) => ({ id, data }));
  }

  private col(name: string) {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    return this.collections.get(name)!;
  }

  private docRef(collection: string, id: string) {
    const store = this.col(collection);
    const ref = {
      id,
      get: async () => this.snapshot(collection, id),
      update: async (patch: Data) => {
        const current = store.get(id);
        if (!current) throw new Error(`no doc ${collection}/${id}`);
        store.set(id, { ...current, ...structuredClone(patch) });
      },
      delete: async () => {
        store.delete(id);
      },
    };
    return ref;
  }

  private snapshot(collection: string, id: string) {
    const data = this.col(collection).get(id);
    return {
      id,
      exists: data !== undefined,
      data: () => (data === undefined ? undefined : structuredClone(data)),
      ref: this.docRef(collection, id),
    };
  }

  private query(collection: string, filters: Filter[], max?: number) {
    const q = {
      where: (field: string, op: string, value: unknown) =>
        this.query(collection, [...filters, { field, op, value }], max),
      orderBy: () => q,
      limit: (n: number) => this.query(collection, filters, n),
      get: async () => {
        let ids = [...this.col(collection).entries()]
          .filter(([, data]) => filters.every((f) => {
            const v = data[f.field];
            if (f.op === '==') return v === f.value;
            if (f.op === '<=') return (v as string) <= (f.value as string);
            return false;
          }))
          .map(([id]) => id);
        if (max !== undefined) ids = ids.slice(0, max);
        const docs = ids.map((id) => this.snapshot(collection, id));
        return { empty: docs.length === 0, docs, size: docs.length };
      },
    };
    return q;
  }

  collection(name: string) {
    return {
      doc: (id: string) => this.docRef(name, id),
      where: (field: string, op: string, value: unknown) => this.query(name, [{ field, op, value }]),
      orderBy: () => this.query(name, []),
      add: async (data: Data) => {
        const id = `auto-${this.nextId++}`;
        this.col(name).set(id, structuredClone(data));
        return this.docRef(name, id);
      },
      get: async () => this.query(name, []).get(),
    };
  }

  batch() {
    const ops: Array<() => Promise<void>> = [];
    return {
      update: (ref: { update: (d: Data) => Promise<void> }, data: Data) => { ops.push(() => ref.update(data)); },
      delete: (ref: { delete: () => Promise<void> }) => { ops.push(() => ref.delete()); },
      set: () => {},
      commit: async () => { for (const op of ops) await op(); },
    };
  }
}
