import { Bot, Bug, Crown, Flame, Landmark, Martini, Mountain, Skull, User } from 'lucide-react';

import { VOICES } from '../lib/commands.js';

export const VOICE_ICON: Record<(typeof VOICES)[number], typeof User> = {
  normal: User,
  giant: Mountain,
  imp: Bug,
  robot: Bot,
  demon: Skull,
  dragon: Flame,
  god: Crown,
  drunk: Martini,
  authoritative: Landmark,
};

export const VOICE_TIP: Record<(typeof VOICES)[number], string> = {
  normal: 'Your own voice',
  giant: 'Giant: slow and deep',
  imp: 'Imp: small and shrill',
  robot: 'Robot: metallic',
  demon: 'Demon: low and growling',
  dragon: 'Dragon: vast, rumbling, echoing',
  god: 'Voice of God: booming and layered, in a great hall',
  drunk: 'Drunk: swaying and slurred',
  authoritative: 'Authoritative: firm, lower, with a touch of room',
};
