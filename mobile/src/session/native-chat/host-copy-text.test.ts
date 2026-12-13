import { describe, expect, it } from 'vitest'
import type { Translate } from '../../i18n/mobile-i18n'
import { HOST_COPY } from '../../../../src/shared/host-copy/host-copy'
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
