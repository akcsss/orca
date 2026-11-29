import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => {
  const s: { settings: { perfNoticesOff: string[] }; updateSettings: (u: { perfNoticesOff: string[] }) => Promise<void> } = {
    settings: { perfNoticesOff: [] },
    updateSettings: (u) => new Promise((resolve) => setTimeout(() => { s.settings = { ...s.settings, ...u }; resolve() }, 20))
  }
  return s
})
vi.mock('@/store/index', () => ({ useAppStore: { getState: () => state } }))

describe('opt-out bench', () => {
  it('two quick toggles both stick', async () => {
    const { setPerfNoticeOff } = await import('./perf-notice-opt-out')
    const { withPerfNoticeOff } = await import('../../../../shared/perf-notices/perf-notice-settings')
    // main's toggle: each click derives from the render-time settings
    const render = state.settings
    await Promise.all([
      state.updateSettings({ perfNoticesOff: withPerfNoticeOff(render, 'disk-almost-full', true) }),
      state.updateSettings({ perfNoticesOff: withPerfNoticeOff(render, 'hidden-browser-tabs', true) })
    ])
    console.log(`BENCH main toggles=${JSON.stringify(state.settings.perfNoticesOff)}`)
    state.settings = { perfNoticesOff: [] }
    await Promise.all([setPerfNoticeOff('disk-almost-full', true), setPerfNoticeOff('hidden-browser-tabs', true)])
    console.log(`BENCH pr toggles=${JSON.stringify(state.settings.perfNoticesOff)}`)
    expect(state.settings.perfNoticesOff.sort()).toEqual(['disk-almost-full', 'hidden-browser-tabs'])
  })
})
