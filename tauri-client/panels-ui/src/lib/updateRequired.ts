import type { VersionCheck } from './tauriBridge.js';

/**
 * Why the app must stop and be updated: `older` (the app is behind the server's MAJOR.MINOR), `refused`
 * (the live connection was refused with `update_required`), or `newer` (the app is ahead of the server,
 * which only the operator can fix). Patch drift and an unreadable version never block.
 */
export type UpdateRequired = 'older' | 'newer' | 'refused';

export function updateRequired(
  check: VersionCheck | undefined,
  refused: boolean,
): UpdateRequired | undefined {
  if (check?.serverVersion && check.relation === 'appOlder') return 'older';
  if (refused) return 'refused';
  if (check?.serverVersion && check.relation === 'appNewer') return 'newer';
  return undefined;
}

const plain = (version: string) => version.split(/[-+]/)[0];

export function updateRequiredText(kind: UpdateRequired, check: VersionCheck | undefined): string {
  if (kind === 'older' && check?.serverVersion) {
    return `Your server runs ${plain(check.serverVersion)} and this app is ${plain(check.appVersion)}. Update the app to carry on.`;
  }
  if (kind === 'newer' && check?.serverVersion) {
    return `This app (${plain(check.appVersion)}) is newer than your server (${plain(check.serverVersion)}). Ask whoever runs your server to update it.`;
  }
  return 'Your server and this app speak different versions. Update the app to reconnect.';
}
