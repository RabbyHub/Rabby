import { Button, DrawerProps, Form, Input, InputRef } from 'antd';
import clsx from 'clsx';
import React, {
  useEffect,
  useRef,
  useState,
  useCallback,
  useMemo,
} from 'react';
import { useTranslation } from 'react-i18next';
// Not from the 'ui/component' index, which exports this component: that
// cycle breaks React Refresh on pages that load this file before the index.
import Checkbox from '../Checkbox';
import Field from '../Field';
import { WrappedComponentProps, wrapModalPromise } from '../Modal/WrapPromise';
import Popup from '../Popup';
import styles from './popup.module.css';

interface AuthenticationModalProps extends WrappedComponentProps {
  validationHandler?(password: string): Promise<void>;
  confirmText?: string;
  cancelText?: string;
  confrimClassName?: string;
  title?: string;
  description?: string;
  checklist?: string[];
  defaultChecked?: boolean;
  placeholder?: string;
  getContainer?: DrawerProps['getContainer'];
  btnClassName?: string;
  containerClassName?: string;
  forceRender?: boolean;
}

function useQuestionsCheck(checklist: string[], defaultChecked?: boolean) {
  const QUESTIONS = React.useMemo(() => {
    return checklist.map((item, index) => ({
      index,
      content: item,
      checked: !!defaultChecked,
    }));
  }, [checklist, defaultChecked]);

  const [questionChecks, setQuestionChecks] = React.useState(QUESTIONS);

  type TIndex = typeof QUESTIONS[number]['index'];
  const toggleCheckedByIndex = React.useCallback((index: TIndex) => {
    setQuestionChecks((prev) =>
      prev.map((item) =>
        item.index === index ? { ...item, checked: !item.checked } : item
      )
    );
  }, []);

  const reset = useCallback(() => {
    setQuestionChecks((prev) => {
      return prev.map((item) => ({
        ...item,
        checked: false,
      }));
    });
  }, []);

  return {
    questionChecks,
    isAllChecked: React.useMemo(
      () => questionChecks.every((item) => item.checked),
      [questionChecks]
    ),
    toggleCheckedByIndex,
    reset,
  };
}

const AuthenticationPopup = ({
  description,
  checklist = [],
  defaultChecked,
  validationHandler,
  onFinished,
  onCancel,
  wallet,
  cancelText,
  confirmText = 'Confirm',
  title = 'Enter Password',
  placeholder,
  getContainer,
  confrimClassName,
  btnClassName,
  containerClassName,
  forceRender,
}: AuthenticationModalProps) => {
  const [visible, setVisible] = useState(false);
  const [form] = Form.useForm();
  const { t } = useTranslation();
  const inputRef = useRef<InputRef>(null);
  const {
    questionChecks,
    isAllChecked,
    toggleCheckedByIndex,
    reset,
  } = useQuestionsCheck(checklist, defaultChecked);
  const height = useMemo(() => {
    if (!description && checklist.length <= 0) return 240;
    if (description && checklist.length <= 0) return 280;
    return 446;
  }, [description, checklist]);

  const [force, setForceRender] = useState(!!forceRender);

  const handleSubmit = async ({ password }: { password: string }) => {
    try {
      if (validationHandler) {
        await validationHandler(password);
      } else {
        await wallet?.verifyPassword(password);
      }
      setForceRender(false);
      onFinished();
      setVisible(false);
    } catch (e: any) {
      form.setFields([
        {
          name: 'password',
          errors: [
            e?.message || t('component.AuthenticationModal.passwordError'),
          ],
        },
      ]);
    }
  };

  const handleCancel = () => {
    setForceRender(false);
    setVisible(false);
    onCancel();
  };

  useEffect(() => {
    setTimeout(() => {
      setVisible(true);
    });
  }, []);

  // Focus after the open animation: the drawer focuses its own panel on open
  // (stealing autoFocus), and focusing mid-animation breaks layout in Firefox tab.
  const handleAfterOpenChange = useCallback((open: boolean) => {
    if (open) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <Popup
      className={clsx(
        'input-password-popup',
        'custom-popup is-support-darkmode is-new',
        { 'has-desc': !!description },
        containerClassName
      )}
      open={visible}
      title={title}
      onCancel={handleCancel}
      size={height}
      isSupportDarkMode
      getContainer={getContainer}
      push={false}
      key={String(visible)}
      forceRender={force}
      afterOpenChange={handleAfterOpenChange}
    >
      {description && (
        <div className="mb-20 font-normal text-[14px] leading-[16px] text-center text-r-neutral-body">
          {description}
        </div>
      )}
      {checklist.length > 0 && (
        <div className={styles.fieldList}>
          {questionChecks.map((q) => {
            const handleClickItem = () => {
              toggleCheckedByIndex(q.index);
            };
            return (
              <Field
                className="bg-r-neutral-card-1 text-[13px] px-12 py-[13px]"
                key={`item-${q.index}`}
                leftIcon={
                  <Checkbox
                    checked={q.checked}
                    width={'20px'}
                    height={'20px'}
                    background="var(--r-green-default, #2ABB7F)"
                    unCheckBackground="var(--r-neutral-line, rgba(255, 255, 255, 0.1))"
                    onChange={handleClickItem}
                  />
                }
                rightIcon={null}
                onClick={handleClickItem}
              >
                {q.content}
              </Field>
            );
          })}
        </div>
      )}
      <Form onFinish={handleSubmit} form={form}>
        <div className={styles.authFormItem}>
          <Form.Item
            name="password"
            rules={[
              {
                required: true,
                message: t('component.AuthenticationModal.passwordRequired'),
              },
            ]}
          >
            <Input
              className="popup-input"
              placeholder={
                placeholder ??
                t('component.AuthenticationModal.passwordPlaceholder')
              }
              type="password"
              size="large"
              ref={inputRef}
              spellCheck={false}
            />
          </Form.Item>
        </div>
        <div
          className={clsx(
            'flex pt-6 popup-footer px-20',
            btnClassName,
            cancelText ? 'justify-between' : 'justify-center'
          )}
        >
          {cancelText && (
            <Button
              size="large"
              type="primary"
              className="w-[172px] rabby-btn-ghost"
              ghost
              onClick={handleCancel}
            >
              {cancelText}
            </Button>
          )}
          <Button
            type="primary"
            size="large"
            htmlType="submit"
            className={
              confrimClassName
                ? confrimClassName
                : clsx(cancelText ? 'w-[172px]' : 'w-[200px]')
            }
            disabled={checklist.length > 0 ? !isAllChecked : false}
          >
            {confirmText}
          </Button>
        </div>
      </Form>
    </Popup>
  );
};

const AuthenticationPopupPromise = wrapModalPromise<AuthenticationModalProps>(
  AuthenticationPopup
);

export default AuthenticationPopupPromise;
