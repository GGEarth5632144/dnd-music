import {
  Beer,
  Castle,
  Coins,
  Crown,
  Flame,
  Ghost,
  Map,
  Moon,
  Mountain,
  Music,
  Shield,
  Skull,
  Sparkles,
  Store,
  Swords,
  Tent,
  TreePine,
  Waves,
  type LucideIcon
} from 'lucide-react'
import { TAB_ICONS, type TabIcon } from '@shared/types'

const ICONS: Record<TabIcon, LucideIcon> = {
  castle: Castle,
  store: Store,
  beer: Beer,
  tree: TreePine,
  skull: Skull,
  swords: Swords,
  crown: Crown,
  ghost: Ghost,
  tent: Tent,
  music: Music,
  mountain: Mountain,
  waves: Waves,
  flame: Flame,
  moon: Moon,
  shield: Shield,
  map: Map,
  sparkles: Sparkles,
  coins: Coins
}

export function tabIcon(name: string): LucideIcon {
  return (TAB_ICONS as readonly string[]).includes(name) ? ICONS[name as TabIcon] : Music
}

export const TAB_ICON_LIST = TAB_ICONS.map((name) => ({ name, Icon: ICONS[name] }))
