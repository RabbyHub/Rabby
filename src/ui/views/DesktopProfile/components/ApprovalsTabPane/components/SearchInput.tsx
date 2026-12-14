import React from 'react';
import { Input, InputProps } from 'antd';
import clsx from 'clsx';

// const SearchInput = React.forwardRef<InputProps>();
const SearchInput = function (props: InputProps) {
  const [isFocusing, setIsFocusing] = React.useState(false);
  const { onFocus, onBlur } = props;

  const handleFocus = React.useCallback(
    (e) => {
      setIsFocusing(true);
      onFocus?.(e);
    },
    [onFocus]
  );

  const handleBlur = React.useCallback(
    (e) => {
      setIsFocusing(false);
      onBlur?.(e);
    },
    [onBlur]
  );

  return (
    <div className={clsx('search-input-wrapper', isFocusing && 'is-focusing')}>
      <Input
        {...props}
        classNames={{
          root: 'am-search-input-root',
          input: 'am-search-input-field',
          prefix: 'am-search-input-prefix',
        }}
        // ref={ref as any}
        onFocus={handleFocus}
        onBlur={handleBlur}
      />
    </div>
  );
};

export default SearchInput;
