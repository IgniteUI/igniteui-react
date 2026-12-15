import assert from 'node:assert/strict';
import { test } from 'node:test';
import ts from 'typescript';
import propStringValues from '../../migrations/19.0.0/prop-string-values.js';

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
  propStringValues(host);
  assert.equal(files[file], after);
  propStringValues(host);
  assert.deepEqual(writes, before === after ? [] : [file]);
}

test('converts the string values of boolean, number and string-union props', () => {
  migrates(
    `import { IgrButton, IgrCheckbox, IgrSlider, IgrSwitch } from 'igniteui-react';

export const App = () => (
  <>
    <IgrCheckbox checked="true" disabled={'false'} required />
    <IgrSwitch checked={\`false\`} required="true" />
    <IgrButton disabled="false" variant="Outlined" />
    <IgrSlider value="5" min="-10" max="2.5" step="0.50" disabled="true" />
  </>
);
`,
    `import { IgrButton, IgrCheckbox, IgrSlider, IgrSwitch } from 'igniteui-react';

export const App = () => (
  <>
    <IgrCheckbox checked={true} disabled={false} required />
    <IgrSwitch checked={false} required={true} />
    <IgrButton disabled={false} variant="outlined" />
    <IgrSlider value={5} min={-10} max={2.5} step={0.5} disabled={true} />
  </>
);
`,
  );
});

test('follows aliases, namespaces and the licensed package, in JavaScript too', () => {
  migrates(
    `import { IgrSwitch as Switch } from '@infragistics/igniteui-react';
import * as UI from 'igniteui-react';

export const a = <Switch checked="false" />;
export const b = <UI.IgrButton variant="FAB" />;
`,
    `import { IgrSwitch as Switch } from '@infragistics/igniteui-react';
import * as UI from 'igniteui-react';

export const a = <Switch checked={false} />;
export const b = <UI.IgrButton variant="fab" />;
`,
    'src/App.jsx',
  );
});

test('leaves other props, other components, expressions and valid values alone', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const unchanged = `import { IgrButton, IgrCheckbox, IgrInput } from 'igniteui-react';
import { IgrSwitch } from './my-switch';

// <IgrCheckbox checked="true" />
export const App = ({ flag }) => (
  <>
    <IgrInput value="true" />
    <IgrCheckbox label="10" checked={flag} disabled={1} />
    <IgrSwitch checked="true" />
    <IgrButton variant={'outlined'} />
  </>
);
`;
  migrates(unchanged, unchanged);
  assert.equal(warn.mock.callCount(), 0);
});

test('warns about the string values it does not convert', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const invalid = `import { IgrButton, IgrCheckbox, IgrSlider } from 'igniteui-react';

export const App = () => (
  <>
    <IgrCheckbox checked="yes" required="True" disabled={/* off */ 'false'} />
    <IgrSlider max="ten" />
    <IgrButton variant="huge" />
    <IgrButton variant={2} />
  </>
);
`;
  migrates(invalid, invalid);
  const variants = 'use one of contained, flat, outlined, fab';
  assert.deepEqual(
    warn.mock.calls.slice(0, 6).map((call) => call.arguments[0]),
    [
      `    src/App.tsx:5: checked isn't converted: use {true} or {false}`,
      `    src/App.tsx:5: required isn't converted: use {true} or {false}`,
      `    src/App.tsx:5: disabled isn't converted: its value holds a comment`,
      `    src/App.tsx:6: max isn't converted: use a number`,
      `    src/App.tsx:7: variant isn't converted: ${variants}`,
      `    src/App.tsx:8: variant isn't converted: ${variants}`,
    ],
  );
});
