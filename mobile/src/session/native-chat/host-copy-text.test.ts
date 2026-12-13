import { describe, expect, it } from 'vitest'
import type { Translate } from '../../i18n/mobile-i18n'
import { HOST_COPY } from '../../../../src/shared/host-copy/host-copy'
import { GOOGLE_CREDENTIALS_PAGE } from '../../../../src/shared/google/google-client-config'
import { hostCopyCodeText, hostCopyMessageText } from './host-copy-text'

const zhHant: Record<string, string> = { 'hostCopy.mcpServerRemoved': 'Orca 已移除此伺服器。' }
const t: Translate = (key, fallback) => zhHant[key] ?? fallback

describe('hostCopyMessageText', () => {
  it('translates a known host sentence and passes any other text through', () => {
    expect(
      hostCopyMessageText(
        'Orca removed this server. Your next message restarts the chat without it.',
        t
      )
    ).toBe('Orca 已移除此伺服器。')
    expect(hostCopyMessageText('Server not found', t)).toBe('Server not found')
  })
})

describe('hostCopyCodeText for Google sign-in codes', () => {
  it('translates a Google code and keeps null for one this phone does not know', () => {
    const zh: Translate = (key, fallback) =>
      key === 'hostCopy.googleSignInExpired' ? 'Google 登入已過期。' : fallback
    expect(hostCopyCodeText('googleSignInExpired', zh)).toBe('Google 登入已過期。')
    expect(hostCopyCodeText('googleSignInNetwork', zh)).toBe(HOST_COPY.googleSignInNetwork)
    expect(hostCopyCodeText('googleSomethingNewer', zh)).toBeNull()
  })
})

describe('hostCopyCodeText for Google client file and readiness codes', () => {
  it('fills the steps with the link from its own constant', () => {
    const english = hostCopyCodeText('googleClientFileNotJson', (_key, fallback, options) =>
      fallback.replace(/\{\{(\w+)\}\}/g, (_slot, name: string) => String(options?.[name]))
    )
    expect(english).toContain("This isn't a Google client file (it isn't JSON). In Google Cloud")
    expect(english).toContain(`(${GOOGLE_CREDENTIALS_PAGE})`)
    expect(hostCopyCodeText('googleReadinessUnreachable', (_key, fallback) => fallback)).toBe(
      "Couldn't reach Google."
    )
  })
})
