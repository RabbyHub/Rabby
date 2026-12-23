import React, { createContext, useContext } from 'react';
import { message } from 'antd';
import { useTranslation } from 'react-i18next';
import { useApprovalAlias } from './useApprovalAlias';

/**
 * useApprovalUtils
 * @description some global state for approval page
 */
const useApprovalUtilsState = () => {
  const alias = useApprovalAlias();

  return { alias };
};

type OpenTerminalOptions = {
  securityBlocked?: boolean;
};

type ApprovalUtilsContextValue = ReturnType<typeof useApprovalUtilsState> & {
  onOpenTerminal?: (options?: OpenTerminalOptions) => Promise<void>;
  transferringTerminal?: boolean;
};

const ApprovalUtilsContext = createContext<ApprovalUtilsContextValue>(
  {} as ApprovalUtilsContextValue
);

export const useApprovalUtils = () => {
  return useContext(ApprovalUtilsContext);
};

export const ApprovalUtilsProvider = ({
  children,
  onOpenTerminal,
}: React.PropsWithChildren<{
  onOpenTerminal?: (options?: OpenTerminalOptions) => Promise<boolean>;
}>) => {
  const baseValue = useApprovalUtilsState();
  const { t } = useTranslation();
  const [transferringTerminal, setTransferringTerminal] = React.useState(false);

  const handleOpenTerminal = React.useMemo(() => {
    if (!onOpenTerminal) return undefined;
    return async (options?: OpenTerminalOptions) => {
      setTransferringTerminal(true);
      const opened = await onOpenTerminal(options).catch(() => false);
      if (!opened) {
        setTransferringTerminal(false);
        message.error(t('page.terminal.security.signaturesPage.handoffFailed'));
      }
    };
  }, [onOpenTerminal, t]);

  const value = React.useMemo(
    () => ({
      ...baseValue,
      onOpenTerminal: handleOpenTerminal,
      transferringTerminal,
    }),
    [baseValue, handleOpenTerminal, transferringTerminal]
  );

  return (
    <ApprovalUtilsContext.Provider value={value}>
      {children}
    </ApprovalUtilsContext.Provider>
  );
};
