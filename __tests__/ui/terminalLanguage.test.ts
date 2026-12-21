import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { LANGS } from 'consts';
import Language from '@/ui/terminal/pages/More/Language';
import { preferenceActions } from '@/ui/state/preference';
import { addResourceBundle, changeLanguage } from '@/i18n';
import { message } from 'antd';

jest.mock('consts', () => ({
  LANGS: jest.requireActual('../../_raw/locales/index.json'),
}));
jest.mock('antd', () => ({ message: { error: jest.fn() } }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
jest.mock('@/ui/state/preference', () => ({
  preferenceActions: { switchLocale: jest.fn(), setField: jest.fn() },
}));
jest.mock('@/i18n', () => ({
  addResourceBundle: jest.fn(),
  changeLanguage: jest.fn(),
}));
jest.mock('@/ui/wallet', () => ({
  wallet: { getLocale: jest.fn().mockResolvedValue('en') },
}));

test('all extension languages are available, and a failed save restores the persisted locale', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  const previous = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  try {
    act(() => root.render(createElement(Language)));
    const options = Array.from(container.querySelectorAll('button'));
    expect(container.querySelector('h2')).toBeNull();
    expect(options.map(({ lang, textContent }) => [lang, textContent])).toEqual(
      LANGS.map(({ code, name }) => [code, name])
    );
    expect(options.every((button) => !button.disabled)).toBe(true);
    expect(options[0].getAttribute('aria-pressed')).toBe('true');
    await act(async () => options[0].click());
    expect(preferenceActions.switchLocale).not.toHaveBeenCalled();
    await act(async () => options[1].click());
    expect(addResourceBundle).toHaveBeenCalledWith('zh-CN');
    expect(preferenceActions.switchLocale).toHaveBeenCalledWith('zh-CN');
    (preferenceActions.switchLocale as jest.Mock).mockRejectedValueOnce(
      new Error('failed')
    );
    await act(async () => options[2].click());
    expect(changeLanguage).toHaveBeenCalledWith('en');
    expect(preferenceActions.setField).toHaveBeenCalledWith({ locale: 'en' });
    expect(message.error).toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
