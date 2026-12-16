// Where a bot's picture loads from: a bundled mascot, or its uploaded PNG read once per version.
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { readBotHostState, subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { useBotHostGeneration } from '@/lib/bot-host-link-read'
import { botRefKey, type BotOnHost } from '@/lib/bot-hosts'
import { parseBotAvatar } from '../../../../shared/bot-avatar'
import type { Bot } from '../../../../shared/bot-types'
import { wornBotOutfit } from '../../../../shared/bots/bot-avatar-outfit'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { useBotMascotLayers, type BotOutfitArt, type BotPictureSize } from './bot-mascot-look'
import {
  botUploadRead,
  mountedBotUploadKey,
  peekBotUploadSrc,
  readBotUploadSrc,
  retainBotUploadSrc,
  subscribeToBotUploadLoads
} from './bot-avatar-upload-cache'

export { peekBotUploadSrc, readBotUploadSrc, retainBotUploadSrc, subscribeToBotUploadLoads }

/** Only an away paired server is offline; this computer, or a host not listed, is tried. */
function useBotHostAway(hostId: ExecutionHostId): boolean {
  const read = (): boolean => readBotHostState(hostId) === 'offline'
  return useSyncExternalStore(subscribeToBotChanges, read, read)
}

type AvatarBot = Pick<Bot, 'id' | 'avatar' | 'avatarColor' | 'avatarOutfit'> & BotOnHost

/** The picture with its outfit's art as a second image over it, for a tile that can stack the two. */
export function useBotAvatarLook(
  bot: AvatarBot,
  size: BotPictureSize = 'small'
): { src: string | null; outfit: BotOutfitArt | null } {
  const parsed = parseBotAvatar(bot.avatar)
  const mascot = useBotMascotLayers(
    parsed?.kind === 'mascot' ? parsed.id : null,
    bot.avatarColor,
    wornBotOutfit(bot.avatarOutfit),
    size
  )
  const upload = useUploadSrc(bot)
  return mascot ?? { src: upload, outfit: null }
}

function useUploadSrc(bot: AvatarBot): string | null {
  const parsed = parseBotAvatar(bot.avatar)
  const { hostId, id } = bot
  const key = botRefKey({ hostId, id })
  // The picture shown is bound to this host, bot and version.
  const version = parsed?.kind === 'upload' ? parsed.version : null
  const uploadKey = version ? mountedBotUploadKey(key, version) : null
  const cachedSrc = version ? (peekBotUploadSrc({ hostId, id }, version) ?? null) : null
  const [upload, setUpload] = useState<{ key: string; src: string | null } | null>(() =>
    uploadKey && cachedSrc ? { key: uploadKey, src: cachedSrc } : null
  )
  const away = useBotHostAway(hostId)
  // A paired server's picture read while it was away (as at launch, from its kept list) failed;
  // its coming back reads it again, so the row never stays on the initial.
  const generation = useBotHostGeneration(hostId)
  // Seed synchronously from mounted peers or LRU cache so fresh mounts never flash initials while another view holds the PNG.
  const resolvedSrc = uploadKey
    ? ((upload?.key === uploadKey ? upload.src : null) ?? cachedSrc)
    : null
  // A version names the bytes: once this mounted row holds it, reconnecting never re-downloads even if evicted from cache.
  const alreadyLoaded = Boolean(uploadKey && resolvedSrc)
  useLayoutEffect(() => {
    if (!version || !resolvedSrc) {
      return
    }
    return retainBotUploadSrc({ hostId, id }, version, resolvedSrc)
  }, [hostId, id, version, resolvedSrc])
  useEffect(() => {
    if (!uploadKey || !version || alreadyLoaded) {
      return
    }
    const ref = { hostId, id }
    let live = true
    // A version names the bytes, so a picture shown for it stays: an empty answer for the same version
    // never hides it, whatever the shared cache holds by then (another view may have put an older
    // version of this bot there).
    const show = (src: string | null): void => {
      if (live) {
        setUpload((shown) =>
          src === null && shown?.key === uploadKey && shown.src ? shown : { key: uploadKey, src }
        )
      }
    }
    // A picture loaded for this version by any read (another view's, or one from before the host came
    // back that answered late) shows here too.
    const showLoaded = (): boolean => {
      const loaded = peekBotUploadSrc(ref, version)
      if (loaded) {
        show(loaded)
      }
      return Boolean(loaded)
    }
    const stopLoads = subscribeToBotUploadLoads((loadedKey) => {
      if (loadedKey === key) {
        showLoaded()
      }
    })
    // An away server can't answer, but a picture already loaded from it still shows.
    if (away) {
      showLoaded()
    } else {
      void botUploadRead(ref, version, generation).then((read) => {
        if (read !== 'failed' && (read.src || !showLoaded())) {
          show(read.src)
        }
      })
    }
    return () => {
      live = false
      stopLoads()
    }
  }, [hostId, id, key, uploadKey, version, away, generation, alreadyLoaded])
  return resolvedSrc
}
