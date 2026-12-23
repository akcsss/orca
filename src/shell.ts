import { emit, dims } from 'react-native'
import { setInteractiveKeyboardDragActive, subscribeSoftKeyboard } from '@m/platform/keyboard/keyboard-occlusion'
const w = globalThis as any
const events: any[] = (w.__events = [])
subscribeSoftKeyboard((h) => { events.push(['show', performance.now(), h]); w.__setShellKeyboard(h) }, () => { events.push(['hide', performance.now()]); w.__setShellKeyboard(0) })
w.__shell = {
  kb: (n: string, screenY: number, height: number, duration: number, win: number, scr: number) => {
    dims.window.height = win; dims.screen.height = scr
    events.push([n, performance.now(), screenY, height, duration])
    emit(n, { endCoordinates: { screenY, height }, duration })
  },
  drag: (a: boolean) => { events.push(['drag', performance.now(), a]); setInteractiveKeyboardDragActive(a) }
}
