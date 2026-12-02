export interface DeviceInfo {
  /** "Ubuntu", "Windows", "macOS", "iOS 18", "Android 12"; the version only when the agent really carries it. */
  os: string | null;
  /** "Firefox 160", "Edge 158"; null for the desktop app. */
  browser: string | null;
  /** "PC", "iPhone", "iPad", "Samsung Galaxy", "Android phone"; null when it cannot be told. */
  kind: string | null;
}

const NONE: DeviceInfo = { os: null, browser: null, kind: null };
const MAX_AGENT = 512;

const major = (version: string | undefined): string | null => version?.match(/^\d+/)?.[0] ?? null;

/**
 * What a sign-in request's `User-Agent` tells us about the device, for the Devices list. Best effort and
 * deliberately modest: browsers freeze or hide some versions (Windows 11 reads as 10, macOS as 10.15), so
 * those are left off rather than guessed. Nothing is stored beyond these three short strings.
 */
export function parseDeviceInfo(userAgent: string | undefined): DeviceInfo {
  const ua = userAgent?.slice(0, MAX_AGENT).trim();
  if (!ua) return { ...NONE };

  // The desktop app sends `vtt-chat-app/<version> (<OS and version>; <arch>)`.
  const app = ua.match(/^vtt-chat-app\/[\d.]+(?:-[\w.]+)?(?: \(([^;)]+)(?:;[^)]*)?\))?/);
  if (app) return { os: app[1]?.trim() || null, browser: null, kind: null };

  let browser: string | null = null;
  const pick = (name: string, re: RegExp) => {
    const v = major(ua.match(re)?.[1]);
    return v ? `${name} ${v}` : null;
  };
  browser =
    pick('Edge', /Edg(?:e|A|iOS)?\/([\d.]+)/) ??
    pick('Firefox', /(?:Firefox|FxiOS)\/([\d.]+)/) ??
    pick('Opera', /OPR\/([\d.]+)/) ??
    pick('Chrome', /(?:Chrome|CriOS)\/([\d.]+)/) ??
    (/Safari\//.test(ua) ? pick('Safari', /Version\/([\d.]+)/) : null);

  let os: string | null = null;
  let kind: string | null = null;
  const ios = ua.match(/(iPhone|iPad|iPod).*?OS (\d+)[_\d]*/);
  const android = ua.match(/Android (\d+)/);
  if (ios) {
    os = `iOS ${ios[2]}`;
    kind = ios[1] === 'iPad' ? 'iPad' : 'iPhone';
  } else if (android) {
    os = `Android ${android[1]}`;
    const model = ua.match(/Android [\d.]+; ([^;)]+)/)?.[1]?.trim() ?? '';
    kind = /^SM-/.test(model)
      ? 'Samsung Galaxy'
      : /Mobile/.test(ua)
        ? 'Android phone'
        : 'Android tablet';
  } else if (/Windows NT/.test(ua)) {
    os = 'Windows';
    kind = 'PC';
  } else if (/Macintosh|Mac OS X/.test(ua)) {
    os = 'macOS';
    kind = 'PC';
  } else if (/Ubuntu/.test(ua)) {
    os = 'Ubuntu';
    kind = 'PC';
  } else if (/CrOS/.test(ua)) {
    os = 'ChromeOS';
    kind = 'PC';
  } else if (/Linux|X11/.test(ua)) {
    os = 'Linux';
    kind = 'PC';
  }

  return browser || os ? { os, browser, kind } : { ...NONE };
}
