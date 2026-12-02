import { EventEmitter } from 'node:events'
import {
  ChannelType,
  Client,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  MessageFlags,
  SlashCommandBuilder,
  Team,
  type Guild,
  type GuildMember,
  type Interaction,
  type VoiceChannel
} from 'discord.js'
import type { AppState, BotInfo, BotStatus, GuildInfo, Toast } from '@shared/types'
import { AppError, isAppError } from '../errors'
import { logger } from '../logger'
import type { SettingsService } from '../settings'
import { botMessage, messageKeyForError } from './messages'
import type { VoiceService } from './voice'

const COMMANDS = [
  new SlashCommandBuilder()
    .setName('join')
    .setDescription('Join the voice channel you are in')
    .setDescriptionLocalizations({ th: 'ให้ bot เข้าห้อง voice ที่คุณอยู่' })
    .setContexts(InteractionContextType.Guild)
    .toJSON(),
  new SlashCommandBuilder()
    .setName('leave')
    .setDescription('Leave the voice channel')
    .setDescriptionLocalizations({ th: 'ให้ bot ออกจากห้อง voice' })
    .setContexts(InteractionContextType.Guild)
    .toJSON()
]

const RETRY_DELAY_MS = 30_000

/** Runs the DM's own Discord bot inside the app: login, slash commands, permissions and guild data. */
export class BotService extends EventEmitter<{ changed: []; toast: [Toast] }> {
  private client: Client | null = null
  private status: BotStatus = 'no-token'
  private info: BotInfo | null = null
  private errorCode: string | null = null
  private owners = new Set<string>()
  private retryTimer: NodeJS.Timeout | null = null
  private voice: VoiceService | null = null

  constructor(private readonly settings: SettingsService) {
    super()
  }

  bindVoice(voice: VoiceService): void {
    this.voice = voice
  }

  getClient(): Client | null {
    return this.client
  }

  snapshot(): AppState['bot'] {
    return {
      status: this.status,
      info: this.info,
      errorCode: this.errorCode,
      guilds: this.guilds(),
      ownerVoice: this.ownerVoice()
    }
  }

  async start(token: string): Promise<void> {
    // Report "connecting" right away so the UI never mistakes a starting bot for a missing token.
    this.status = 'connecting'
    this.errorCode = null
    this.emit('changed')
    await this.teardownClient()

    const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] })
    this.client = client
    const refresh = (): boolean => this.emit('changed')

    client.once(Events.ClientReady, (ready) => {
      void (async () => {
        try {
          const application = await ready.application.fetch()
          const owner = application.owner
          this.owners = new Set(owner instanceof Team ? owner.members.map((m) => m.id) : owner ? [owner.id] : [])
          this.info = {
            id: ready.user.id,
            username: ready.user.username,
            avatarUrl: ready.user.displayAvatarURL({ size: 128 }),
            applicationId: application.id
          }
          await Promise.all(ready.guilds.cache.map((guild) => this.registerCommands(guild)))
        } catch (error) {
          logger.error('Bot ready handler failed', error)
        }
        this.status = 'online'
        logger.info(`Bot online as ${ready.user.tag} in ${ready.guilds.cache.size} server(s)`)
        refresh()
      })()
    })
    client.on(Events.GuildCreate, (guild) => {
      void this.registerCommands(guild)
      refresh()
    })
    client.on(Events.GuildDelete, refresh)
    client.on(Events.GuildUpdate, refresh)
    client.on(Events.ChannelCreate, refresh)
    client.on(Events.ChannelDelete, refresh)
    client.on(Events.ChannelUpdate, refresh)
    client.on(Events.GuildRoleCreate, refresh)
    client.on(Events.GuildRoleDelete, refresh)
    client.on(Events.GuildRoleUpdate, refresh)
    client.on(Events.VoiceStateUpdate, () => this.voice?.onVoiceStateUpdate())
    client.on(Events.InteractionCreate, (interaction) => void this.handleInteraction(interaction))
    client.on(Events.ShardReconnecting, () => {
      this.status = 'connecting'
      refresh()
    })
    client.on(Events.ShardResume, () => {
      if (this.info) this.status = 'online'
      refresh()
    })
    client.on(Events.Error, (error) => logger.error('Discord client error', error))

    try {
      await client.login(token)
    } catch (error) {
      const invalid = (error as { code?: string }).code === 'TokenInvalid'
      logger.error('Bot login failed', error)
      this.status = 'error'
      this.errorCode = invalid ? 'token.invalid' : 'bot.loginFailed'
      void client.destroy()
      if (this.client === client) this.client = null
      refresh()
      if (!invalid) this.scheduleRetry(token)
      throw new AppError(this.errorCode)
    }
  }

  async stop(): Promise<void> {
    await this.teardownClient()
    this.status = 'no-token'
    this.errorCode = null
    this.emit('changed')
  }

  private async teardownClient(): Promise<void> {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    await this.voice?.leave(0)
    const client = this.client
    this.client = null
    this.info = null
    this.owners.clear()
    if (client) await client.destroy()
  }

  /** Bot owner (or any member of the owning team) and members holding a DM role chosen in settings. */
  isAuthorized(member: GuildMember): boolean {
    if (this.owners.has(member.id)) return true
    const roles = this.settings.get().dmRoleIds
    return roles.length > 0 && member.roles.cache.some((role) => roles.includes(role.id))
  }

  ownerVoice(): { guildId: string; channelId: string } | null {
    if (!this.client?.isReady()) return null
    for (const guild of this.client.guilds.cache.values()) {
      for (const ownerId of this.owners) {
        const channelId = guild.voiceStates.cache.get(ownerId)?.channelId
        if (channelId) return { guildId: guild.id, channelId }
      }
    }
    return null
  }

  guilds(): GuildInfo[] {
    if (!this.client?.isReady()) return []
    return [...this.client.guilds.cache.values()].map((guild) => ({
      id: guild.id,
      name: guild.name,
      iconUrl: guild.iconURL({ size: 64 }),
      voiceChannels: [...guild.channels.cache.values()]
        .filter((c): c is VoiceChannel => c.type === ChannelType.GuildVoice)
        .sort((a, b) => a.rawPosition - b.rawPosition)
        .map((c) => ({ id: c.id, name: c.name, joinable: c.joinable, speakable: c.speakable })),
      roles: [...guild.roles.cache.values()]
        .filter((r) => r.id !== guild.id && !r.managed)
        .sort((a, b) => b.position - a.position)
        .map((r) => ({ id: r.id, name: r.name, color: r.hexColor }))
    }))
  }

  private scheduleRetry(token: string): void {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.start(token).catch(() => undefined)
    }, RETRY_DELAY_MS)
  }

  private async registerCommands(guild: Guild): Promise<void> {
    try {
      await guild.commands.set(COMMANDS)
    } catch (error) {
      // Usually the bot was invited without the applications.commands scope; the app buttons still work.
      logger.warn(`Could not register slash commands in ${guild.name}`, error)
    }
  }

  private async handleInteraction(interaction: Interaction): Promise<void> {
    if (!interaction.isChatInputCommand() || !interaction.inCachedGuild()) return
    const locale = interaction.locale
    try {
      if (!this.isAuthorized(interaction.member)) {
        await interaction.reply({ content: botMessage(locale, 'noPermission'), flags: MessageFlags.Ephemeral })
        return
      }
      // Joining can take longer than Discord's 3 second reply window, so acknowledge first.
      await interaction.deferReply({ flags: MessageFlags.Ephemeral })
      if (interaction.commandName === 'join') {
        const channel = interaction.member.voice.channel
        if (!channel) {
          await interaction.editReply(botMessage(locale, 'notInVoice'))
          return
        }
        try {
          await this.voice?.join(interaction.guildId, channel.id)
          await interaction.editReply(botMessage(locale, 'joined', { channel: `<#${channel.id}>` }))
        } catch (error) {
          const code = isAppError(error) ? error.code : 'voice.failed'
          await interaction.editReply(botMessage(locale, messageKeyForError(code)))
        }
      } else if (interaction.commandName === 'leave') {
        if (!this.voice?.isIn(interaction.guildId)) {
          await interaction.editReply(botMessage(locale, 'botNotInVoice'))
          return
        }
        await this.voice.leave()
        await interaction.editReply(botMessage(locale, 'left'))
      }
    } catch (error) {
      logger.error(`Slash command /${interaction.commandName} failed`, error)
    }
  }
}
