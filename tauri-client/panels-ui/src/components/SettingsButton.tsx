import { Popover } from '@radix-ui/themes';
import { Settings } from 'lucide-react';

import { SettingsContent } from './SettingsWindow.js';
import { ToolButton } from './ToolButton.js';

/**
 * The cog at the right of the top bar: drops the Settings panel down from the bar (profile, appearance,
 * audio, notifications, and the DM's connection quality). There is no
 * Quit here: the app is meant to run all the time, and quitting is the tray icon's job.
 */
export function SettingsButton() {
  return (
    <Popover.Root>
      <Popover.Trigger>
        <ToolButton label="Settings" className="vtt-cog">
          <Settings size={15} />
        </ToolButton>
      </Popover.Trigger>
      <Popover.Content
        size="1"
        align="end"
        className="vtt-settings-pop"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <SettingsContent />
      </Popover.Content>
    </Popover.Root>
  );
}
