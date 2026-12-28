import { act, renderHook, waitFor } from '@testing-library/react';
import { RiskType, useAddressRisks } from '@/ui/hooks/useAddressRisk';
import { useSendTokenRisks } from '@/ui/views/SendToken/useSendTokenRisks';

const mockWallet = {
  openapi: {
    addrDesc: jest.fn(),
    hasTransferAllChain: jest.fn(),
    checkTokenDepositForbidden: jest.fn(),
    checkSpoofing: jest.fn(),
  },
  getCexId: jest.fn(),
};
const mockEmpty: never[] = [];
const mockDispatch = {
  accountToDisplay: { getAllAccountsToDisplay: jest.fn() },
};
const mockT = (key: string) => key;
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: mockT }) }));
jest.mock('consts', () => ({ KEYRING_CLASS: {} }));
jest.mock('@/ui/store', () => ({
  useRabbySelector: () => mockEmpty,
  useRabbyDispatch: () => mockDispatch,
}));
jest.mock('@/ui/state/exchange', () => ({ useExchangeStore: () => mockEmpty }));
jest.mock('@/ui/utils', () => ({
  useWallet: () => mockWallet,
  isSameAddress: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
}));

const { openapi } = mockWallet;
const initialProps = {
  fromAddress: '0x' + '1'.repeat(40),
  toAddress: '0x' + '2'.repeat(40),
  accountType: 'test',
  chainId: 'eth',
  tokenId: 'eth',
  hasPositiveTips: false,
};
const otherAddress = '0x' + '3'.repeat(40);
const scam = 'page.selectToAddress.riskAlert.riskType.risks.scamAddress';
const noSend = 'page.selectToAddress.riskAlert.riskType.risks.noSend';

function delaySpoofingCheck() {
  let resolve!: (result: { is_spoofing: boolean }) => void;
  openapi.checkSpoofing.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    })
  );
  return (hit: boolean) => act(async () => resolve({ is_spoofing: hit }));
}

beforeEach(() => {
  jest.resetAllMocks();
  openapi.addrDesc.mockResolvedValue({ desc: {} });
  openapi.hasTransferAllChain.mockResolvedValue({ has_transfer: true });
  openapi.checkTokenDepositForbidden.mockResolvedValue({});
  openapi.checkSpoofing.mockResolvedValue({ is_spoofing: false });
});

it('requires fresh consent when a late spoofing result replaces a first-transfer warning', async () => {
  const finish = delaySpoofingCheck();
  openapi.hasTransferAllChain.mockResolvedValue({ has_transfer: false });
  const { result } = renderHook(useSendTokenRisks, { initialProps });
  expect(openapi.checkSpoofing).toHaveBeenCalledWith({
    from: initialProps.fromAddress,
    to: initialProps.toAddress,
  });
  await waitFor(() =>
    expect(result.current.mostImportantRisks[0]?.value).toBe(noSend)
  );
  act(() => result.current.setChecked(true));
  expect(result.current.canSubmit).toBe(false);
  await finish(true);
  expect(result.current.mostImportantRisks[0].value).toBe(scam);
  expect(result.current.checked).toBe(false);
  expect(result.current.canSubmit).toBe(false);
  act(() => result.current.setChecked(true));
  expect(result.current.canSubmit).toBe(true);
  act(() => result.current.setChecked(false));
  expect(result.current.canSubmit).toBe(false);
});

it('keeps the scam warning for trusted recipients and resets consent on transfer changes', async () => {
  openapi.checkSpoofing.mockResolvedValue({ is_spoofing: true });
  openapi.hasTransferAllChain.mockResolvedValue({ has_transfer: false });
  let props = {
    ...initialProps,
    hasPositiveTips: true,
    tokenRisk: 'token warning',
  };
  const { result, rerender } = renderHook(useSendTokenRisks, {
    initialProps: props,
  });
  await waitFor(() =>
    expect(result.current.mostImportantRisks[0]?.value).toBe(scam)
  );
  for (const change of [
    { chainId: 'bsc' },
    { tokenId: 'other' },
    { accountType: 'other' },
    { fromAddress: otherAddress },
    { toAddress: initialProps.fromAddress },
  ]) {
    act(() => result.current.setChecked(true));
    await waitFor(() => expect(result.current.canSubmit).toBe(true), {
      timeout: 2000,
    });
    props = { ...props, ...change };
    rerender(props);
    expect(result.current.checked).toBe(false);
    expect(result.current.canSubmit).toBe(false);
    await waitFor(() =>
      expect(result.current.mostImportantRisks[0]?.value).toBe(scam)
    );
  }
  expect(openapi.checkSpoofing).toHaveBeenCalledTimes(3);
});

it.each(['fromAddress', 'toAddress'])(
  'ignores an old response after switching %s',
  async (field) => {
    const finishOld = delaySpoofingCheck();
    const finishNew = delaySpoofingCheck();
    const { result, rerender } = renderHook(useSendTokenRisks, {
      initialProps,
    });
    rerender({ ...initialProps, [field]: otherAddress });
    expect(result.current.canSubmit).toBe(false);
    await finishNew(true);
    await finishOld(false);
    expect(result.current.mostImportantRisks[0]?.value).toBe(scam);
    expect(result.current.canSubmit).toBe(false);
  }
);

it('does not let the previous recipient clear the current first-transfer warning', async () => {
  let finishOld!: (response: { has_transfer: boolean }) => void;
  openapi.hasTransferAllChain
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finishOld = resolve;
      })
    )
    .mockResolvedValueOnce({ has_transfer: false });
  const { result, rerender } = renderHook(useSendTokenRisks, { initialProps });
  await waitFor(() => expect(openapi.hasTransferAllChain).toHaveBeenCalled(), {
    timeout: 2000,
  });
  rerender({ ...initialProps, toAddress: otherAddress });
  await waitFor(
    () => expect(result.current.mostImportantRisks[0]?.value).toBe(noSend),
    { timeout: 2000 }
  );
  await act(async () => finishOld({ has_transfer: true }));
  expect(result.current.mostImportantRisks[0]?.value).toBe(noSend);
  expect(result.current.canSubmit).toBe(false);
});

it('does not hide a new scam alert under the previous recipient’s deposit warning', async () => {
  openapi.checkTokenDepositForbidden.mockResolvedValueOnce({
    msg: 'old deposit warning',
  });
  openapi.checkSpoofing.mockResolvedValue({ is_spoofing: true });
  const { result, rerender } = renderHook(useSendTokenRisks, { initialProps });
  await waitFor(() =>
    expect(result.current.mostImportantRisks[0]?.value).toBe(
      'old deposit warning'
    )
  );
  act(() => result.current.setChecked(true));
  rerender({ ...initialProps, toAddress: otherAddress });
  await act(async () => {});
  expect(result.current.mostImportantRisks[0]?.value).toBe(scam);
  expect(result.current.checked).toBe(false);
});

it('merges spoofing and existing scam flags into one risk', async () => {
  openapi.addrDesc.mockResolvedValue({ desc: { is_scam: true } });
  openapi.checkSpoofing.mockResolvedValue({ is_spoofing: true });
  const { result } = renderHook(() =>
    useAddressRisks({ ...initialProps, scene: 'send-token' })
  );
  await waitFor(() => expect(result.current.loading).toBe(false), {
    timeout: 2000,
  });
  expect(result.current.risks).toEqual([
    { type: RiskType.SCAM_ADDRESS, value: scam },
  ]);
});

it('allows a previously used address only after a negative result', async () => {
  const finish = delaySpoofingCheck();
  const { result } = renderHook(useSendTokenRisks, { initialProps });
  await act(async () => {});
  expect(result.current.canSubmit).toBe(false);
  await finish(false);
  await waitFor(() => expect(result.current.canSubmit).toBe(true), {
    timeout: 2000,
  });
  expect(result.current.mostImportantRisks).toEqual([]);
  expect(result.current.spoofingCheckFailed).toBe(false);
});

it('flags an unavailable check for full signing without inventing a scam verdict', async () => {
  openapi.checkSpoofing.mockRejectedValue(new Error('offline'));
  const { result } = renderHook(useSendTokenRisks, { initialProps });
  await waitFor(() => expect(result.current.canSubmit).toBe(true), {
    timeout: 2000,
  });
  expect(result.current.spoofingCheckFailed).toBe(true);
  expect(result.current.mostImportantRisks).toEqual([]);
});

it('preserves token warnings when the address is clear', async () => {
  const { result } = renderHook(useSendTokenRisks, {
    initialProps: { ...initialProps, tokenRisk: 'token warning' },
  });
  expect(result.current.mostImportantRisks[0].value).toBe('token warning');
  expect(result.current.canSubmit).toBe(false);
  act(() => result.current.setChecked(true));
  await waitFor(() => expect(result.current.canSubmit).toBe(true), {
    timeout: 2000,
  });
});

it('skips other send flows, self-transfers and invalid addresses', async () => {
  const { rerender } = renderHook(useAddressRisks, {
    initialProps: { ...initialProps, scene: 'send-nft' },
  });
  rerender({ ...initialProps, scene: 'send-poly' });
  rerender({
    ...initialProps,
    scene: 'send-token',
    toAddress: initialProps.fromAddress,
  });
  rerender({ ...initialProps, scene: 'send-token', toAddress: 'invalid' });
  rerender({ ...initialProps, scene: 'send-token', fromAddress: '' });
  await act(async () => {});
  expect(openapi.checkSpoofing).not.toHaveBeenCalled();
});

it('falls back on timeout and ignores a late result', async () => {
  jest.useFakeTimers();
  try {
    const finish = delaySpoofingCheck();
    const { result } = renderHook(useSendTokenRisks, { initialProps });
    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(result.current.spoofingCheckFailed).toBe(true);
    await finish(false);
    expect(result.current.spoofingCheckFailed).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});
