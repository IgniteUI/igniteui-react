import assert from 'node:assert/strict';
import { test } from 'node:test';
import ts from 'typescript';
import enumStringLiterals from '../../migrations/19.0.0/enum-string-literals.js';

/** Asserts the migration turns `before` into `after`, then changes nothing more */
function migrates(before, after, file = 'src/App.tsx') {
  const files = { [file]: before };
  const writes = [];
  const host = {
    root: '.',
    typescript: ts,
    files: () => Object.keys(files),
    read: (path) => files[path],
    write: (path, content) => {
      writes.push(path);
      files[path] = content;
    },
  };
  enumStringLiterals(host);
  assert.equal(files[file], after);
  enumStringLiterals(host);
  assert.deepEqual(writes, before === after ? [] : [file]);
}

const warnings = (warn, count) => warn.mock.calls.slice(0, count).map((call) => call.arguments[0]);

test('replaces the members of each enum by their string values, and removes the imports', () => {
  migrates(
    `import { ButtonVariant, CheckboxBaseLabelPosition, DropdownPlacement, IgrButton, MaskInputValueMode } from 'igniteui-react';

export const App = ({ primary }) => (
  <>
    <IgrButton variant={ButtonVariant.Outlined}>{ButtonVariant.Fab}</IgrButton>
    <IgrButton variant={primary ? ButtonVariant.Contained : ButtonVariant.Flat} />
    <IgrButton variant={(ButtonVariant.Flat)} />
  </>
);
export const placements = [DropdownPlacement.TopStart, DropdownPlacement.LeftEnd, DropdownPlacement.Bottom];
export const mode = MaskInputValueMode.WithFormatting;
export const isAfter = (position) => position === CheckboxBaseLabelPosition.After;
`,
    `import { IgrButton } from 'igniteui-react';

export const App = ({ primary }) => (
  <>
    <IgrButton variant="outlined">{'fab'}</IgrButton>
    <IgrButton variant={primary ? 'contained' : 'flat'} />
    <IgrButton variant="flat" />
  </>
);
export const placements = ['top-start', 'left-end', 'bottom'];
export const mode = 'withFormatting';
export const isAfter = (position) => position === 'after';
`,
    'src/App.jsx',
  );
});

test('makes the import type-only where only type uses are left', () => {
  migrates(
    `import { ButtonVariant, MaskInputValueMode } from 'igniteui-react';

export const variant = ButtonVariant.Flat;
export let mode: MaskInputValueMode;
`,
    `import { type MaskInputValueMode } from 'igniteui-react';

export const variant = 'flat';
export let mode: MaskInputValueMode;
`,
  );
  migrates(
    `import { ButtonVariant, MaskInputValueMode } from 'igniteui-react';

export let variant: ButtonVariant = ButtonVariant.Flat;
export const mode = MaskInputValueMode.Raw;
`,
    `import { type ButtonVariant } from 'igniteui-react';

export let variant: ButtonVariant = 'flat';
export const mode = 'raw';
`,
  );
});

test('follows aliases, namespaces and the licensed package', () => {
  migrates(
    `import { ButtonVariant as Variant, IgrButton } from '@infragistics/igniteui-react';
import * as UI from 'igniteui-react';

export const a = <IgrButton variant={Variant.Outlined} />;
export const b = <UI.IgrButton variant={UI.ButtonVariant.Fab} />;
export let c: UI.ButtonVariant = UI.ButtonVariant.Flat;
`,
    `import { IgrButton } from '@infragistics/igniteui-react';
import * as UI from 'igniteui-react';

export const a = <IgrButton variant="outlined" />;
export const b = <UI.IgrButton variant="fab" />;
export let c: UI.ButtonVariant = 'flat';
`,
  );
});

test('removes the converted specifiers of a declaration, keeping the others', () => {
  const line = (clause) => (clause ? `import ${clause} from 'igniteui-react';\n` : '');
  for (const [before, after] of [
    ['{ ButtonVariant, MaskInputValueMode }', ''],
    ['{ IgrButton, ButtonVariant, MaskInputValueMode }', '{ IgrButton }'],
    ['{ IgrButton, ButtonVariant, IgrInput, MaskInputValueMode }', '{ IgrButton, IgrInput }'],
    ['{ ButtonVariant, IgrButton, MaskInputValueMode }', '{ IgrButton }'],
    ['{ IgrButton, ButtonVariant, MaskInputValueMode, }', '{ IgrButton, }'],
    ['Ig, { ButtonVariant, MaskInputValueMode }', 'Ig'],
  ]) {
    migrates(
      `${line(before)}export const values = [ButtonVariant.Flat, MaskInputValueMode.Raw];\n`,
      `${line(after)}export const values = ['flat', 'raw'];\n`,
      'src/App.jsx',
    );
  }
});

test('removes unused imports of what 19 has no value for, but not type-only ones of its types', () => {
  migrates(
    `import { ButtonVariant, IgrButton, SizableComponentSize } from 'igniteui-react';
import type { MaskInputValueMode, SizableComponentSize as Size } from 'igniteui-react';
`,
    `import { IgrButton } from 'igniteui-react';
import type { MaskInputValueMode } from 'igniteui-react';
`,
  );
});

test('leaves other enums, other modules, shadowing names, comments and strings alone', () => {
  migrates(
    `import { ButtonVariant, DateRangeType } from 'igniteui-react';
import { ButtonVariant as Mine } from './my-enums';

export const a = [ButtonVariant.Flat, DateRangeType.Specific, Mine.Flat];
export function f(ButtonVariant) {
  // ButtonVariant.Outlined
  return [ButtonVariant.Flat, 'ButtonVariant.Fab'];
}
`,
    `import { DateRangeType } from 'igniteui-react';
import { ButtonVariant as Mine } from './my-enums';

export const a = ['flat', DateRangeType.Specific, Mine.Flat];
export function f(ButtonVariant) {
  // ButtonVariant.Outlined
  return [ButtonVariant.Flat, 'ButtonVariant.Fab'];
}
`,
  );
});

test('warns about the uses it cannot replace, or only by dropping a comment, and keeps their imports', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const unsupported = `import { ButtonVariant, IgrButton, SizableComponentSize } from 'igniteui-react';
import * as UI from 'igniteui-react';

export const a = ButtonVariant.Flat;
export const b = ButtonVariant[key];
export const c = Object.values(ButtonVariant);
export const d = ButtonVariant.Huge;
export type E = ButtonVariant.Outlined;
export type F = keyof typeof ButtonVariant;
export const g = <IgrButton variant={/* primary */ ButtonVariant.Outlined} />;
export const h = ButtonVariant /* legacy */.Fab;
export type I = UI.ButtonVariant.Flat;
export const k = SizableComponentSize.Large;
export let l: SizableComponentSize;
`;
  migrates(unsupported, unsupported.replace('ButtonVariant.Flat;', "'flat';"));
  const typeOnly = (name) =>
    `${name} is a type only in igniteui-react 19: replace this use by a string value`;
  const removed = 'SizableComponentSize has no replacement in igniteui-react 19: remove this use';
  assert.deepEqual(warnings(warn, 10), [
    ...[5, 6, 7, 8, 9, 10, 11].map(
      (line) => `    src/App.tsx:${line}: ${typeOnly('ButtonVariant')}`,
    ),
    `    src/App.tsx:13: ${removed}`,
    `    src/App.tsx:14: ${removed}`,
    `    src/App.tsx:12: ${typeOnly('UI.ButtonVariant')}`,
  ]);
});

test('warns about members whose 18 number matters, also when wrapped, rather than changing what the code does', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const numeric = `import { ButtonVariant } from 'igniteui-react';

export const a = labels[ButtonVariant.Flat];
export const b = ButtonVariant.Flat < ButtonVariant.Fab;
export const c = { [ButtonVariant.Outlined]: 'Outlined' };
export const d = -ButtonVariant.Contained;
export const e = (ButtonVariant.Flat) + 1;
export const f = (ButtonVariant.Flat as number) + 1;
export const h = (ButtonVariant.Fab as string) === variant;
`;
  migrates(numeric, numeric.replace('(ButtonVariant.Fab as string)', "('fab' as string)"));
  const number = (member) =>
    `${member} is a number in igniteui-react 18 and a string in 19: rewrite this use by hand`;
  assert.deepEqual(
    warnings(warn, 7),
    [
      [3, 'Flat'],
      [4, 'Flat'],
      [4, 'Fab'],
      [5, 'Outlined'],
      [6, 'Contained'],
      [7, 'Flat'],
      [8, 'Flat'],
    ].map(([line, member]) => `    src/App.tsx:${line}: ${number(`ButtonVariant.${member}`)}`),
  );
});

test('keeps the comments of import specifiers, else the import, with a warning', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  migrates(
    `import {
  ButtonVariant,
  // the button component
  IgrButton,
} from 'igniteui-react';

export const variant = ButtonVariant.Flat;
`,
    `import {
  // the button component
  IgrButton,
} from 'igniteui-react';

export const variant = 'flat';
`,
  );
  const commented = `import {
  IgrButton, // the button component
  ButtonVariant,
} from 'igniteui-react';
import { /* modes */ MaskInputValueMode } from 'igniteui-react';

export const values = [ButtonVariant.Flat, MaskInputValueMode.Raw];
`;
  migrates(
    commented,
    commented.replace('ButtonVariant.Flat, MaskInputValueMode.Raw', "'flat', 'raw'"),
  );
  const left = 'left an unused enum import in place to keep a comment: remove it by hand';
  assert.deepEqual(warnings(warn, 2), [`    src/App.tsx:2: ${left}`, `    src/App.tsx:5: ${left}`]);
});
