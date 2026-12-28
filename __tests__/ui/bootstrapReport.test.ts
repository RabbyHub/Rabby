import {
  BOOTSTRAP_REPORT_SAMPLE_RATE,
  readBootstrapReload,
  shouldReportBootstrap,
  writeBootstrapReload,
} from '@/ui/utils/bootstrapReport';

const reload = (sampled?: boolean) => ({
  attempts: 1,
  lastReloadAt: 1,
  ...(sampled === undefined ? {} : { sampled }),
});

beforeEach(() => {
  localStorage.clear();
});

// RABBY-5J6, RABBY-5N2 and RABBY-5MZ were a quarter of all Sentry events at
// full rate; they are now reported from a sample of page loads.
describe('shouldReportBootstrap', () => {
  it('samples a fifth of page loads', () => {
    expect(BOOTSTRAP_REPORT_SAMPLE_RATE).toBe(0.2);
    expect(shouldReportBootstrap(null, () => 0)).toBe(true);
    expect(shouldReportBootstrap(null, () => 0.1999)).toBe(true);
    expect(shouldReportBootstrap(null, () => 0.2)).toBe(false);
    expect(shouldReportBootstrap(null, () => 0.99)).toBe(false);
  });

  it('keeps the decision of the page that clicked Reload', () => {
    const random = jest.fn(() => 0.99);
    expect(shouldReportBootstrap(reload(true), random)).toBe(true);
    expect(shouldReportBootstrap(reload(false), () => 0)).toBe(false);
    expect(random).not.toHaveBeenCalled();
  });

  it('draws again for a reload record without a decision', () => {
    expect(shouldReportBootstrap(reload(), () => 0.1)).toBe(true);
    expect(shouldReportBootstrap(reload(), () => 0.5)).toBe(false);
  });

  it('reads the stored reload record by default', () => {
    writeBootstrapReload(reload(true));
    expect(shouldReportBootstrap(undefined, () => 0.99)).toBe(true);
  });
});

describe('bootstrap reload record', () => {
  it('round-trips through localStorage and can be cleared', () => {
    writeBootstrapReload({ ...reload(false), lastReloadError: 'failed' });
    expect(readBootstrapReload()).toEqual({
      attempts: 1,
      lastReloadAt: 1,
      sampled: false,
      lastReloadError: 'failed',
    });
    writeBootstrapReload(null);
    expect(readBootstrapReload()).toBeNull();
  });

  it('ignores a record it cannot parse', () => {
    localStorage.setItem('bootstrapReload', '{');
    expect(readBootstrapReload()).toBeNull();
  });
});
