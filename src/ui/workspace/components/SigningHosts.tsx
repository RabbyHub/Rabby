import React from 'react';
import {
  GlobalSignerPortal,
  GlobalTypedDataSignerPortal,
} from '@/ui/component/MiniSignV2/components';
import { PortalHost } from '@/ui/component/PortalHost';

/**
 * Shows the in-page signing panels (MiniSign) that pages open for
 * transactions and typed data, as on the extension's desktop pages.
 */
const SigningHosts = () => (
  <>
    <PortalHost />
    <GlobalSignerPortal isDesktop />
    <GlobalTypedDataSignerPortal isDesktop />
  </>
);

export default SigningHosts;
