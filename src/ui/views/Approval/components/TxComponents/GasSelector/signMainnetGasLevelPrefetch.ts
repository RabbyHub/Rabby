import { GasAccountCheckResult } from '@rabby-wallet/rabby-api/dist/types';

export const SIGN_MAINNET_SUPPORTED_GAS_LEVELS = [
  'slow',
  'normal',
  'fast',
] as const;

export type SignMainnetSupportedGasLevel =
  (typeof SIGN_MAINNET_SUPPORTED_GAS_LEVELS)[number];

const SIGN_MAINNET_CUSTOM_DOWNGRADE_LEVELS: SignMainnetSupportedGasLevel[] = [
  'normal',
  'slow',
];

export type SignMainnetGasLevelState = Partial<
  Record<
    SignMainnetSupportedGasLevel,
    {
      fingerprint?: string;
      nativeUsd?: string;
      nativeNotEnough?: boolean;
      gasAccount?: [boolean, string];
      loading?: boolean;
      gasAccountResult?: GasAccountCheckResult;
    }
  >
>;

export type SignMainnetAutoDowngradeGasLevel = {
  level: SignMainnetSupportedGasLevel;
  gasMethod: 'native' | 'gasAccount';
};

export type SignMainnetSupportedGasLevelPrice = {
  level: SignMainnetSupportedGasLevel;
  price: number;
};

export const resolveSignMainnetGasLevelFetchMode = ({
  isReady,
  isModalOpen,
  nativeTokenInsufficient,
  gasAccountUsable,
}: {
  isReady: boolean;
  isModalOpen: boolean;
  nativeTokenInsufficient: boolean;
  gasAccountUsable: boolean;
}) => {
  if (!isReady) {
    return 'idle' as const;
  }

  if (nativeTokenInsufficient && !gasAccountUsable) {
    return 'prefetch' as const;
  }

  return isModalOpen ? ('open' as const) : ('idle' as const);
};

export const resolveSignMainnetGasLevelFetchNeeds = ({
  gasAccountChainSupported,
}: {
  gasAccountChainSupported: boolean;
}) => ({
  needsNative: true,
  needsGasAccount: gasAccountChainSupported,
});

export const shouldFetchSignMainnetGasLevel = ({
  state,
  requestFingerprint,
  needsNative,
  needsGasAccount,
  hasActiveRequest = false,
}: {
  state?: SignMainnetGasLevelState[SignMainnetSupportedGasLevel];
  requestFingerprint: string;
  needsNative: boolean;
  needsGasAccount: boolean;
  hasActiveRequest?: boolean;
}) => {
  const isFreshState = state?.fingerprint === requestFingerprint;
  const hasNativeData =
    isFreshState &&
    state?.nativeUsd !== undefined &&
    state?.nativeNotEnough !== undefined;
  const hasGasAccountData = isFreshState && state?.gasAccount !== undefined;

  if (state?.loading && isFreshState && hasActiveRequest) {
    return false;
  }

  return (
    !isFreshState ||
    (needsNative && !hasNativeData) ||
    (needsGasAccount && !hasGasAccountData)
  );
};

export const hasUsableSiblingSignMainnetGasLevel = ({
  selectedSupportedLevel,
  gasAccountChainSupported,
  levelState,
  requestFingerprint,
}: {
  selectedSupportedLevel?: SignMainnetSupportedGasLevel;
  gasAccountChainSupported: boolean;
  levelState: SignMainnetGasLevelState;
  requestFingerprint: string;
}) =>
  SIGN_MAINNET_SUPPORTED_GAS_LEVELS.some((level) => {
    if (level === selectedSupportedLevel) {
      return false;
    }

    const state = levelState[level];
    if (!state || state.fingerprint !== requestFingerprint) {
      return false;
    }

    if (state.nativeUsd !== undefined && state.nativeNotEnough === false) {
      return true;
    }

    return !!(
      gasAccountChainSupported &&
      state.nativeNotEnough === true &&
      state.gasAccount &&
      state.gasAccount[0] === false
    );
  });

export const resolveSignMainnetAutoDowngradeGasLevel = ({
  selectedSupportedLevel,
  selectedGasPrice,
  supportedGasLevels = [],
  gasAccountChainSupported,
  levelState,
  requestFingerprint,
}: {
  selectedSupportedLevel?: SignMainnetSupportedGasLevel;
  selectedGasPrice?: number;
  supportedGasLevels?: SignMainnetSupportedGasLevelPrice[];
  gasAccountChainSupported: boolean;
  levelState: SignMainnetGasLevelState;
  requestFingerprint: string;
}): SignMainnetAutoDowngradeGasLevel | null => {
  const selectedIndex = selectedSupportedLevel
    ? SIGN_MAINNET_SUPPORTED_GAS_LEVELS.indexOf(selectedSupportedLevel)
    : -1;
  const selectedCustomGasPrice =
    typeof selectedGasPrice === 'number' && Number.isFinite(selectedGasPrice)
      ? selectedGasPrice
      : undefined;
  const customDowngradeLevel = SIGN_MAINNET_CUSTOM_DOWNGRADE_LEVELS.find(
    (level) => {
      const gasLevel = supportedGasLevels.find((item) => item.level === level);

      return (
        gasLevel &&
        selectedCustomGasPrice !== undefined &&
        Number.isFinite(gasLevel.price) &&
        gasLevel.price < selectedCustomGasPrice
      );
    }
  );

  const lowerLevels =
    selectedIndex >= 0
      ? SIGN_MAINNET_SUPPORTED_GAS_LEVELS.slice(0, selectedIndex).reverse()
      : customDowngradeLevel
        ? [customDowngradeLevel]
        : [];

  if (!lowerLevels.length && !selectedSupportedLevel) {
    return null;
  }

  const getReadyState = (level: SignMainnetSupportedGasLevel) => {
    const state = levelState[level];
    if (!state || state.fingerprint !== requestFingerprint || state.loading) {
      return null;
    }

    return state;
  };

  const canUseGasAccountLevel = (level: SignMainnetSupportedGasLevel) => {
    const state = getReadyState(level);
    if (!state) {
      return null;
    }

    if (
      !gasAccountChainSupported ||
      !state.gasAccount ||
      state.gasAccountResult?.chain_not_support
    ) {
      return false;
    }

    return state.gasAccount[0] === false;
  };

  if (selectedSupportedLevel) {
    const selectedState = getReadyState(selectedSupportedLevel);
    if (!selectedState || selectedState.nativeNotEnough !== true) {
      return null;
    }

    const selectedGasAccountEnough = canUseGasAccountLevel(
      selectedSupportedLevel
    );
    if (selectedGasAccountEnough === null) {
      return null;
    }

    if (selectedGasAccountEnough) {
      return { level: selectedSupportedLevel, gasMethod: 'gasAccount' };
    }
  }

  for (const level of lowerLevels) {
    const state = getReadyState(level);
    if (!state) {
      return null;
    }

    if (state.nativeUsd !== undefined && state.nativeNotEnough === false) {
      return { level, gasMethod: 'native' };
    }

    if (state.nativeNotEnough !== true) {
      return null;
    }

    const levelGasAccountEnough = canUseGasAccountLevel(level);
    if (levelGasAccountEnough === null) {
      return null;
    }

    if (levelGasAccountEnough) {
      return { level, gasMethod: 'gasAccount' };
    }
  }

  const normalState = getReadyState('normal');
  if (!normalState || !normalState.gasAccount) {
    return null;
  }

  const canFallbackToGasAccountNormal =
    gasAccountChainSupported &&
    normalState.nativeNotEnough === true &&
    !normalState.gasAccountResult?.chain_not_support;

  if (canFallbackToGasAccountNormal) {
    return { level: 'normal', gasMethod: 'gasAccount' };
  }

  return null;
};

export const shouldAutoOpenSignMainnetGasModal = ({
  fetchMode,
  selectedSupportedLevel,
  nativeTokenInsufficient,
  gasAccountUsable,
  gasAccountChainSupported,
  levelState,
  requestFingerprint,
}: {
  fetchMode: 'idle' | 'prefetch' | 'open';
  selectedSupportedLevel?: SignMainnetSupportedGasLevel;
  nativeTokenInsufficient: boolean;
  gasAccountUsable: boolean;
  gasAccountChainSupported: boolean;
  levelState: SignMainnetGasLevelState;
  requestFingerprint: string;
}) =>
  fetchMode === 'prefetch' &&
  nativeTokenInsufficient &&
  !gasAccountUsable &&
  hasUsableSiblingSignMainnetGasLevel({
    selectedSupportedLevel,
    gasAccountChainSupported,
    levelState,
    requestFingerprint,
  });
