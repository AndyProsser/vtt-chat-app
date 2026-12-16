import type { ReactNode } from 'react';

import type { ServerFeatures } from '@vtt-chat-app/shared';

import { useServerFeatures } from '../hooks/useServerFeatures.js';

/**
 * Draws its children only when the server runs the feature. Hidden means gone: no disabled control and no
 * "ask your operator", so a server without AI or recording shows no sign that they exist.
 */
export function ServerFeature({
  need,
  children,
}: {
  need: keyof ServerFeatures;
  children: ReactNode;
}) {
  const features = useServerFeatures();
  return features[need] ? <>{children}</> : null;
}
