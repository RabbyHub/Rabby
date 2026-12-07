import React from 'react';
import { ConfigProvider } from 'antd';
import { cn } from '@/ui/utils/cn';
import { mergeSlotClassNames, SLOT_CLASS_NAMES } from '@/ui/style/antdTheme';
import styles from './index.module.css';

// The wrapper's CSS styles every antd Tabs inside it, so each one gets these
// slots on top of the global ones. Module-level so ConfigProvider's context
// keeps its identity.
const TABS_CONFIG = {
  classNames: mergeSlotClassNames(SLOT_CLASS_NAMES.tabs, {
    header: styles.tabsHeader,
    item: styles.tabsItem,
    indicator: styles.tabsIndicator,
  }),
};

export const DesktopPageWrap = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, children, ...rest }, ref) => (
  <div ref={ref} className={cn(styles.desktopPageWrap, className)} {...rest}>
    <ConfigProvider tabs={TABS_CONFIG}>{children}</ConfigProvider>
  </div>
));
