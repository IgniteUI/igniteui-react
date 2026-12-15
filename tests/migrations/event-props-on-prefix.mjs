import assert from 'node:assert/strict';
import { test } from 'node:test';
import ts from 'typescript';
import eventPropsOnPrefix from '../../migrations/19.0.0/event-props-on-prefix.js';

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
  eventPropsOnPrefix(host);
  assert.equal(files[file], after);
  eventPropsOnPrefix(host);
  assert.deepEqual(writes, before === after ? [] : [file]);
}

test('adapts inline handlers, casting the sender in TypeScript only', () => {
  for (const [file, cast] of [
    ['src/App.tsx', ' as IgrSwitch'],
    ['src/App.jsx', ''],
  ]) {
    migrates(
      `import { IgrCheckbox, IgrSwitch } from 'igniteui-react';

export const App = ({ setChecked }) => (
  <>
    <IgrCheckbox change={(s, e) => console.log(e.detail.checked)} />
    <IgrSwitch change={(s, e) => setChecked(s.checked)} />
    <IgrCheckbox change={s => setChecked(true)} />
    <IgrSwitch change={function (sender) { setChecked(sender.checked, event); }} />
    <IgrCheckbox change={() => setChecked(false)} />
  </>
);
`,
      `import { IgrCheckbox, IgrSwitch } from 'igniteui-react';

export const App = ({ setChecked }) => (
  <>
    <IgrCheckbox onChange={(e) => console.log(e.detail.checked)} />
    <IgrSwitch onChange={(e) => { const s = e.currentTarget${cast}; return setChecked(s.checked); }} />
    <IgrCheckbox onChange={() => setChecked(true)} />
    <IgrSwitch onChange={function (igEvent) { const sender = igEvent.currentTarget${cast}; setChecked(sender.checked, event); }} />
    <IgrCheckbox onChange={() => setChecked(false)} />
  </>
);
`,
      file,
    );
  }
});

test('adapts named, variable and useCallback handlers, keeping CRLF line breaks', () => {
  for (const newLine of ['\n', '\r\n']) {
    migrates(
      `import { IgrCheckbox, IgrInput } from 'igniteui-react';
import { useCallback } from 'react';

function changed(sender, args) {
  console.log(sender.checked);
}

function changedOnOneLine(sender, args) { console.log(sender.checked); }

let logged = (s, e) => console.log(e.detail);

export function App() {
  const typed = useCallback((s, e) => console.log(e.detail), []);
  return (
    <>
      <IgrCheckbox change={changed} />
      <IgrCheckbox change={changedOnOneLine} />
      <IgrInput inputOcurred={typed} />
      <IgrInput change={logged} />
    </>
  );
}
`.replaceAll('\n', newLine),
      `import { IgrCheckbox, IgrInput } from 'igniteui-react';
import { useCallback } from 'react';

function changed(args) {
  const sender = args.currentTarget;
  console.log(sender.checked);
}

function changedOnOneLine(args) { const sender = args.currentTarget; console.log(sender.checked); }

let logged = (e) => console.log(e.detail);

export function App() {
  const typed = useCallback((e) => console.log(e.detail), []);
  return (
    <>
      <IgrCheckbox onChange={changed} />
      <IgrCheckbox onChange={changedOnOneLine} />
      <IgrInput onInput={typed} />
      <IgrInput onChange={logged} />
    </>
  );
}
`.replaceAll('\n', newLine),
      'src/App.jsx',
    );
  }
});

test('adapts class members and functions bound with bind(this), but not constructor-assigned ones', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  for (const [file, cast] of [
    ['src/App.tsx', ' as IgrCheckbox'],
    ['src/App.jsx', ''],
  ]) {
    migrates(
      `import { IgrCheckbox, IgrInput, IgrSwitch } from 'igniteui-react';
import { Component } from 'react';

function logged(s, e) { console.log(e.detail); }

export class App extends Component {
  constructor(props) {
    super(props);
    this.changed = this.changed.bind(this);
    this.assigned = (s, e) => console.log(e.detail);
  }

  changed(sender, args) {
    this.setState({ checked: sender.checked });
  }

  toggled = (s, e) => this.setState({ on: e.detail.checked });

  render() {
    return (
      <>
        <IgrCheckbox change={this.changed} />
        <IgrSwitch change={this.toggled.bind(this)} />
        <IgrInput change={logged.bind(this)} />
        <IgrInput change={this.assigned} />
      </>
    );
  }
}
`,
      `import { IgrCheckbox, IgrInput, IgrSwitch } from 'igniteui-react';
import { Component } from 'react';

function logged(e) { console.log(e.detail); }

export class App extends Component {
  constructor(props) {
    super(props);
    this.changed = this.changed.bind(this);
    this.assigned = (s, e) => console.log(e.detail);
  }

  changed(args) {
    const sender = args.currentTarget${cast};
    this.setState({ checked: sender.checked });
  }

  toggled = (e) => this.setState({ on: e.detail.checked });

  render() {
    return (
      <>
        <IgrCheckbox onChange={this.changed} />
        <IgrSwitch onChange={this.toggled.bind(this)} />
        <IgrInput onChange={logged.bind(this)} />
        <IgrInput change={this.assigned} />
      </>
    );
  }
}
`,
      file,
    );
  }
  const unknown = "change isn't renamed: its handler isn't a function this migration can find";
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments[0]),
    ['tsx:25', 'tsx:26', 'jsx:25', 'jsx:26'].map((place) => `    src/App.${place}: ${unknown}`),
  );
});

test('types new event parameters, keeps annotations, and warns about what 19 lacks', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  migrates(
    `import { IgrButton, IgrCheckbox, IgrInput, IgrSwitch } from 'igniteui-react';

function checked(s: IgrCheckbox) {
  console.log(s.checked);
}

const shared = (s: IgrCheckboxBase, e: IgrCheckboxChangeEventArgs) => console.log(s.checked, e.detail);

export const App = () => (
  <>
    <IgrCheckbox change={checked} />
    <IgrCheckbox change={shared} />
    <IgrSwitch change={shared} />
    <IgrButton clicked={(s, e: IgrVoidEventArgs) => s.nativeElement.focus()} />
    <IgrInput inputOcurred={(s, e: IgrComponentValueChangedEventArgs) => e.nativeElement} inputOccurred={(s, e) => s} />
  </>
);
`,
    `import { IgrButton, IgrCheckbox, IgrInput, IgrSwitch } from 'igniteui-react';

function checked(event: CustomEvent) {
  const s = event.currentTarget as IgrCheckbox;
  console.log(s.checked);
}

const shared = (e: IgrCheckboxChangeEventArgs) => { const s = e.currentTarget as IgrCheckboxBase; return console.log(s.checked, e.detail); };

export const App = () => (
  <>
    <IgrCheckbox onChange={checked} />
    <IgrCheckbox onChange={shared} />
    <IgrSwitch onChange={shared} />
    <IgrButton onClick={(e: IgrVoidEventArgs) => { const s = e.currentTarget as IgrButton; return s.nativeElement.focus(); }} />
    <IgrInput onInput={(e: IgrComponentValueChangedEventArgs) => e.nativeElement} inputOccurred={(s, e) => s} />
  </>
);
`,
  );
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments[0]),
    [
      '    src/App.tsx:14: s.nativeElement: the sender is now the element itself',
      '    src/App.tsx:14: IgrVoidEventArgs should become a React MouseEvent type',
      '    src/App.tsx:15: e.nativeElement: igniteui-react 19 events have no nativeElement',
    ],
  );
});

test('follows aliases, namespaces and the licensed package, and leaves other props alone', () => {
  migrates(
    `import { IgrCheckbox as Check, IgrCombo, IgrSelect } from '@infragistics/igniteui-react';
import * as UI from 'igniteui-react';
import { IgrSwitch } from './my-switch';

export const App = ({ IgrCheckbox }) => (
  <>
    <Check change={(s, e) => s.checked} />
    <UI.IgrInput change={(s, e) => s.value} />
    <IgrCombo change={(s, e) => e} />
    <IgrSelect change={(s, e) => e} />
    <IgrSwitch change={(s, e) => e} />
    <IgrCheckbox change={(s, e) => e} />
    <UI.IgrCheckbox onChange={(e) => e} title="change" />
  </>
);
`,
    `import { IgrCheckbox as Check, IgrCombo, IgrSelect } from '@infragistics/igniteui-react';
import * as UI from 'igniteui-react';
import { IgrSwitch } from './my-switch';

export const App = ({ IgrCheckbox }) => (
  <>
    <Check onChange={(e) => { const s = e.currentTarget as Check; return s.checked; }} />
    <UI.IgrInput onChange={(e) => { const s = e.currentTarget as UI.IgrInput; return s.value; }} />
    <IgrCombo change={(s, e) => e} />
    <IgrSelect change={(s, e) => e} />
    <IgrSwitch change={(s, e) => e} />
    <IgrCheckbox change={(s, e) => e} />
    <UI.IgrCheckbox onChange={(e) => e} title="change" />
  </>
);
`,
  );
});

test('warns about the handlers it cannot adapt, and leaves their props alone', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const kept = `import { IgrButton, IgrCheckbox, IgrSwitch } from 'igniteui-react';
import { imported } from './handlers';

export function exported(s, e) {}
function called(s, e) {}
called(null, null);
function rest(...args) {}
function destructured({ checked }, e) {}
function withThis(this: IgrCheckbox, s) {}
function shared(s, e) { return s.checked; }
function clicked(s) { s.focus(); }
function usesArguments(s, e) { console.log(arguments[1]); }
function redeclared(s, e) { var s = s; }

export const App = ({ onChange }) => (
  <>
    <IgrCheckbox change={imported} />
    <IgrCheckbox change={onChange} />
    <IgrCheckbox change={exported} />
    <IgrCheckbox change={called} />
    <IgrCheckbox change={rest} />
    <IgrCheckbox change={destructured} />
    <IgrCheckbox change={withThis} />
    <IgrCheckbox change={shared} />
    <IgrSwitch change={shared} />
    <IgrButton clicked={clicked} />
    <IgrCheckbox change={usesArguments} />
    <IgrCheckbox change={function () { console.log(this.checked); }} />
    <IgrCheckbox change={redeclared} />
    <IgrCheckbox change={(s, e) => { s = s || e; }} />
    <IgrCheckbox change={(s, e) => e} onChange={(e) => e} />
    <IgrCheckbox change={(s /* sender */, e) => e} />
  </>
);
`;
  migrates(kept, kept);
  const reason = (line, message, prop = 'change') =>
    `    src/App.tsx:${line}: ${prop} isn't renamed: ${message}`;
  const unknown = "its handler isn't a function this migration can find";
  const parameters = "its handler's parameters aren't one or two plain names";
  const untyped = 'type its sender, as it serves different elements';
  const thisOrArguments = 'its handler uses this or arguments, which change in 19';
  const reassigned = 'its handler reassigns or redeclares its sender';
  const expected = [
    reason(17, unknown),
    reason(18, unknown),
    reason(19, 'its handler exported is also used elsewhere'),
    reason(20, 'its handler called is also used elsewhere'),
    reason(21, parameters),
    reason(22, parameters),
    reason(23, parameters),
    reason(24, untyped),
    reason(25, untyped),
    reason(26, 'its handler needs a React MouseEvent parameter type', 'clicked'),
    reason(27, thisOrArguments),
    reason(28, thisOrArguments),
    reason(29, reassigned),
    reason(30, reassigned),
    reason(31, 'the element already has onChange'),
    reason(32, 'adapting its handler would drop a comment'),
  ];
  // migrates() runs the migration twice
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments[0]),
    [...expected, ...expected],
  );
});
