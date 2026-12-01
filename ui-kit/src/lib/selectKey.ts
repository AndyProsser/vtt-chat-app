/**
 * Radix Select cannot hold an empty string as a value (it means "nothing chosen" to it), so an option whose
 * value is `''` is stored under this key and mapped back on the way out.
 */
export const EMPTY_KEY = '__empty__';

/** The value as the Radix list sees it. */
export const toKey = (value: string): string => (value === '' ? EMPTY_KEY : value);

/** The value as the caller sees it. */
export const fromKey = (key: string): string => (key === EMPTY_KEY ? '' : key);
