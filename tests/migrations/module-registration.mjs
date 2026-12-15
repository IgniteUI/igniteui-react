import assert from 'node:assert/strict';
import { test } from 'node:test';
import ts from 'typescript';
import {
  removeDeprecatedModules,
  removeObsoleteModules,
} from '../../migrations/19.0.0/module-registration.js';

/** Asserts `migration` turns `before` into `after` in src/App.tsx, next to `others`, then changes nothing more */
function migrates(migration, before, after, others = {}) {
  const files = { 'src/App.tsx': before, ...others };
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
  migration(host);
  assert.equal(files['src/App.tsx'], after);
  migration(host);
  assert.deepEqual(writes, before === after ? [] : ['src/App.tsx']);
}

const warnings = (warn, count) => warn.mock.calls.slice(0, count).map((call) => call.arguments[0]);

test('the required migration removes the obsolete modules, the optional one the deprecated ones', () => {
  const before = `import { IgrButtonModule, IgrTabPanelModule, IgrTabsModule } from 'igniteui-react';
import './App.css';

IgrButtonModule.register();
IgrTabPanelModule.register();
IgrTabsModule.register();

export default function App() {}
`;
  const withoutObsolete = `import { IgrButtonModule, IgrTabsModule } from 'igniteui-react';
import './App.css';

IgrButtonModule.register();
IgrTabsModule.register();

export default function App() {}
`;
  migrates(removeObsoleteModules, before, withoutObsolete);
  migrates(
    removeDeprecatedModules,
    before,
    `import { IgrTabPanelModule } from 'igniteui-react';
import './App.css';

IgrTabPanelModule.register();

export default function App() {}
`,
  );
  migrates(
    removeDeprecatedModules,
    withoutObsolete,
    `import './App.css';


export default function App() {}
`,
  );
});

test('removes the module specifiers of a declaration, keeping the others', () => {
  const line = (clause) => (clause ? `import ${clause} from 'igniteui-react';\n` : '');
  for (const [before, after] of [
    ['{ IgrButtonModule, IgrInputModule }', ''],
    ['{ IgrButton, IgrButtonModule, IgrInputModule }', '{ IgrButton }'],
    ['{ IgrButton, IgrButtonModule, IgrInput, IgrInputModule }', '{ IgrButton, IgrInput }'],
    ['{ IgrButtonModule, IgrButton, IgrInputModule }', '{ IgrButton }'],
    ['{ IgrButton, IgrButtonModule, IgrInputModule, }', '{ IgrButton, }'],
    ['Ig, { IgrButtonModule, IgrInputModule }', 'Ig'],
  ]) {
    migrates(
      removeDeprecatedModules,
      `${line(before)}IgrButtonModule.register();\nIgrInputModule.register();\n`,
      line(after),
    );
  }
});

test('follows aliases, namespaces and the licensed package, keeping namespace imports', () => {
  migrates(
    removeDeprecatedModules,
    `import { IgrButtonModule as ButtonModule } from '@infragistics/igniteui-react';
import * as UI from 'igniteui-react';

ButtonModule.register();
UI.IgrInputModule.register();
UI.IgrTabPanelModule.register();
`,
    `import * as UI from 'igniteui-react';

UI.IgrTabPanelModule.register();
`,
  );
});

test('removes whole lines, keeping CRLF line breaks and comments', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  migrates(
    removeDeprecatedModules,
    [
      `import { IgrButtonModule, IgrInputModule } from 'igniteui-react';`,
      `import { /* chips */ IgrChipModule } from 'igniteui-react';`,
      '',
      'export function setup() {',
      '  // register the modules',
      '  IgrButtonModule.register();',
      '  IgrInputModule.register(); // input too',
      '  IgrChipModule.register();',
      '}',
      '',
    ].join('\r\n'),
    [
      `import { /* chips */ IgrChipModule } from 'igniteui-react';`,
      '',
      'export function setup() {',
      '  // register the modules',
      '   // input too',
      '}',
      '',
    ].join('\r\n'),
  );
  assert.deepEqual(warnings(warn, 1), [
    '    src/App.tsx:2: left an unused module import in place to keep a comment: remove it by hand',
  ]);
});

test('leaves other modules alone, and warns about the uses it cannot remove', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const kept = `import { IgrCategoryChartModule } from 'igniteui-react-charts';
import { IgrAvatarModule, IgrBadgeModule, IgrButtonModule, IgrChipModule, IgrDividerModule, IgrDockManagerModule, IgrIconModule, IgrInputModule, IgrRatingModule, IgrSwitchModule } from 'igniteui-react';

IgrCategoryChartModule.register();
IgrDockManagerModule.register();
export const modules = [IgrButtonModule];
IgrButtonModule.register();
if (ready) IgrInputModule.register();
IgrSwitchModule./* now */ register();
defer(IgrIconModule.register);
IgrRatingModule.registerIcons();
IgrBadgeModule.register(log('x'));
init()
IgrAvatarModule.register()
;(async () => start())()
const a = 1
IgrChipModule.register();
[1].forEach(f)
export function setup() { return IgrDividerModule.register(); }
`;
  migrates(removeDeprecatedModules, kept, kept);
  const notRegistration = "stays: this use isn't a register() statement";
  const joins = 'stays: removing this register() call could join the lines around it';
  assert.deepEqual(warnings(warn, 9), [
    `    src/App.tsx:14: IgrAvatarModule ${joins}`,
    `    src/App.tsx:12: IgrBadgeModule ${notRegistration}`,
    `    src/App.tsx:6: IgrButtonModule ${notRegistration}`,
    `    src/App.tsx:17: IgrChipModule ${joins}`,
    `    src/App.tsx:19: IgrDividerModule ${notRegistration}`,
    `    src/App.tsx:10: IgrIconModule ${notRegistration}`,
    `    src/App.tsx:8: IgrInputModule ${notRegistration}`,
    `    src/App.tsx:11: IgrRatingModule ${notRegistration}`,
    '    src/App.tsx:9: IgrSwitchModule stays: this register() call holds a comment',
  ]);
});

test('the optional migration keeps the modules of the raw igc- tags the project uses', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  migrates(
    removeDeprecatedModules,
    `import { IgrButtonGroupModule, IgrButtonModule } from 'igniteui-react';

IgrButtonGroupModule.register();
IgrButtonModule.register();
`,
    `import { IgrButtonGroupModule } from 'igniteui-react';

IgrButtonGroupModule.register();
`,
    {
      'index.html': '<igc-button-group></igc-button-group>\n',
      'src/App.css': 'igc-button { color: red; }\n',
    },
  );
  assert.deepEqual(warnings(warn, 1), [
    '    src/App.tsx:3: IgrButtonGroupModule stays: the project uses raw <igc-button-group> tags',
  ]);
});
