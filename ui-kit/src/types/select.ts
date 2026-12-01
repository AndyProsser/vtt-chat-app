import type { ReactNode } from 'react';

/** One choice in a `Select`. */
export interface SelectOption {
  /** What the caller gets back. `''` is allowed ("no choice"). */
  value: string;
  /** The name shown in the list and in the closed control. */
  label: string;
  /** A small picture before the name, in the list and in the closed control. */
  icon?: ReactNode;
  /** A second, quieter line under the name in the list only (the closed control shows just the name). */
  description?: string;
  disabled?: boolean;
}
