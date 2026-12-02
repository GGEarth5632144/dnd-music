import type { BotInfo } from '@shared/types'
import { AppError } from '../errors'

const API = 'https://discord.com/api/v10'

/** View Channels + Connect + Speak. */
export const BOT_PERMISSIONS = (1n << 10n) | (1n << 20n) | (1n << 21n)

export function inviteUrl(applicationId: string): string {
  const params = new URLSearchParams({
    client_id: applicationId,
    scope: 'bot applications.commands',
    permissions: BOT_PERMISSIONS.toString(),
    integration_type: '0'
  })
  return `https://discord.com/oauth2/authorize?${params.toString()}`
}

export function avatarUrl(userId: string, avatar: string | null | undefined): string | null {
  return avatar ? `https://cdn.discordapp.com/avatars/${userId}/${avatar}.png?size=128` : null
}

async function get<T>(path: string, token: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API}${path}`, {
      headers: { Authorization: `Bot ${token}`, 'User-Agent': 'DiscordBot (https://github.com/GGEarth5632144/dnd-music, 1.0)' },
      signal: AbortSignal.timeout(15_000)
    })
  } catch {
    throw new AppError('token.network')
  }
  if (response.status === 401) throw new AppError('token.invalid')
  if (!response.ok) throw new AppError('token.checkFailed', { status: response.status })
  return (await response.json()) as T
}

/** Checks a token against the Discord API without opening a gateway connection. */
export async function fetchBotInfo(token: string): Promise<BotInfo> {
  const user = await get<{ id: string; username: string; avatar: string | null; bot?: boolean }>('/users/@me', token)
  if (!user.bot) throw new AppError('token.notBot')
  const application = await get<{ id: string }>('/applications/@me', token)
  return {
    id: user.id,
    username: user.username,
    avatarUrl: avatarUrl(user.id, user.avatar),
    applicationId: application.id
  }
}
