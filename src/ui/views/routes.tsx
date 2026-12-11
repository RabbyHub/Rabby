import React from 'react';
import type { RouteObject } from 'react-router';
import { KEYRING_CLASS } from '@/constant';
import Dashboard from './Dashboard';
import SortHat from './SortHat';
import Unlock from './Unlock';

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
        import('./ForgotPassword/ForgotPassword').then((m) => ({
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
      lazy: () => import('./Welcome').then((m) => ({ Component: m.default })),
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
        import('./NewUserImport/Guide').then((m) => ({ Component: m.Guide })),
    },
    {
      path: '/new-user/import-wallet-type',
      lazy: () =>
        import('./NewUserImport/ImportWalletType').then((m) => ({
          Component: m.ImportWalletType,
        })),
    },
    {
      path: '/new-user/import-hardware-list',
      lazy: () =>
        import('./NewUserImport/importHardwareList').then((m) => ({
          Component: m.ImportHardwareList,
        })),
    },
    {
      path: '/new-user/import/gnosis-address',
      lazy: () =>
        import('./NewUserImport/ImportGnosisAddress').then((m) => ({
          Component: m.NewUserImportGnosisAddress,
        })),
    },
    {
      path: '/new-user/import/seed-or-key',
      lazy: () =>
        import('./NewUserImport/ImportSeedOrKey').then((m) => ({
          Component: m.ImportSeedOrKey,
        })),
    },
    {
      path: `/new-user/import/hardware/${KEYRING_CLASS.HARDWARE.LEDGER}`,
      lazy: () =>
        import('./NewUserImport/ImportLedger').then((m) => ({
          Component: m.NewUserImportLedger,
        })),
    },
    {
      path: `/new-user/import/hardware/${KEYRING_CLASS.HARDWARE.IMKEY}`,
      lazy: () =>
        import('./NewUserImport/ImportImKey').then((m) => ({
          Component: m.NewUserImportImKey,
        })),
    },
    {
      path: `/new-user/import/hardware/${KEYRING_CLASS.HARDWARE.KEYSTONE}`,
      lazy: () =>
        import('./NewUserImport/ImportKeystone').then((m) => ({
          Component: m.NewUserImportKeystone,
        })),
    },
    {
      path: `/new-user/import/hardware/${KEYRING_CLASS.HARDWARE.ONEKEY}`,
      lazy: () =>
        import('./NewUserImport/ImportOnekey').then((m) => ({
          Component: m.NewUserImportOneKey,
        })),
    },
    {
      path: '/new-user/import/hardware/:type',
      lazy: () =>
        import('./NewUserImport/ImportHardWare').then((m) => ({
          Component: m.NewUserImportHardware,
        })),
    },
    {
      path: '/new-user/import/:type/set-password',
      lazy: () =>
        import('./NewUserImport/SetPassword').then((m) => ({
          Component: m.NewUserSetPassword,
        })),
    },
    {
      path: '/new-user/create-seed-phrase',
      lazy: () =>
        import('./NewUserImport/CreateSeedPhrase').then((m) => ({
          Component: m.CreateSeedPhrase,
        })),
    },
    {
      path: '/new-user/backup-seed-phrase',
      lazy: () =>
        import('./NewUserImport/BackupSeedPhrase').then((m) => ({
          Component: m.BackupSeedPhrase,
        })),
    },
    {
      path: '/new-user/success',
      lazy: () =>
        import('./NewUserImport/Success').then((m) => ({
          Component: m.ImportOrCreatedSuccess,
        })),
    },
    {
      path: '/new-user/ready',
      lazy: () =>
        import('./NewUserImport/ReadyToUse').then((m) => ({
          Component: m.ReadyToUse,
        })),
    },
    {
      path: '/password',
      lazy: () =>
        import('./CreatePassword').then((m) => ({ Component: m.default })),
    },
    {
      path: '/no-address',
      lazy: () => import('./NoAddress').then((m) => ({ Component: m.default })),
    },
    {
      path: '/connect-approval',
      lazy: () =>
        import(
          './Approval/components/Connect/SelectWalletApproval'
        ).then((m) => ({ Component: m.ConnectApproval })),
    },
    {
      path: '/biometric-unlock-setup',
      lazy: () =>
        import('./BiometricUnlockSetup').then((m) => ({
          Component: m.BiometricUnlockSetup,
        })),
    },
  ],
  private: [
    ...sharedRoutes.private,
    {
      path: '/import/select-address',
      lazy: () =>
        import('./SelectAddress').then((m) => ({ Component: m.default })),
    },
    {
      path: '/import/hardware',
      lazy: () =>
        import('./ImportHardware').then((m) => ({ Component: m.default })),
    },
    {
      path: '/import/hardware/ledger-connect',
      lazy: () =>
        import('./ImportHardware/LedgerConnect').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/import/hardware/trezor-connect',
      lazy: () =>
        import('./ImportHardware/TrezorConnect').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/import/hardware/onekey',
      lazy: () =>
        import('./ImportHardware/OneKeyConnect').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/import/hardware/imkey-connect',
      lazy: () =>
        import('./ImportHardware/ImKeyConnect').then((m) => ({
          Component: m.ImKeyConnect,
        })),
    },
    {
      path: '/import/hardware/keystone',
      lazy: () =>
        import('./ImportHardware/KeystoneConnect').then((m) => ({
          Component: m.KeystoneConnect,
        })),
    },
    {
      path: '/import/hardware/qrcode',
      lazy: () =>
        import('./ImportHardware/QRCodeConnect').then((m) => ({
          Component: m.QRCodeConnect,
        })),
    },
    {
      path: '/import/watch-address',
      lazy: () =>
        import('./ImportWatchAddress').then((m) => ({ Component: m.default })),
    },
    {
      path: '/import/wallet-connect',
      lazy: () =>
        import('./WalletConnect').then((m) => ({ Component: m.default })),
    },
    {
      path: '/popup/import/success',
      lazy: () =>
        import('./ImportSuccess').then(({ default: ImportSuccess }) => ({
          element: <ImportSuccess isPopup />,
        })),
    },
    {
      path: '/add-address/new-address',
      lazy: () =>
        import('./AddAddress/AddNewAddress').then((m) => ({
          Component: m.AddNewAddress,
        })),
    },
    {
      path: '/add-address/import',
      lazy: () =>
        import('./AddAddress/ImportKeyOrSeed').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/add-address/bulk-import-private-key',
      lazy: () =>
        import('./AddAddress/BulkImportPrivateKey').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/add-address/create-address-success',
      lazy: () =>
        import('./AddAddress/CreateAddressSuccess').then((m) => ({
          Component: m.CreateAddressSuccess,
        })),
    },
    {
      path: '/add-address/import-address-success',
      lazy: () =>
        import('./AddAddress/ImportAddressSuccess').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/add-address/add-more-from-seed-phrase',
      lazy: () =>
        import('./AddAddress/AddMoreAddressesFromSeedPhrase').then((m) => ({
          Component: m.AddMoreAddressesFromSeedPhrase,
        })),
    },
    {
      path: '/add-address/hardware-wallets',
      lazy: () =>
        import('./AddAddress/HardwareWallets').then((m) => ({
          Component: m.HardwareWallets,
        })),
    },
    {
      path: '/add-address/institutional-wallets',
      lazy: () =>
        import('./AddAddress/InstitutionalWallets').then((m) => ({
          Component: m.InstitutionalWallets,
        })),
    },
    {
      path: '/history',
      lazy: () =>
        import('./History').then((m) => ({ Component: m.HistoryPage })),
    },
    {
      path: '/activities',
      lazy: () =>
        import('./Activities').then((m) => ({ Component: m.default })),
    },
    {
      path: '/gnosis-queue',
      lazy: () =>
        import('./GnosisQueue').then((m) => ({ Component: m.GnosisQueue })),
    },
    {
      path: '/import/gnosis',
      lazy: () =>
        import('./ImportGnosisAddress').then((m) => ({ Component: m.default })),
    },
    {
      path: '/import/cobo-argus',
      lazy: () =>
        import('./ImportCoboArgus/ImportCoboArgus').then((m) => ({
          Component: m.ImportCoboArgus,
        })),
    },
    {
      path: '/import/coinbase',
      lazy: () =>
        import('./ImportCoinbase/ImportCoinbase').then((m) => ({
          Component: m.ImportCoinbase,
        })),
    },
    {
      path: '/add-address',
      lazy: () =>
        import('./AddAddress').then((m) => ({ Component: m.default })),
    },
    {
      path: '/approval',
      lazy: () => import('./Approval').then((m) => ({ Component: m.default })),
    },
    {
      path: '/revoke-approvals/batch-revoke',
      lazy: () =>
        import('./ManageBatchApprovals').then((m) => ({
          Component: m.ManageBatchRevokeApprovals,
        })),
    },
    {
      path: '/revoke-approvals',
      lazy: () =>
        import('./ManageApprovals').then((m) => ({
          Component: m.ManageApprovals,
        })),
    },
    {
      path: '/settings/address',
      lazy: () =>
        import('./ManageAddress').then((m) => ({ Component: m.default })),
    },
    {
      path: '/settings/address-detail',
      lazy: () =>
        import('./AddressDetail').then((m) => ({ Component: m.default })),
    },
    {
      path: '/settings/address-backup/private-key',
      lazy: () =>
        import('./AddressBackup/PrivateKey').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/settings/address-backup/mneonics',
      lazy: () =>
        import('./AddressBackup/Mnemonics').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/settings/chain-list',
      lazy: () => import('./ChainList').then((m) => ({ Component: m.default })),
    },
    {
      path: '/request-permission',
      lazy: () =>
        import('./RequestPermission').then((m) => ({ Component: m.default })),
    },
    {
      path: '/send-token',
      lazy: () => import('./SendToken').then((m) => ({ Component: m.default })),
    },
    {
      path: '/select-to-address',
      lazy: () =>
        import('./SelectToAddress').then((m) => ({ Component: m.default })),
    },
    {
      path: '/send-nft',
      lazy: () => import('./SendNFT').then((m) => ({ Component: m.default })),
    },
    {
      path: '/whitelist-input',
      lazy: () =>
        import('./WhitelistInput').then((m) => ({ Component: m.default })),
    },
    {
      path: '/receive',
      lazy: () =>
        import('./Receive/index').then((m) => ({ Component: m.default })),
    },
    {
      path: '/bridge',
      lazy: () => import('./Bridge').then((m) => ({ Component: m.Bridge })),
    },
    {
      path: '/dapp-search',
      lazy: () =>
        import('./DappSearch').then((m) => ({ Component: m.DappSearchPage })),
    },
    {
      path: '/switch-address',
      lazy: () =>
        import('./AddressManagement').then((m) => ({ Component: m.default })),
    },
    {
      path: '/dex-swap',
      lazy: () => import('./Swap').then((m) => ({ Component: m.default })),
    },
    {
      path: '/custom-rpc',
      lazy: () => import('./CustomRPC').then((m) => ({ Component: m.default })),
    },
    {
      path: '/custom-testnet',
      lazy: () =>
        import('./CustomTestnet').then((m) => ({ Component: m.CustomTestnet })),
    },
    {
      path: '/metamask-mode-dapps',
      lazy: () =>
        import('./MetamaskModeDapps').then((m) => ({
          Component: m.MetamaskModeDappsGuide,
        })),
    },
    {
      path: '/metamask-mode-dapps/list',
      lazy: () =>
        import('./MetamaskModeDapps').then((m) => ({
          Component: m.MetamaskModeDappsList,
        })),
    },
    {
      path: '/ecology/:chainId/*',
      lazy: () => import('./Ecology').then((m) => ({ Component: m.Ecology })),
    },
    {
      path: '/gas-account/*',
      lazy: () =>
        import('./GasAccount').then((m) => ({ Component: m.GasAccount })),
    },
    {
      path: '/perps',
      lazy: () =>
        import('./Perps/screen/home').then((m) => ({ Component: m.default })),
    },
    {
      path: '/perps/single-coin/:coin',
      lazy: () =>
        import('./Perps/screen/SingleCoin').then((m) => ({
          Component: m.default,
        })),
    },
    {
      path: '/perps/history/:coin',
      lazy: () =>
        import('./Perps/screen/HistoryPage').then((m) => ({
          Component: m.HistoryPage,
        })),
    },
    {
      path: '/staking',
      lazy: () => import('./Staking').then((m) => ({ Component: m.default })),
    },
    {
      path: '/staking/detail',
      lazy: () =>
        import('./Staking/Detail').then((m) => ({ Component: m.default })),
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
        import('./DesktopSmallSwap').then((m) => ({
          Component: m.DesktopSmallSwap,
        })),
    },
    {
      path: '/desktop/manage-approvals',
      lazy: () =>
        import('./DesktopManageApprovals').then((m) => ({
          Component: m.DesktopManageApprovals,
        })),
    },
  ],
};
