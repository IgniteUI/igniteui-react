import assert from 'node:assert/strict';
import { test } from 'node:test';
import ts from 'typescript';
import tooltipWithArrow from '../../migrations/19.5.0/tooltip-with-arrow.js';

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
  tooltipWithArrow(host);
  assert.equal(files[file], after);
  tooltipWithArrow(host);
  assert.deepEqual(writes, before === after ? [] : [file]);
}

function migratesLines(t, lines, file) {
  const warn = t.mock.method(console, 'warn', () => {});
  const side = (index) =>
    lines.map((line) => (typeof line === 'string' ? line : line[index])).join('\n');
  migrates(side(0), side(1), file);
  assert.equal(warn.mock.callCount(), 0);
}

function tip(before, after) {
  return [`    <IgrTooltip disableArrow={${before}} />`, `    <IgrTooltip withArrow={${after}} />`];
}

test('inverts the disableArrow prop', (t) => {
  migratesLines(t, [
    "import { IgrTooltip } from 'igniteui-react';",
    'export const App = ({ hidden, visible, a, b, disableArrow, ...rest }) => (',
    '  <>',
    ['    <IgrTooltip disableArrow />', '    <IgrTooltip />'],
    ['    <IgrTooltip anchor="a"\n      disableArrow={true}>', '    <IgrTooltip anchor="a">'],
    ['      <IgrTooltip disableArrow={false} open />', '      <IgrTooltip withArrow open />'],
    '    </IgrTooltip>',
    tip('hidden', '!hidden'),
    tip('!visible', '!!visible'),
    tip('a && b', '!(a && b)'),
    tip('+a', '!(+a)'),
    tip('/* why */ rest.hidden', '/* why */ !rest.hidden'),
    [
      '    <IgrTooltip {...rest} disableArrow={disableArrow} />',
      '    <IgrTooltip {...rest} withArrow={!disableArrow} />',
    ],
    '  </>',
    ');',
  ]);
});

test('drops a negation only from what the code shows to be a boolean', (t) => {
  migratesLines(t, [
    "import { IgrTooltip } from 'igniteui-react';",
    'interface Props { on: boolean; maybe?: boolean; parent?: Props; count: number }',
    'declare function ready(): boolean;',
    'export const App = (props: Props, shown: boolean) => (',
    '  <>',
    tip('!shown', 'shown'),
    tip('!props.on', 'props.on'),
    tip('!!props.count', '!props.count'),
    tip('!props.count', '!!props.count'),
    tip('!props.maybe', '!!props.maybe'),
    tip('!props.parent?.on', '!!props.parent?.on'),
    tip('!ready', '!!ready'),
    '  </>',
    ');',
  ]);
});

test('spells the value out where removing the prop is not safe', (t) => {
  migratesLines(t, [
    "import { IgrTooltip } from 'igniteui-react';",
    'export const App = (props) => (',
    '  <>',
    [
      '    <IgrTooltip {...props} disableArrow />',
      '    <IgrTooltip {...props} withArrow={false} />',
    ],
    ['    <IgrTooltip disableArrow={true}open />', '    <IgrTooltip withArrow={false}open />'],
    ['    <IgrTooltip disableArrow={false}open />', '    <IgrTooltip withArrow={true}open />'],
    '    <IgrTooltip',
    '      // a plain tip',
    ['      disableArrow open', '      withArrow={false} open'],
    '    />',
    tip('/* plain */ true', '/* plain */ false'),
    tip('/* fancy */ false', '/* fancy */ true'),
    '  </>',
    ');',
  ]);
});

test('follows aliases, namespaces and the licensed package, in JavaScript too', (t) => {
  migratesLines(
    t,
    [
      "import { IgrTooltip as Tip } from '@infragistics/igniteui-react';",
      "import * as UI from 'igniteui-react';",
      ['export const a = <Tip disableArrow={x} />;', 'export const a = <Tip withArrow={!x} />;'],
      [
        'export const b = <UI.IgrTooltip disableArrow={false} />;',
        'export const b = <UI.IgrTooltip withArrow />;',
      ],
    ],
    'src/App.jsx',
  );
});

test('inverts assignments to disableArrow on the ref of an IgrTooltip', (t) => {
  migratesLines(t, [
    "import React, { createRef, useRef } from 'react';",
    "import { IgrTooltip } from 'igniteui-react';",
    'export function App({ hidden }) {',
    '  const typed = useRef<IgrTooltip>(null);',
    '  const untyped = useRef(null);',
    '  const hide = () => {',
    ['    typed.current!.disableArrow = hidden;', '    typed.current!.withArrow = !hidden;'],
    ['    untyped.current.disableArrow = true;', '    untyped.current.withArrow = false;'],
    '  };',
    '  return <IgrTooltip ref={untyped} />;',
    '}',
    'class Legacy extends React.Component {',
    '  tip = createRef<IgrTooltip>();',
    [
      '  show() { this.tip.current.disableArrow = !this.props.arrow; }',
      '  show() { this.tip.current.withArrow = !!this.props.arrow; }',
    ],
    '}',
  ]);
  migratesLines(
    t,
    [
      "import { IgrTooltip } from 'igniteui-react';",
      'export const App = () => {',
      '  const tip = useRef(null);',
      ['  tip.current.disableArrow = false;', '  tip.current.withArrow = true;'],
      '  return <IgrTooltip ref={tip} />;',
      '};',
    ],
    'src/App.jsx',
  );
});

test('leaves other components, modules and names alone', (t) => {
  migratesLines(t, [
    "import { IgrTooltip, IgrDropdown } from 'igniteui-react';",
    "import { IgrTooltip as Other } from './tooltip';",
    '// <IgrTooltip disableArrow />',
    'export const App = ({ settings }) => (',
    '  <>',
    '    <IgrTooltip withArrow message="disableArrow" />',
    '    <IgrDropdown disableArrow />',
    '    <Other disableArrow>{settings.disableArrow}</Other>',
    '  </>',
    ');',
  ]);
  migratesLines(t, ["import { IgrBadge } from 'igniteui-react';", 'menu.disableArrow = true;']);
});

test('migrates the rest of a file with a ref read it warns about', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const app = (name, value) => `import { IgrTooltip } from 'igniteui-react';
const tip = useRef<IgrTooltip>(null);
if (tip.current.disableArrow) hide();
tip.current.${name} = ${value};
export const App = () => <IgrTooltip ref={tip} ${name}={${value}} />;
`;
  migrates(app('disableArrow', 'x'), app('withArrow', '!x'));
  assert.equal(warn.mock.callCount(), 2);
});

test('warns about the forms it does not invert, and leaves them alone', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const text = `import { IgrDropdown, IgrTooltip } from 'igniteui-react';
const tip = useRef<IgrTooltip>(null);
const shared = useRef(null);
const menu = useRef<IgrDropdown>(null);
export const App = () => (
  <>
    <IgrTooltip disableArrow withArrow={x} />
    <IgrTooltip disableArrow="false" />
    <IgrTooltip disableArrow={'true'} />
    <IgrTooltip disableArrow={tip.current.disableArrow} />
    <IgrTooltip ref={shared} />
    <IgrDropdown ref={shared} />
  </>
);
if (tip.current?.disableArrow) hide();
x = tip.current.disableArrow;
tip.current.disableArrow ||= x;
y = tip.current.disableArrow = x;
tip.current.disableArrow = !tip.current.disableArrow;
shared.current.disableArrow = x;
const element = tip.current;
element.disableArrow = x;
menu.current.disableArrow = x;
tip.other.disableArrow = x;
`;
  migrates(text, text);
  const at = (message, ...lines) =>
    lines.map((line) => `    src/App.tsx:${line}: disableArrow isn't migrated: ${message}`);
  const expected = [
    ...at('the arrow is set twice, so keep only withArrow by hand', 7),
    ...at('use withArrow, its opposite, by hand', 8, 9, 10, 10, 15, 16, 17, 18, 19, 19),
    ...at('if this is an IgrTooltip, use withArrow, its opposite, by hand', 20, 22, 23, 24),
  ];
  assert.deepEqual(
    warn.mock.calls.map((call) => call.arguments[0]),
    [...expected, ...expected],
  );
});
