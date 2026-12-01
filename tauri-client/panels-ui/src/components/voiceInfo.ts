import {
  Bot,
  Bug,
  Crown,
  Flame,
  Landmark,
  Martini,
  Mountain,
  Skull,
  User,
  type LucideIcon,
} from 'lucide-react';

/** The icons a voice in `voices.json` can name. An unknown name shows the person icon rather than nothing. */
const ICONS: Record<string, LucideIcon> = {
  user: User,
  mountain: Mountain,
  bug: Bug,
  bot: Bot,
  skull: Skull,
  flame: Flame,
  crown: Crown,
  martini: Martini,
  landmark: Landmark,
};

export const voiceIcon = (name: string | undefined): LucideIcon => ICONS[name ?? ''] ?? User;
