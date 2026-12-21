import { readFileSync } from 'fs';
import { resolve } from 'path';
import React, { act, createElement } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { JsxEmit, ModuleKind, transpileModule } from 'typescript';
import { runInNewContext } from 'vm';

// The real token approval drawer is portaled outside the action list.
const Actions = ({ data }: { data: { label: string } }) =>
  createElement(
    'section',
    null,
    data.label,
    createPortal(
      createElement('input', { 'aria-label': data.label }),
      document.body
    )
  );

function loadTxTypeComponent(): React.ComponentType<any> {
  const file = resolve(
    __dirname,
    '../../src/ui/views/Approval/components/SignTx.tsx'
  );
  const { outputText } = transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: {
      module: ModuleKind.CommonJS,
      jsx: JsxEmit.React,
      esModuleInterop: true,
    },
  });
  const modules = {
    react: React,
    './Actions': Actions,
    './TxComponents/Loading': () => createElement('p', null, 'Loading'),
  };
  const exports = {} as { TxTypeComponent: React.ComponentType<any> };
  runInNewContext(outputText, {
    exports,
    require: (id: string) => modules[id] || {},
  });
  return exports.TxTypeComponent;
}

it('retains an open editor with evaluated data during risk checks and clears it on a full explain', () => {
  const previousActEnvironment = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  const TxTypeComponent = loadTxTypeComponent();
  const container = document.createElement('div');
  const root = createRoot(container);
  const render = (
    keepActionEditors: boolean,
    isReady: boolean,
    label: string
  ) =>
    act(() =>
      root.render(
        createElement(TxTypeComponent, {
          chain: {},
          actionData: { label },
          multiAction: {},
          keepActionEditors,
          isReady,
        })
      )
    );
  const editor = () => document.body.querySelector('input');
  try {
    render(true, false, 'Initial');
    expect(container.textContent).toBe('Loading');
    expect(editor()).toBeNull();
    render(true, true, 'Reviewed');
    const input = editor()!;
    input.value = '12.5';

    render(true, false, 'Updated');
    expect(
      container.querySelector('section')!.closest('[hidden]')
    ).not.toBeNull();
    expect(editor()).toBe(input);
    expect(input.getAttribute('aria-label')).toBe('Reviewed');

    render(true, true, 'Updated');
    expect(input.getAttribute('aria-label')).toBe('Updated');
    expect(editor()!.value).toBe('12.5');
    render(false, false, 'New transaction');
    expect(editor()).toBeNull();
    render(true, false, 'New transaction');
    expect(container.textContent).toBe('Loading');
    expect(editor()).toBeNull();
  } finally {
    act(() => root.unmount());
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  }
});
