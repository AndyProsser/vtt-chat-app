import { useServerDown } from '../hooks/useServerDown.js';
import { SERVER_DOWN_TEXT } from '../consts/server.js';

export function ServerDownBanner() {
  if (!useServerDown()) return null;
  return (
    <div className="vtt-server-down" role="alert">
      <b>{SERVER_DOWN_TEXT.title}</b> {SERVER_DOWN_TEXT.detail}
    </div>
  );
}
