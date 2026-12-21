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

const ApprovalUtilsContext = createContext<
  ReturnType<typeof useApprovalUtilsState>
>({} as any);

export const useApprovalUtils = () => {
  return useContext(ApprovalUtilsContext);
};

export const ApprovalUtilsProvider = ({
  children,
  onOpenTerminal,
}: React.PropsWithChildren<{
  onOpenTerminal?: () => Promise<boolean>;
}>) => {
  const value = useApprovalUtilsState();
  const { t } = useTranslation();
  const [transferring, setTransferring] = React.useState(false);

  return (
    <ApprovalUtilsContext.Provider value={value}>
      {onOpenTerminal && (
        <button
          type="button"
          className="shrink-0 bg-r-neutral-bg-2 py-8 text-13 font-medium text-r-blue-default hover:bg-r-neutral-card-2 disabled:opacity-50"
          disabled={transferring}
          onClick={async () => {
            setTransferring(true);
            const opened = await onOpenTerminal().catch(() => false);
            if (!opened) {
              setTransferring(false);
              message.error(
                t('page.terminal.security.signaturesPage.handoffFailed')
              );
            }
          }}
        >
          {t('page.terminal.openInTerminal')}
        </button>
      )}
      {children}
    </ApprovalUtilsContext.Provider>
  );
};
