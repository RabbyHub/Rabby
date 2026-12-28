import { readFileSync } from 'fs';
import { resolve } from 'path';
import { matchRoutes } from 'react-router';
import { mainRoutes } from '@/ui/router/routes';

// The table imports the first-paint pages eagerly. Matching paths needs none of
// them.
jest.mock('@/ui/views/Dashboard', () => ({ default: () => null }));
jest.mock('@/ui/views/SortHat', () => ({ default: () => null }));
jest.mock('@/ui/views/Unlock', () => ({ default: () => null }));

// Outside the desktop UI, AddressBackup navigates to
// `/settings/address-backup/${path}` after the password check. The target is
// built at runtime, so nothing else notices when one of those routes goes
// missing: the user authenticates and lands on an empty page.
const read = (file: string) =>
  readFileSync(resolve(__dirname, '../../src/ui/views', file), 'utf8');

describe('address backup routes', () => {
  const backup = read('AddressDetail/AddressBackup.tsx');

  const backupTypes = [
    ...new Set(
      [...backup.matchAll(/handleBackup\(\s*'([a-z-]+)'\s*\)/g)].map(
        (m) => m[1]
      )
    ),
  ];

  test('AddressBackup still builds its target from the backup type', () => {
    expect(backup).toContain('navigate(`/settings/address-backup/${path}`');
    expect(backupTypes.sort()).toEqual(['mneonics', 'private-key']);
  });

  test.each(backupTypes)(
    'a private route matches /settings/address-backup/%s',
    (type) => {
      const matches = matchRoutes(
        mainRoutes.private,
        `/settings/address-backup/${type}`
      );
      expect(matches?.[0].route.path).toBe(`/settings/address-backup/${type}`);
    }
  );
});
