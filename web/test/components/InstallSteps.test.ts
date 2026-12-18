// @vitest-environment jsdom
import { Theme } from '@radix-ui/themes';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import { InstallSteps } from '../../src/components/InstallSteps.js';
import { INSTALL_GUIDE_URL, LINUX_GUIDES } from '../../src/consts/installGuide.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('the install steps', () => {
  it('points the AppImage command at this server, never at GitHub', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const appImage = LINUX_GUIDES.find((g) => g.id === 'appimage')!;
    await act(async () => {
      createRoot(host).render(
        createElement(Theme, null, createElement(InstallSteps, { guide: appImage })),
      );
    });
    expect(host.textContent).toContain(
      `curl -fsSL ${window.location.origin}/help/scripts/install-appimage.sh | bash`,
    );
    expect(host.querySelectorAll('ol > li')).toHaveLength(1);
    expect(host.textContent).toContain('libayatana-appindicator3-1');
    expect(host.textContent).toContain('libappindicator-gtk3');
    expect(host.textContent).toContain('no sudo');
    expect(host.textContent).not.toMatch(/github/i);
    expect(host.textContent).not.toContain('__SERVER__');
  });
  it('links the full install guide to this server’s own help page', () => {
    expect(INSTALL_GUIDE_URL).toBe('/help/install');
  });
});
