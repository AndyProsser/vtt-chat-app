import { DropdownMenu } from '@radix-ui/themes';
import { useEffect, useState } from 'react';

import { isMobile } from '../lib/device.js';
import { checkSignedIn } from '../lib/session.js';

/** The pages a signed-in or signed-out visitor can reach, in the order the menu and the nav list them. */
function siteLinks(
  signedIn: boolean,
  current: string,
): { href: string; label: string; current: boolean }[] {
  const link = (href: string, label: string, id: string) => ({
    href,
    label,
    current: current === id,
  });
  return [
    ...(signedIn ? [link('/app', 'Chat', 'chat'), link('/download', 'Download', 'download')] : []),
    ...(signedIn ? [link('/account', 'Account', 'account')] : []),
    link('/help', 'Help', 'help'),
    link('/status', 'Status', 'status'),
  ];
}

/**
 * The page header every page shares: the app's logo, its name, and where to go next. On a phone the links are the
 * burger menu the chat has (Andy, 2026-12-15). (A copy of the web app's header: this page is its own bundle.)
 */
export function SiteHeader({
  current,
}: {
  current: 'chat' | 'download' | 'account' | 'status' | 'other';
}) {
  // Chat, Download and Account are for signed-in visitors only.
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    void checkSignedIn().then(setSignedIn);
  }, []);
  const links = siteLinks(signedIn, current);
  const phone = isMobile(navigator.userAgent, navigator.maxTouchPoints);
  return (
    <header className="site-header">
      <a className="site-brand" href="/">
        <img src="/app-icon-192.png" alt="" width="36" height="36" />
        VTT Chat
      </a>
      {phone ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger>
            <button type="button" className="site-burger" aria-label="Menu">
              <svg
                viewBox="0 0 24 24"
                width="22"
                height="22"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M4 7h16M4 12h16M4 17h16" />
              </svg>
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end">
            {links.map((l) => (
              <DropdownMenu.Item key={l.href} asChild>
                <a href={l.href} aria-current={l.current ? 'page' : undefined}>
                  {l.label}
                </a>
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      ) : (
        <nav className="site-nav" aria-label="Site">
          {links
            .filter((l) => l.href !== '/help')
            .map((l) => (
              <a key={l.href} href={l.href} aria-current={l.current ? 'page' : undefined}>
                {l.label}
              </a>
            ))}
        </nav>
      )}
    </header>
  );
}
