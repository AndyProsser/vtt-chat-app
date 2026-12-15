/**
 * A phone or tablet. iPadOS asks for the desktop site and sends a Macintosh user agent, so a "Mac" that reports more
 * than one touch point is an iPad. (A copy of the web app's `isMobile`: this page is its own bundle.)
 */
export function isMobile(userAgent: string, maxTouchPoints = 0): boolean {
  if (/android|iphone|ipad|ipod|mobile/i.test(userAgent)) return true;
  return /macintosh/i.test(userAgent) && maxTouchPoints > 1;
}
