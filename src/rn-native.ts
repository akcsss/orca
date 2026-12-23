const map = new Map<string, ((e: any) => void)[]>()
let last: any
export const Platform = { OS: 'ios' }
export const dims: any = { window: { width: 0, height: 0 }, screen: { width: 0, height: 0 } }
export const Dimensions = { get: (k: string) => dims[k] }
export const Keyboard = {
  addListener: (n: string, cb: any) => { map.set(n, [...(map.get(n) ?? []), cb]); return { remove() {} } },
  metrics: () => last
}
export const emit = (n: string, e: any) => { last = n === 'keyboardWillHide' ? undefined : e.endCoordinates; map.get(n)?.forEach((cb) => cb(e)) }
