import React from 'react';
import type { RouteObject } from 'react-router';
import { KEYRING_CLASS } from '@/constant';
import Dashboard from '@/ui/views/Dashboard';
import SortHat from '@/ui/views/SortHat';
import Unlock from '@/ui/views/Unlock';

// Every page loads its own chunk on first visit, except SortHat, Unlock and
// Dashboard: they are the popup's first paint, so they ship in the main
// bundle. Private routes render behind PrivateRoute, which sends a locked or
// un-booted wallet to /unlock or /welcome.
export type PageRoutes = {
  public: RouteObject[];
  private: RouteObject[];
};

// Routes of both the main and the desktop UI.
const sharedRoutes: PageRoutes = {
  public: [
    { path: '/', Component: SortHat },
    { path: '/unlock', Component: Unlock },
    {
      path: '/forgot-password',
      lazy: () =>
        import('@/ui/views/ForgotPassword/ForgotPassword').then((m) => ({
          Component: m.ForgotPassword,
        })),
    },
  ],
  private: [{ path: '/dashboard', Component: Dashboard }],
};

export const mainRoutes: PageRoutes = {
  public: [
    ...sharedRoutes.public,
    {
      path: '/welcome',
      lazy: () =>
        import('@/ui/views/Welcome').then((m) => ({ Component: m.default })),
    },
    // todo remove
    {
      path: '/sync',
      lazy: () =>
        import('../utils/SyncToMobile/SyncToMobile').then((m) => ({
          Component: m.SyncToMobile,
        })),
    },
    {
      path: '/new-user/guide',
      lazy: () =>
        import('@/ui/views/NewUserImport/Guide').then((m) => ({
          Component: m.Guide,
        })),
    },
    {
      path: '/new-user/import-wallet-type',
      lazy: () =>
        import('@/ui/views/NewUserImport/ImportWalletType').then((m) => ({
          Component: m.ImportWalletType,
        })),
    },
    {
      path: '/new-user/import-hardware-list',
      lazy: () =>
        import('@/ui/views/NewUserImport/importHardwareList').then((m) => ({
          Component: m.ImportHardwareList,
        })),
    },
    {
      path: '/new-user/import/gnosis-address',
      lazy: () =>
        import('@/ui/views/NewUserImport/ImportGnosisAddress').then((m) => ({
          Component: m.NewUserImportGnosisAddress,
        })),
    },
    {
      path: '/new-user/import/seed-or-key',
      lazy: () =>
        import('@/ui/views/NewUserImport/ImportSeedOrKey').then((m) => ({
          Component: m.ImportSeedOrKey,
        })),
    },
    {
      path: `/new-user/import/hardware/${KEYRING_CLASS.HARDWARE.LEDGER}`,
      lazy: () =>
        import('@/ui/views/NewUserImport/ImportLedger').then((m) => ({
          Component: m.NewUserImportLedger,
        })),
    },
    {
      path: `/new-user/import/hardware/${KEYRING_CLASS.HARDWARE.IMKEY}`,
      lazy: () =>
        import('@/ui/views/NewUserImport/ImportImKey').then((m) => ({
          Component: m.NewUserImportImKey,
        })),
    },
    {
      path: `/new-user/import/hardware/${KEYRING_CLASS.HARDWARE.KEYSTONE}`,
      lazy: () =>
        import('@/ui/views/NewUserImport/ImportKeystone').then((m) => ({
          Component: m.NewUserImportKeystone,
        })),
    },
    {
      path: `/new-user/import/hardware/${KEYRING_CLASS.HARDWARE.ONEKEY}`,
      lazy: () =>
        import('@/ui/views/NewUserImport/ImportOnekey').then((m) => ({
          Component: m.NewUserImportOneKey,
        })),
    },
    {
      path: '/new-user/import/hardware/:type',
      lazy: () =>
        import('@/ui/views/NewUserImport/ImportHardWare').then((m) => ({
          Component: m.NewUserImportHardware,
        })),
    },
    {
      path: '/new-user/import/:type/set-password',
      lazy: () =>
        import('@/ui/views/NewUserImport/SetPassword').then((m) => ({
          Component: m.NewUserSetPassword,
        })),
    },
    {
      path: '/new-user/create-seed-phrase',
      lazy: () =>
        import('@/ui/views/NewUserImport/CreateSeedPhrase').then((m) => ({
          Component: m.CreateSeedPhrase,
        })),
    },
    {
      path: '/new-user/backup-seed-phrase',
      lazy: () =>
        import('@/ui/views/NewUserImport/BackupSeedPhrase').then((m) => ({
          Component: m.BackupSeedPhrase,
        })),
    },
    {
      path: '/new-user/success',
      lazy: () =>
        import('@/ui/views/NewUserImport/Success').then((m) => ({
          Component: m.ImportOrCreatedSuccess,
        })),
    },
    {
      path: '/new-user/ready',
      lazy: () =>
        import('@/ui/views/NewUserImport/ReadyToUse').then((m) => ({
          Component: m.ReadyToUse,
        })),
    },
    {
      path: '/password',
      lazy: () =>
        import('@/ui/views/CreatePassword').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/no-address',
      lazy: () =>
        import('@/ui/views/NoAddress').then((m) => ({ Component: m.default })),
    },
    {
      path: '/connect-approval',
      lazy: () =>
        import(
          '@/ui/views/Approval/components/Connect/SelectWalletApproval'
        ).then((m) => ({ Component: m.ConnectApproval })),
    },
    {
      path: '/biometric-unlock-setup',
      lazy: () =>
        import('@/ui/views/BiometricUnlockSetup').then((m) => ({
          Component: m.BiometricUnlockSetup,
        })),
    },
  ],
  private: [
    ...sharedRoutes.private,
    {
      path: '/import/select-address',
      lazy: () =>
        import('@/ui/views/SelectAddress').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/import/hardware',
      lazy: () =>
        import('@/ui/views/ImportHardware').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/import/hardware/ledger-connect',
      lazy: () =>
        import('@/ui/views/ImportHardware/LedgerConnect').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/import/hardware/trezor-connect',
      lazy: () =>
        import('@/ui/views/ImportHardware/TrezorConnect').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/import/hardware/onekey',
      lazy: () =>
        import('@/ui/views/ImportHardware/OneKeyConnect').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/import/hardware/imkey-connect',
      lazy: () =>
        import('@/ui/views/ImportHardware/ImKeyConnect').then((m) => ({
          Component: m.ImKeyConnect,
        })),
    },
    {
      path: '/import/hardware/keystone',
      lazy: () =>
        import('@/ui/views/ImportHardware/KeystoneConnect').then((m) => ({
          Component: m.KeystoneConnect,
        })),
    },
    {
      path: '/import/hardware/qrcode',
      lazy: () =>
        import('@/ui/views/ImportHardware/QRCodeConnect').then((m) => ({
          Component: m.QRCodeConnect,
        })),
    },
    {
      path: '/import/watch-address',
      lazy: () =>
        import('@/ui/views/ImportWatchAddress').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/import/wallet-connect',
      lazy: () =>
        import('@/ui/views/WalletConnect').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/popup/import/success',
      lazy: () =>
        import('@/ui/views/ImportSuccess').then(
          ({ default: ImportSuccess }) => ({
            element: <ImportSuccess isPopup />,
          })
        ),
    },
    {
      path: '/add-address/new-address',
      lazy: () =>
        import('@/ui/views/AddAddress/AddNewAddress').then((m) => ({
          Component: m.AddNewAddress,
        })),
    },
    {
      path: '/add-address/import',
      lazy: () =>
        import('@/ui/views/AddAddress/ImportKeyOrSeed').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/add-address/bulk-import-private-key',
      lazy: () =>
        import('@/ui/views/AddAddress/BulkImportPrivateKey').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/add-address/create-address-success',
      lazy: () =>
        import('@/ui/views/AddAddress/CreateAddressSuccess').then((m) => ({
          Component: m.CreateAddressSuccess,
        })),
    },
    {
      path: '/add-address/import-address-success',
      lazy: () =>
        import('@/ui/views/AddAddress/ImportAddressSuccess').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/add-address/add-more-from-seed-phrase',
      lazy: () =>
        import('@/ui/views/AddAddress/AddMoreAddressesFromSeedPhrase').then(
          (m) => ({
            Component: m.AddMoreAddressesFromSeedPhrase,
          })
        ),
    },
    {
      path: '/add-address/hardware-wallets',
      lazy: () =>
        import('@/ui/views/AddAddress/HardwareWallets').then((m) => ({
          Component: m.HardwareWallets,
        })),
    },
    {
      path: '/add-address/institutional-wallets',
      lazy: () =>
        import('@/ui/views/AddAddress/InstitutionalWallets').then((m) => ({
          Component: m.InstitutionalWallets,
        })),
    },
    {
      path: '/history',
      lazy: () =>
        import('@/ui/views/History').then((m) => ({
          Component: m.HistoryPage,
        })),
    },
    {
      path: '/activities',
      lazy: () =>
        import('@/ui/views/Activities').then((m) => ({ Component: m.default })),
    },
    {
      path: '/gnosis-queue',
      lazy: () =>
        import('@/ui/views/GnosisQueue').then((m) => ({
          Component: m.GnosisQueue,
        })),
    },
    {
      path: '/import/gnosis',
      lazy: () =>
        import('@/ui/views/ImportGnosisAddress').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/import/cobo-argus',
      lazy: () =>
        import('@/ui/views/ImportCoboArgus/ImportCoboArgus').then((m) => ({
          Component: m.ImportCoboArgus,
        })),
    },
    {
      path: '/import/coinbase',
      lazy: () =>
        import('@/ui/views/ImportCoinbase/ImportCoinbase').then((m) => ({
          Component: m.ImportCoinbase,
        })),
    },
    {
      path: '/add-address',
      lazy: () =>
        import('@/ui/views/AddAddress').then((m) => ({ Component: m.default })),
    },
    {
      path: '/approval',
      lazy: () =>
        import('@/ui/views/Approval').then((m) => ({ Component: m.default })),
    },
    {
      path: '/revoke-approvals/batch-revoke',
      lazy: () =>
        import('@/ui/views/ManageBatchApprovals').then((m) => ({
          Component: m.ManageBatchRevokeApprovals,
        })),
    },
    {
      path: '/revoke-approvals',
      lazy: () =>
        import('@/ui/views/ManageApprovals').then((m) => ({
          Component: m.ManageApprovals,
        })),
    },
    {
      path: '/settings/address',
      lazy: () =>
        import('@/ui/views/ManageAddress').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/settings/address-detail',
      lazy: () =>
        import('@/ui/views/AddressDetail').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/settings/address-backup/private-key',
      lazy: () =>
        import('@/ui/views/AddressBackup/PrivateKey').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/settings/address-backup/mneonics',
      lazy: () =>
        import('@/ui/views/AddressBackup/Mnemonics').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/settings/chain-list',
      lazy: () =>
        import('@/ui/views/ChainList').then((m) => ({ Component: m.default })),
    },
    {
      path: '/request-permission',
      lazy: () =>
        import('@/ui/views/RequestPermission').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/send-token',
      lazy: () =>
        import('@/ui/views/SendToken').then((m) => ({ Component: m.default })),
    },
    {
      path: '/select-to-address',
      lazy: () =>
        import('@/ui/views/SelectToAddress').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/send-nft',
      lazy: () =>
        import('@/ui/views/SendNFT').then((m) => ({ Component: m.default })),
    },
    {
      path: '/whitelist-input',
      lazy: () =>
        import('@/ui/views/WhitelistInput').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/receive',
      lazy: () =>
        import('@/ui/views/Receive/index').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/bridge',
      lazy: () =>
        import('@/ui/views/Bridge').then((m) => ({ Component: m.Bridge })),
    },
    {
      path: '/dapp-search',
      lazy: () =>
        import('@/ui/views/DappSearch').then((m) => ({
          Component: m.DappSearchPage,
        })),
    },
    {
      path: '/switch-address',
      lazy: () =>
        import('@/ui/views/AddressManagement').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/dex-swap',
      lazy: () =>
        import('@/ui/views/Swap').then((m) => ({ Component: m.default })),
    },
    {
      path: '/custom-rpc',
      lazy: () =>
        import('@/ui/views/CustomRPC').then((m) => ({ Component: m.default })),
    },
    {
      path: '/custom-testnet',
      lazy: () =>
        import('@/ui/views/CustomTestnet').then((m) => ({
          Component: m.CustomTestnet,
        })),
    },
    {
      path: '/metamask-mode-dapps',
      lazy: () =>
        import('@/ui/views/MetamaskModeDapps').then((m) => ({
          Component: m.MetamaskModeDappsGuide,
        })),
    },
    {
      path: '/metamask-mode-dapps/list',
      lazy: () =>
        import('@/ui/views/MetamaskModeDapps').then((m) => ({
          Component: m.MetamaskModeDappsList,
        })),
    },
    {
      path: '/ecology/:chainId/*',
      lazy: () =>
        import('@/ui/views/Ecology').then((m) => ({ Component: m.Ecology })),
    },
    {
      path: '/gas-account/*',
      lazy: () =>
        import('@/ui/views/GasAccount').then((m) => ({
          Component: m.GasAccount,
        })),
    },
    {
      path: '/perps',
      lazy: () =>
        import('@/ui/views/Perps/screen/home').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/perps/single-coin/:coin',
      lazy: () =>
        import('@/ui/views/Perps/screen/SingleCoin').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/perps/history/:coin',
      lazy: () =>
        import('@/ui/views/Perps/screen/HistoryPage').then((m) => ({
          Component: m.HistoryPage,
        })),
    },
    {
      path: '/staking',
      lazy: () =>
        import('@/ui/views/Staking').then((m) => ({ Component: m.default })),
    },
    {
      path: '/staking/detail',
      lazy: () =>
        import('@/ui/views/Staking/Detail').then((m) => ({
          Component: m.default,
        })),
    },
  ],
};

// /desktop/profile and /desktop/perps are kept mounted by DesktopLayout, not
// rendered here.
export const desktopRoutes: PageRoutes = {
  public: sharedRoutes.public,
  private: [
    ...sharedRoutes.private,
    {
      path: '/desktop/small-swap',
      lazy: () =>
        import('@/ui/views/DesktopSmallSwap').then((m) => ({
          Component: m.DesktopSmallSwap,
        })),
    },
    {
      path: '/desktop/manage-approvals',
      lazy: () =>
        import('@/ui/views/DesktopManageApprovals').then((m) => ({
          Component: m.DesktopManageApprovals,
        })),
    },
  ],
};
