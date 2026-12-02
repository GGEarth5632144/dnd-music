type Key =
  | 'noPermission'
  | 'notInVoice'
  | 'joined'
  | 'left'
  | 'botNotInVoice'
  | 'joinFailed'
  | 'cannotJoin'
  | 'cannotSpeak'
  | 'timeout'

const MESSAGES: Record<'th' | 'en', Record<Key, string>> = {
  th: {
    noPermission: 'คุณไม่มีสิทธิ์สั่ง bot ตัวนี้ (ต้องเป็นเจ้าของ bot หรือมี role ที่ DM ตั้งไว้)',
    notInVoice: 'เข้าห้อง voice ก่อน แล้วค่อยพิมพ์ /join',
    joined: 'เข้าห้อง {channel} แล้ว เลือกเพลงในแอปได้เลย',
    left: 'ออกจากห้องแล้ว',
    botNotInVoice: 'bot ไม่ได้อยู่ในห้อง voice',
    joinFailed: 'เข้าห้องไม่สำเร็จ ลองใหม่อีกครั้ง',
    cannotJoin: 'bot ไม่มีสิทธิ์เข้าห้องนี้ หรือห้องเต็ม',
    cannotSpeak: 'bot ไม่มีสิทธิ์พูด (Speak) ในห้องนี้',
    timeout: 'เชื่อมต่อเสียงไม่ทันเวลา ลองใหม่อีกครั้ง'
  },
  en: {
    noPermission: 'You are not allowed to control this bot (bot owner or a DM role set in the app only).',
    notInVoice: 'Join a voice channel first, then use /join.',
    joined: 'Joined {channel}. Pick music in the app.',
    left: 'Left the voice channel.',
    botNotInVoice: 'The bot is not in a voice channel.',
    joinFailed: 'Could not join. Please try again.',
    cannotJoin: 'The bot cannot join this channel (missing permission or the channel is full).',
    cannotSpeak: 'The bot is not allowed to speak in this channel.',
    timeout: 'The voice connection timed out. Please try again.'
  }
}

export function botMessage(locale: string, key: Key, params: Record<string, string> = {}): string {
  const lang = locale.toLowerCase().startsWith('th') ? 'th' : 'en'
  return MESSAGES[lang][key].replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? '')
}

export function messageKeyForError(code: string): Key {
  switch (code) {
    case 'voice.cannotJoin':
      return 'cannotJoin'
    case 'voice.cannotSpeak':
      return 'cannotSpeak'
    case 'voice.connectTimeout':
      return 'timeout'
    default:
      return 'joinFailed'
  }
}
