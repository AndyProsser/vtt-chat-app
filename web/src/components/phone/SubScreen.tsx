import { Flex, Heading } from '@radix-ui/themes';
import type { ReactNode } from 'react';

import { BackButton } from '../BackButton.js';

/**
 * A page that replaces the tab content: a Back button and a title over the content, and optionally something at the
 * right of the title. `fill` is for a page that lays out its own height (a list that scrolls above a pinned button):
 * the content gets the rest of the page, and the page itself scrolls only if even that does not fit.
 */
export function SubScreen({
  title,
  onBack,
  actions,
  fill = false,
  children,
}: {
  title: string;
  onBack: () => void;
  actions?: ReactNode;
  fill?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={`phone-pad phone-subscreen${fill ? ' phone-subscreen-fill' : ''}`}
      aria-label={title}
    >
      <Flex align="center" gap="2" mb="3">
        <BackButton onClick={onBack} />
        <Heading size="5" as="h2" style={{ flex: 1, minWidth: 0 }}>
          {title}
        </Heading>
        {actions}
      </Flex>
      {fill ? <div className="phone-subscreen-body">{children}</div> : children}
    </section>
  );
}
