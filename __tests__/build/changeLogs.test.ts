import { readdirSync } from 'fs';
import path from 'path';

const changeLogsRoot = path.resolve(__dirname, '../../changeLogs');

const noteFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return noteFiles(path.join(dir, entry.name));
    return entry.name.endsWith('.md') ? [entry.name] : [];
  });

test('changeLogs keeps notes for one release only, since a build reads just its own version', () => {
  expect(new Set(noteFiles(changeLogsRoot)).size).toBeLessThanOrEqual(1);
});
