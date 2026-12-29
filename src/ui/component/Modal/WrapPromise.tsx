import React from 'react';
import { createRoot } from 'react-dom/client';
import { AntdProvider } from '@/ui/style/AntdProvider';

// eslint-disable-next-line @typescript-eslint/ban-types
export type WrappedComponentProps<T = {}> = {
  onFinished(...args: any[]): void;
  onCancel(): void;
  wallet: import('@/ui/utils').WalletControllerType;
} & T;

// eslint-disable-next-line @typescript-eslint/ban-types
type FunctionalComponent<P = {}> =
  | ((p: P) => React.JSX.Element | null)
  | React.FC<P>;

export const wrapModalPromise =
  <T extends WrappedComponentProps>(Component: FunctionalComponent<T>) =>
  (props: Partial<T>) => {
    const div = document.createElement('div');
    document.body.appendChild(div);
    const root = createRoot(div);
    // After the close animation.
    const destroy = () => {
      setTimeout(() => {
        root.unmount();
        div.remove();
      }, 1000);
    };

    return new Promise<void>((resolve, reject) => {
      // A caller's own onFinished / onCancel replaces resolve / reject.
      const handleFinished = (...args: any[]) => {
        destroy();
        if (props.onFinished) {
          props.onFinished(...args);
        } else {
          resolve();
        }
      };
      const handleCancel = () => {
        destroy();
        if (props.onCancel) {
          props.onCancel();
        } else {
          reject();
        }
      };

      root.render(
        <AntdProvider>
          {/* @ts-expect-error we know T would be valid */}
          <Component
            {...props}
            onFinished={handleFinished}
            onCancel={handleCancel}
          />
        </AntdProvider>
      );
    });
  };
