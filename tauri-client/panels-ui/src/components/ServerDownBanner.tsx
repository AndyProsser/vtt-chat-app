import { ServerOff } from 'lucide-react';

import { useServerDown } from '../hooks/useServerDown.js';
import { SERVER_DOWN_TEXT } from '../consts/server.js';

export function ServerDownBanner() {
  if (!useServerDown()) return null;
  return (
    <div className="vtt-server-down" role="alert">
      <ServerOff size={20} aria-hidden />
      <div>
        <b className="vtt-server-down-title">{SERVER_DOWN_TEXT.title}</b>
        <span className="vtt-server-down-detail">{SERVER_DOWN_TEXT.detail}</span>
      </div>
    </div>
  );
}
