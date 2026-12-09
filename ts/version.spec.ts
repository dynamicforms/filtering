import packageJson from '../package.json';

import { VERSION } from './version';

describe('version', () => {
  it('matches package.json', () => {
    expect(VERSION).toBe(packageJson.version);
  });
});
