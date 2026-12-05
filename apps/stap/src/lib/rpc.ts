// A tiny request/response layer over postMessage, shared by every worker.
export type Handlers = Record<string, (...args: any[]) => any>;

/** worker side: answer calls with the handlers; a handler may return { __transfer } to transfer buffers */
export function serve(handlers: Handlers, scope: any = self) {
  scope.onmessage = async (e: MessageEvent) => {
    const { id, fn, args } = e.data || {};
    if (id === undefined) return;
    try {
      const h = handlers[fn];
      if (!h) throw new Error(`no handler ${fn}`);
      let result = await h(...(args || []));
      let transfer: Transferable[] = [];
      if (result && result.__transfer) { transfer = result.__transfer; result = result.value; }
      scope.postMessage({ id, result }, transfer);
    } catch (err: any) {
      scope.postMessage({ id, error: { name: err?.name || "Error", message: String(err?.message || err) } });
    }
  };
}
export type Transfer<T> = { __transfer: Transferable[]; value: T };
export const withTransfer = <T>(value: T, transfer: Transferable[]): Transfer<T> => ({ __transfer: transfer, value });
type Unwrap<T> = T extends Transfer<infer V> ? V : T;

/** main side: call a worker's handlers. Anything that is not a reply (no numeric id) goes to onEvent. */
export function client<T extends Handlers>(worker: Worker, onEvent?: (data: any) => void) {
  let n = 0;
  const pending = new Map<number, { res: (v: any) => void; rej: (e: any) => void }>();
  worker.onmessage = (e) => {
    const { id, result, error } = e.data || {};
    if (typeof id !== "number" || e.data?.event) { onEvent?.(e.data); return; }
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    if (error) p.rej(Object.assign(new Error(error.message), { name: error.name }));
    else p.res(result);
  };
  worker.onerror = (e) => { for (const p of pending.values()) p.rej(new Error(e.message || "worker crashed")); pending.clear(); };
  const call = <K extends keyof T>(fn: K, args: Parameters<T[K]>, transfer: Transferable[] = []): Promise<Unwrap<Awaited<ReturnType<T[K]>>>> =>
    new Promise((res, rej) => { const id = n++; pending.set(id, { res, rej }); worker.postMessage({ id, fn, args }, transfer); });
  return { call, get busy() { return pending.size; }, worker };
}
