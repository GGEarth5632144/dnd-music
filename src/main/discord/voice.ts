import { EventEmitter } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import {
  VoiceConnectionDisconnectReason,
  VoiceConnectionStatus,
  entersState,
  joinVoiceChannel,
  type VoiceConnection
} from '@discordjs/voice'
import { ChannelType, type Client } from 'discord.js'
import { powerSaveBlocker } from 'electron'
import type { AppState, Toast, VoiceStatus } from '@shared/types'
import { AppError } from '../errors'
import { logger } from '../logger'
import type { PlaybackController } from '../playback'
import type { SettingsService } from '../settings'

export type DisconnectAction = 'wait-for-move' | 'rejoin' | 'give-up'

const MAX_REJOIN_ATTEMPTS = 5
/** Discord voice close code 4014: kicked, channel deleted or moved; only a move reconnects on its own. */
const CLOSE_CODE_DISCONNECTED = 4014

/**
 * Decides how to react to a dropped voice connection:
 * 4014 means kicked / channel deleted / moved, so wait briefly to see whether it was a move;
 * anything else is a network problem worth a few rejoin attempts.
 */
export function classifyDisconnect(
  reason: VoiceConnectionDisconnectReason,
  closeCode: number | null,
  rejoinAttempts: number
): DisconnectAction {
  if (reason === VoiceConnectionDisconnectReason.WebSocketClose && closeCode === CLOSE_CODE_DISCONNECTED) {
    return 'wait-for-move'
  }
  return rejoinAttempts < MAX_REJOIN_ATTEMPTS ? 'rejoin' : 'give-up'
}

/** Owns the single voice connection: joining, moving, reconnecting, auto-leave and clean teardown. */
export class VoiceService extends EventEmitter<{ changed: []; toast: [Toast] }> {
  private connection: VoiceConnection | null = null
  private status: VoiceStatus = 'disconnected'
  private guildId: string | null = null
  private leaving = false
  private blockerId: number | null = null
  private emptyTimer: NodeJS.Timeout | null = null

  constructor(
    private readonly playback: PlaybackController,
    private readonly settings: SettingsService,
    private readonly getClient: () => Client | null
  ) {
    super()
  }

  snapshot(): AppState['voice'] {
    const client = this.getClient()
    const guild = this.guildId ? client?.guilds.cache.get(this.guildId) : undefined
    const channelId = this.connection?.joinConfig.channelId ?? null
    const channel = channelId ? guild?.channels.cache.get(channelId) : undefined
    return {
      status: this.status,
      guildId: this.guildId,
      guildName: guild?.name ?? null,
      channelId,
      channelName: channel?.name ?? null
    }
  }

  isActive(): boolean {
    return this.connection !== null
  }

  isIn(guildId: string): boolean {
    return this.connection !== null && this.guildId === guildId
  }

  async join(guildId: string, channelId: string): Promise<void> {
    const client = this.getClient()
    if (!client?.isReady()) throw new AppError('bot.offline')
    const guild = client.guilds.cache.get(guildId)
    if (!guild) throw new AppError('voice.guildNotFound')
    const channel = guild.channels.cache.get(channelId)
    if (!channel || channel.type !== ChannelType.GuildVoice) throw new AppError('voice.channelNotFound')
    if (!channel.joinable) throw new AppError('voice.cannotJoin')
    if (!channel.speakable) throw new AppError('voice.cannotSpeak')

    // One session at a time: leave another server's channel first.
    if (this.connection && this.guildId !== guildId) await this.leave(0)
    this.leaving = false

    const connection = joinVoiceChannel({
      guildId,
      channelId,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false
    })
    if (connection !== this.connection) {
      this.connection = connection
      this.guildId = guildId
      this.wire(connection)
    }
    if (connection.state.status !== VoiceConnectionStatus.Ready) this.setStatus('connecting')

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 20_000)
    } catch {
      if (this.connection === connection) {
        connection.destroy()
        this.teardown()
      }
      throw new AppError('voice.connectTimeout')
    }
    this.playback.attach(connection)
    this.setStatus('connected')
    this.checkEmpty()
  }

  /** Fades out (when something is playing), then disconnects and stops all playback. */
  async leave(fadeMs = 1500): Promise<void> {
    const connection = this.connection
    if (!connection) return
    this.leaving = true
    if (fadeMs > 0 && this.status === 'connected' && this.playback.core.layerCount > 0) {
      this.playback.fadeAll(fadeMs)
      await delay(fadeMs + 100)
    }
    if (connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy()
    this.teardown()
  }

  /** Called on every voice state change in any guild; drives auto-leave. */
  onVoiceStateUpdate(): void {
    this.checkEmpty()
    this.emit('changed')
  }

  private wire(connection: VoiceConnection): void {
    connection.on('stateChange', (oldState, newState) => {
      if (this.connection !== connection) return
      if (newState.status === VoiceConnectionStatus.Ready) {
        this.setStatus('connected')
        this.checkEmpty()
      } else if (
        (newState.status === VoiceConnectionStatus.Signalling || newState.status === VoiceConnectionStatus.Connecting) &&
        oldState.status === VoiceConnectionStatus.Ready &&
        !this.leaving
      ) {
        this.setStatus('reconnecting')
      } else {
        this.emit('changed')
      }
    })

    connection.on(VoiceConnectionStatus.Disconnected, (_oldState, newState) => {
      if (this.leaving || this.connection !== connection) return
      const closeCode = newState.reason === VoiceConnectionDisconnectReason.WebSocketClose ? newState.closeCode : null
      const action = classifyDisconnect(newState.reason, closeCode, connection.rejoinAttempts)
      void this.handleDisconnect(connection, action)
    })

    connection.on(VoiceConnectionStatus.Destroyed, () => {
      if (this.connection === connection) this.teardown()
    })

    connection.on('error', (error) => logger.error('Voice connection error', error))
  }

  private async handleDisconnect(connection: VoiceConnection, action: DisconnectAction): Promise<void> {
    if (action === 'wait-for-move') {
      try {
        // A move to another channel reconnects within a few seconds; a kick never does.
        await entersState(connection, VoiceConnectionStatus.Connecting, 5_000)
      } catch {
        if (this.connection === connection) this.endSession('voice.kicked')
      }
      return
    }
    if (action === 'rejoin') {
      this.setStatus('reconnecting')
      await delay((connection.rejoinAttempts + 1) * 5_000)
      if (this.connection === connection && connection.state.status === VoiceConnectionStatus.Disconnected) {
        connection.rejoin()
      }
      return
    }
    this.endSession('voice.lost')
  }

  private endSession(code: string): void {
    const connection = this.connection
    this.emit('toast', { level: 'info', code })
    if (connection && connection.state.status !== VoiceConnectionStatus.Destroyed) connection.destroy()
    this.teardown()
  }

  private teardown(): void {
    if (!this.connection && this.status === 'disconnected') return
    this.connection = null
    this.guildId = null
    this.leaving = false
    this.playback.stopAllNow()
    this.clearEmptyTimer()
    this.setStatus('disconnected')
  }

  private setStatus(status: VoiceStatus): void {
    this.status = status
    if (status === 'disconnected') {
      if (this.blockerId !== null) powerSaveBlocker.stop(this.blockerId)
      this.blockerId = null
    } else if (this.blockerId === null) {
      // Keep Windows from suspending the app while it is streaming to a session.
      this.blockerId = powerSaveBlocker.start('prevent-app-suspension')
    }
    this.emit('changed')
  }

  private checkEmpty(): void {
    const minutes = this.settings.get().autoLeaveMinutes
    const client = this.getClient()
    const channelId = this.connection?.joinConfig.channelId
    if (!this.connection || !channelId || !this.guildId || minutes <= 0 || this.status !== 'connected' || !client?.user) {
      this.clearEmptyTimer()
      return
    }
    const guild = client.guilds.cache.get(this.guildId)
    const botId = client.user.id
    const listeners =
      guild?.voiceStates.cache.filter((vs) => vs.channelId === channelId && vs.id !== botId && !vs.member?.user.bot).size ?? 0
    if (listeners > 0) {
      this.clearEmptyTimer()
    } else if (!this.emptyTimer) {
      this.emptyTimer = setTimeout(() => {
        this.emptyTimer = null
        this.emit('toast', { level: 'info', code: 'voice.autoLeft' })
        void this.leave(1500)
      }, minutes * 60_000)
    }
  }

  private clearEmptyTimer(): void {
    if (this.emptyTimer) clearTimeout(this.emptyTimer)
    this.emptyTimer = null
  }
}
