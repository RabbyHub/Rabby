import React from 'react';

import { Input, InputProps, InputRef } from 'antd';
import useSyncStaleValue from '@/ui/hooks/useDebounceValue';

/**
 * @description same as antd's Input, but with debounce
 */
const DebouncedInput = React.forwardRef(
  (
    {
      debounce = 250,
      ...props
    }: Omit<InputProps, 'value' | 'onChange'> & {
      value?: string;
      onChange?: (value: string) => any;
      debounce?: number;
    },
    ref: React.ForwardedRef<InputRef>
  ) => {
    const inputRef = React.useRef<InputRef>(null);
    // Tooltip and Popover anchor their popup to the InputRef's nativeElement.
    React.useImperativeHandle(ref, () => inputRef.current as InputRef);

    const [value, _setValue] = React.useState<string>(props.value || '');

    React.useEffect(() => {
      _setValue(props.value || '');
    }, [props.value]);

    React.useEffect(() => {
      if (props.autoFocus) inputRef.current?.focus();
    }, [props.autoFocus]);

    const debouncedValue = useSyncStaleValue(value, debounce);
    React.useEffect(() => {
      props.onChange?.(debouncedValue);
    }, [debouncedValue]);

    return (
      <Input
        {...props}
        ref={inputRef}
        value={value}
        onChange={(evt) => {
          _setValue(evt.target.value || '');
        }}
      />
    );
  }
);

export default DebouncedInput;
