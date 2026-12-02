import {
  BeerSteinIcon,
  CastleTurretIcon,
  CloudLightningIcon,
  CoinsIcon,
  CrownIcon,
  DiceFiveIcon,
  FlameIcon,
  GhostIcon,
  MapTrifoldIcon,
  MoonIcon,
  MountainsIcon,
  MusicNotesIcon,
  ShieldIcon,
  SkullIcon,
  SparkleIcon,
  StorefrontIcon,
  SwordIcon,
  TentIcon,
  TreeEvergreenIcon,
  WavesIcon,
  type Icon
} from '@phosphor-icons/react'
import { TAB_ICONS, type TabIcon } from '@shared/types'

const ICONS: Record<TabIcon, Icon> = {
  castle: CastleTurretIcon,
  store: StorefrontIcon,
  beer: BeerSteinIcon,
  tree: TreeEvergreenIcon,
  skull: SkullIcon,
  swords: SwordIcon,
  crown: CrownIcon,
  ghost: GhostIcon,
  tent: TentIcon,
  music: MusicNotesIcon,
  mountain: MountainsIcon,
  waves: WavesIcon,
  flame: FlameIcon,
  moon: MoonIcon,
  shield: ShieldIcon,
  map: MapTrifoldIcon,
  sparkles: SparkleIcon,
  coins: CoinsIcon,
  storm: CloudLightningIcon,
  dice: DiceFiveIcon
}

export function tabIcon(name: string): Icon {
  return (TAB_ICONS as readonly string[]).includes(name) ? ICONS[name as TabIcon] : MusicNotesIcon
}

export const TAB_ICON_LIST = TAB_ICONS.map((name) => ({ name, Icon: ICONS[name] }))
