import * as Sentry from '@sentry/browser';
import { CHAINS_ENUM } from '@debank/common';
import { DEX_ENUM, verifySdk } from '@rabby-wallet/rabby-swap';
import {
  reportSwapSdkVerification,
  verifyAndReportSwapSdk,
} from '@/ui/views/Swap/hooks/swapReport';

jest.mock('@sentry/browser', () => ({
  captureException: jest.fn(),
}));

jest.mock('@rabby-wallet/rabby-swap', () => ({
  DEX_ENUM: {
    ONEINCH: '1inch',
  },
  verifySdk: jest.fn(),
}));

describe('swapReport', () => {
  const mockCaptureException = Sentry.captureException as jest.Mock;
  const mockVerifySdk = verifySdk as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('includes minReceiveDiagnostic tags when present', () => {
    reportSwapSdkVerification({
      chain: CHAINS_ENUM.ETH,
      dexId: DEX_ENUM.ONEINCH,
      payTokenId: '0x1111111111111111111111111111111111111111',
      receiveTokenId: '0x2222222222222222222222222222222222222222',
      selector: '0x12aa3caf',
      result: {
        routerPass: true,
        spenderPass: true,
        callDataPass: false,
        receiverPass: true,
        isSdkDataPass: false,
        decoded: {
          fromToken: '0x1111111111111111111111111111111111111111',
          fromTokenAmount: '100',
          toToken: '0x2222222222222222222222222222222222222222',
          minReceiveToTokenAmount: '80',
          toTokenReceiver: '0x3333333333333333333333333333333333333333',
        },
        calldataMismatch: ['min_receive'],
        minReceiveDiagnostic: {
          shortfallBucket: '10_to_20_pct',
          slippageBucket: '1_to_3_pct',
        },
      },
    });

    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    expect(mockCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        level: 'warning',
        fingerprint: ['swap-verify-sdk', 'calldata', 'min_receive'],
        tags: expect.objectContaining({
          swap_calldata_reasons: 'min_receive',
          swap_min_receive_shortfall: '10_to_20_pct',
          swap_min_receive_slippage: '1_to_3_pct',
        }),
      })
    );
  });

  it('omits minReceiveDiagnostic tags when absent', () => {
    reportSwapSdkVerification({
      chain: CHAINS_ENUM.ETH,
      dexId: DEX_ENUM.ONEINCH,
      payTokenId: '0x1111111111111111111111111111111111111111',
      receiveTokenId: '0x2222222222222222222222222222222222222222',
      result: {
        routerPass: true,
        spenderPass: true,
        callDataPass: false,
        receiverPass: true,
        isSdkDataPass: false,
        decoded: null,
        decodeFailure: {
          reason: 'returned_null',
          detail: 'oneinch_v2_pool_unmatched',
          selector: '0x0502b1c5',
        },
      },
    });

    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    const context = mockCaptureException.mock.calls[0][1];
    expect(context.tags.swap_decode_detail).toBe('oneinch_v2_pool_unmatched');
    expect(context.tags).not.toHaveProperty('swap_min_receive_shortfall');
    expect(context.tags).not.toHaveProperty('swap_min_receive_slippage');
  });

  it('reports minReceiveDiagnostic returned by verifySdk', () => {
    const sdkResult = {
      routerPass: true,
      spenderPass: true,
      callDataPass: false,
      receiverPass: true,
      isSdkDataPass: false,
      decoded: {
        fromToken: '0x1111111111111111111111111111111111111111',
        fromTokenAmount: '100',
        toToken: '0x2222222222222222222222222222222222222222',
        minReceiveToTokenAmount: '0',
        toTokenReceiver: '0x3333333333333333333333333333333333333333',
      },
      calldataMismatch: ['min_receive'],
      minReceiveDiagnostic: {
        shortfallBucket: 'zero_or_negative_min_receive',
        slippageBucket: '0_5_to_1_pct',
      },
    };
    mockVerifySdk.mockReturnValue(sdkResult);

    const actual = verifyAndReportSwapSdk({
      chain: CHAINS_ENUM.ETH,
      dexId: DEX_ENUM.ONEINCH,
      slippage: 1,
      data: null,
      payTokenId: '0x1111111111111111111111111111111111111111',
      receiveTokenId: '0x2222222222222222222222222222222222222222',
      nativeTokenAddress: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
      chainId: 1,
      userAddress: '0x3333333333333333333333333333333333333333',
    });

    expect(actual).toBe(sdkResult);
    expect(mockCaptureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: expect.objectContaining({
          swap_min_receive_shortfall: 'zero_or_negative_min_receive',
          swap_min_receive_slippage: '0_5_to_1_pct',
        }),
      })
    );
  });
});
