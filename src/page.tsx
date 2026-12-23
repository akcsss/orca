import { createRoot } from 'react-dom/client'
import { useRef, useState, useSyncExternalStore } from 'react'
import { publishChatDismissZonePublisher, syncSettledKeyboardInset, freezeDuringInteractiveKeyboardDrag } from '@m/mobile-web-shell/bridge/page-geometry/bridge-chat-dismiss-zone'
import { publishShellKeyboardSource, useKeyboardOcclusion } from '@m/platform/keyboard/keyboard-occlusion.web'
import { ChatDismissZoneReporter, liveKeyboardBottomPadStyle } from '@m/session/native-chat/composer/use-chat-dismiss-zone'
const w = globalThis as any
let kb = 0
const subs = new Set<(h: number) => void>()
w.__zones = []
publishChatDismissZonePublisher((z) => { w.__zones.push(z); w.webkit.messageHandlers.zone.postMessage(z ?? {}) })
syncSettledKeyboardInset(0)
subs.add((h) => syncSettledKeyboardInset(h, true))
publishShellKeyboardSource({ read: () => kb, subscribe: (l) => (subs.add(l), () => void subs.delete(l)) })
w.__setShellKeyboard = (h: number) => { if (h !== kb) { kb = h; subs.forEach((s) => s(h)) } }
w.__samples = []
const FLOOR = 34
function App() {
  const height = useKeyboardOcclusion()
  const anchor = useRef<any>(null)
  const pad = height > 0 ? Math.max(0, height - FLOOR) + FLOOR : FLOOR
  return (
    <div data-testid="native-chat-view" style={{ height: '100vh', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', background: '#f4f4f4', ...(liveKeyboardBottomPadStyle(pad, FLOOR) as any) }}>
      <div id="tx" style={{ flex: 1, minHeight: 0, overflow: 'auto', paddingTop: 60 }}>
        {Array.from({ length: 80 }, (_, i) => <div key={i} style={{ height: 40, padding: '0 16px', borderBottom: '1px solid #ddd' }}>row {i}</div>)}
      </div>
      <div ref={anchor}>
        <div data-testid="native-chat-composer-inset" style={{ padding: 8 }}>
          <div data-testid="native-chat-composer" id="bar" style={{ background: '#fff', border: '2px solid #36c', borderRadius: 12, padding: 12 }}>
            <textarea id="ta" aria-label="composer" rows={2} style={{ width: '100%', fontSize: 16, border: 0, outline: 0 }} />
          </div>
        </div>
      </div>
      <ChatDismissZoneReporter anchorRef={anchor} />
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
let deferredRuns = 0
const gate = freezeDuringInteractiveKeyboardDrag(() => { deferredRuns += 1 }, true)
requestAnimationFrame(function tick(t) {
  const bar = document.getElementById('bar'), tx = document.getElementById('tx'), ta = document.getElementById('ta') as any
  if (bar && tx) {
    const s = document.documentElement.style
    const row = [Math.round(bar.getBoundingClientRect().bottom * 10) / 10, s.getPropertyValue('--orca-live-kb-inset'), w.__orcaInteractiveKeyboardDrag === true ? 1 : 0, Math.round(tx.scrollTop), document.activeElement === ta ? 1 : 0, w.__native?.o ?? -1]
    const prev = w.__samples.at(-1)
    if (!prev || JSON.stringify(prev.slice(1)) !== JSON.stringify(row)) { w.__samples.push([Math.round(performance.now()), ...row]) }
  }
  requestAnimationFrame(tick)
})
w.__report = () => JSON.stringify({ innerHeight, draft: (document.getElementById('ta') as any).value, kb, zones: w.__zones, events: w.__events, samples: w.__samples, flag: w.__orcaInteractiveKeyboardDrag === true, live: document.documentElement.style.getPropertyValue('--orca-live-kb-inset'), focused: document.activeElement?.id === 'ta', bar: document.getElementById('bar')!.getBoundingClientRect().bottom, scrollTop: document.getElementById('tx')!.scrollTop })
void gate
