import React from 'react';
import { ConfigProvider } from 'antd';
import { cn } from '@/ui/utils/cn';
import styles from './index.module.css';

// The wrapper's CSS styles every antd Tabs inside it, so each one gets these
// slots. Module-level so ConfigProvider's context keeps its identity.
const TABS_CONFIG = {
  classNames: {
    header: styles.tabsHeader,
    item: styles.tabsItem,
    indicator: styles.tabsIndicator,
  },
};

export const DesktopPageWrap = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, children, ...rest }, ref) => (
  <div ref={ref} className={cn(styles.desktopPageWrap, className)} {...rest}>
    <ConfigProvider tabs={TABS_CONFIG}>{children}</ConfigProvider>
  </div>
));
