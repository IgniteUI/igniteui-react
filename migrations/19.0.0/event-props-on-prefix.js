// PoC only: models the real 19.0.0 change "event props are renamed to on* and handlers receive one event"; never ship this.
// Not migrated: focus/blur (native React events with other types), IgrTree.selectionChanged (renamed args type,
// unverified payload), combo events (the synthetic combo-event-rename would rename them again), grids, DockManager.
// Warns instead of renaming a prop whose handler it can't find or adapt safely, as renaming alone would break it.
import { migrateScripts } from '../common/imports.js';

const EVENTS = {
  IgrButton: { clicked: 'onClick' },
  IgrCheckbox: { change: 'onChange' },
  IgrInput: { change: 'onChange', inputOcurred: 'onInput' },
  IgrSwitch: { change: 'onChange' },
};

/** @param {import('../common/imports.js').MigrationHost} host */
export default function eventPropsOnPrefix(host) {
  migrateScripts(host, 'igniteui-react', (script) => {
    const { ts, source, text, symbolOf, references, isComponent, replace } = script;
    const typed = /\.[cm]?tsx?$/.test(source.fileName);
    const newLine = text.includes('\r\n') ? '\r\n' : '\n';
    const components = Object.entries(EVENTS).map(([name, events]) => [isComponent(name), events]);
    const line = (position) => source.getLineAndCharacterOfPosition(position).line;
    // copied from migrations/19.0.0/enum-string-literals.js#warn (changed: takes a node)
    const warn = (node, message) => {
      console.warn(`    ${source.fileName}:${line(node.getStart(source)) + 1}: ${message}`);
    };

    // copied from migrations/19.0.0/enum-string-literals.js#hasComment
    const hasComment = (start, end) => {
      const scanner = ts.createScanner(
        ts.ScriptTarget.Latest,
        false,
        ts.LanguageVariant.Standard,
        text,
        undefined,
        start,
        end - start,
      );
      for (
        let token = scanner.scan();
        token !== ts.SyntaxKind.EndOfFileToken;
        token = scanner.scan()
      ) {
        if (
          token === ts.SyntaxKind.SingleLineCommentTrivia ||
          token === ts.SyntaxKind.MultiLineCommentTrivia
        ) {
          return true;
        }
      }
      return false;
    };

    /** The function a handler is: inline, a declared function, a variable (also of `useCallback`) or a class member */
    const resolve = (expression) => {
      if (!expression) {
        return undefined;
      }
      if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) {
        return { fn: expression };
      }
      const bound =
        ts.isCallExpression(expression) &&
        ts.isPropertyAccessExpression(expression.expression) &&
        expression.expression.name.text === 'bind' &&
        expression.arguments.length === 1 &&
        expression.arguments[0].kind === ts.SyntaxKind.ThisKeyword;
      const value = bound ? expression.expression.expression : expression;
      const name = ts.isIdentifier(value)
        ? value
        : ts.isPropertyAccessExpression(value) &&
            value.expression.kind === ts.SyntaxKind.ThisKeyword
          ? value.name
          : undefined;
      const declaration = name && symbolOf(name)?.valueDeclaration;
      if (!declaration?.name || !ts.isIdentifier(declaration.name)) {
        return undefined;
      }
      if (ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration)) {
        return declaration.body && { fn: declaration, declaration, name };
      }
      let fn =
        ts.isPropertyDeclaration(declaration) || ts.isVariableDeclaration(declaration)
          ? declaration.initializer
          : undefined;
      if (
        fn &&
        ts.isCallExpression(fn) &&
        /^(React\.)?useCallback$/.test(fn.expression.getText(source))
      ) {
        fn = fn.arguments[0];
      }
      return fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))
        ? { fn, declaration, name }
        : undefined;
    };

    const isConstructorBind = (reference) => {
      const statement = ts.findAncestor(reference, ts.isExpressionStatement);
      const owner = statement?.parent.parent;
      const h = reference.text;
      return (
        !!owner &&
        ts.isConstructorDeclaration(owner) &&
        statement.getText(source).replace(/\s|;$/g, '') === `this.${h}=this.${h}.bind(this)`
      );
    };

    // 18 called a function handler with the sender as `this` and `(sender, args)`; a method's `this` is its component.
    // shortcut: nested functions' own `this` and `arguments` count too, which only skips more handlers.
    const usesThisOrArguments = (fn) => {
      const visit = (node) =>
        (ts.isIdentifier(node) && node.text === 'arguments') ||
        (node.kind === ts.SyntaxKind.ThisKeyword && !ts.isMethodDeclaration(fn)) ||
        ts.forEachChild(node, visit);
      return !ts.isArrowFunction(fn) && !!ts.forEachChild(fn.body, visit);
    };

    const groups = new Map();
    const visit = (node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const events = components.find(([is]) => is(node.tagName))?.[1] ?? {};
        for (const attribute of node.attributes.properties.filter(ts.isJsxAttribute)) {
          const from = attribute.name.getText(source);
          if (!Object.hasOwn(events, from)) {
            continue;
          }
          const to = events[from];
          const handler = resolve(attribute.initializer?.expression);
          if (!handler) {
            warn(
              attribute,
              `${from} isn't renamed: its handler isn't a function this migration can find`,
            );
            continue;
          }
          if (!groups.has(handler.fn)) {
            groups.set(handler.fn, { declaration: handler.declaration, attributes: [] });
          }
          groups.get(handler.fn).attributes.push({ attribute, from, to, name: handler.name });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);

    const edits = [];
    for (const [fn, { declaration, attributes }] of groups) {
      const skip = (reason) => {
        for (const { attribute, from } of attributes) {
          warn(attribute, `${from} isn't renamed: ${reason}`);
        }
      };
      if (
        declaration &&
        (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Export ||
          references(declaration.name).some(
            (ref) => !attributes.some(({ name }) => name === ref) && !isConstructorBind(ref),
          ))
      ) {
        skip(`its handler ${declaration.name.text} is also used elsewhere`);
        continue;
      }
      const taken = attributes.find(({ attribute, to }) =>
        attribute.parent.properties.some(
          (p) => ts.isJsxAttribute(p) && p.name.getText(source) === to,
        ),
      );
      if (taken) {
        skip(`the element already has ${taken.to}`);
        continue;
      }
      const [p0, p1] = fn.parameters;
      if (
        fn.parameters.length > 2 ||
        !fn.parameters.every(
          (p) =>
            ts.isIdentifier(p.name) &&
            p.name.text !== 'this' &&
            !p.dotDotDotToken &&
            !p.initializer,
        )
      ) {
        skip("its handler's parameters aren't one or two plain names");
        continue;
      }
      if (usesThisOrArguments(fn)) {
        skip('its handler uses this or arguments, which change in 19');
        continue;
      }
      const renames = attributes.map(({ attribute, to }) => replace(attribute.name, to));
      if (!p0) {
        edits.push(...renames);
        continue;
      }

      const senders = references(p0.name);
      const used = senders.length > 0;
      if (
        senders.some(
          (ref) =>
            (ts.isVariableDeclaration(ref.parent) && ref.parent.name === ref) ||
            (ts.isBinaryExpression(ref.parent) &&
              ref.parent.left === ref &&
              ref.parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
              ref.parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment),
        )
      ) {
        skip('its handler reassigns or redeclares its sender');
        continue;
      }
      const created = used && !p1;
      const native = attributes.some(({ to }) => to === 'onClick');
      if (created && declaration && typed && native) {
        skip('its handler needs a React MouseEvent parameter type');
        continue;
      }
      const tags = new Set(
        attributes.map(({ attribute }) => attribute.parent.parent.tagName.getText(source)),
      );
      const type = p0.type?.getText(source) ?? (tags.size === 1 ? [...tags][0] : undefined);
      if (used && typed && !type) {
        skip('type its sender, as it serves different elements');
        continue;
      }
      const event = p1 ? p1.name.text : /\bevent\b/.test(fn.getText(source)) ? 'igEvent' : 'event';
      const parameter = created ? `${event}${declaration && typed ? ': CustomEvent' : ''}` : '';
      const bare = !text.slice(fn.getStart(source), p0.getStart(source)).includes('(');
      const parameters = {
        start: p0.getStart(source),
        end: p1 ? p1.getStart(source) : fn.parameters.end,
        text: bare && parameter !== event ? `(${parameter})` : parameter,
      };
      if (hasComment(parameters.start, parameters.end)) {
        skip('adapting its handler would drop a comment');
        continue;
      }

      edits.push(...renames, parameters);
      if (used) {
        const declared = `const ${p0.name.text} = ${event}.currentTarget${typed ? ` as ${type}` : ''};`;
        const { body } = fn;
        if (ts.isBlock(body)) {
          const open = body.getStart(source) + 1;
          const first = body.statements[0]?.getStart(source);
          const later = first !== undefined && line(first) > line(open);
          const indent = later ? /^\s*/.exec(text.slice(text.lastIndexOf('\n', first) + 1))[0] : '';
          edits.push({
            start: open,
            end: open,
            text: later ? `${newLine}${indent}${declared}` : ` ${declared}`,
          });
        } else {
          const start = body.getStart(source);
          edits.push(
            { start, end: start, text: `{ ${declared} return ` },
            { start: body.end, end: body.end, text: '; }' },
          );
        }
      }
      for (const [p, note] of [
        [p0, 'the sender is now the element itself'],
        [p1, 'igniteui-react 19 events have no nativeElement'],
      ]) {
        for (const ref of p ? references(p.name) : []) {
          if (
            ts.isPropertyAccessExpression(ref.parent) &&
            ref.parent.name.text === 'nativeElement'
          ) {
            warn(ref, `${ref.parent.getText(source)}: ${note}`);
          }
        }
      }
      if (p1?.type && native) {
        warn(p1.type, `${p1.type.getText(source)} should become a React MouseEvent type`);
      }
    }
    return assertEdits(edits);
  });
}

// copied from migrations/19.0.0/enum-string-literals.js#assertEdits
function assertEdits(edits) {
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start === sorted[i - 1].start || sorted[i].start < sorted[i - 1].end) {
      throw new Error(`Overlapping edits at offset ${sorted[i].start}: a bug in this migration`);
    }
  }
  return edits;
}
