// PoC only: models the real 19.5.0 change "Removed the disableArrow deprecated property" of IgrTooltip; never ship this.
// Warns about the forms it can't invert. Misses a disableArrow in an object, like spread or createElement props, and
// reads through anything but a ref of IgrTooltip.
import { migrateScripts } from '../common/imports.js';

const COMPONENT = 'IgrTooltip';
const OLD = 'disableArrow';
const NEW = 'withArrow';

/** @param {import('../common/imports.js').MigrationHost} host */
export default function tooltipWithArrow(host) {
  migrateScripts(host, OLD, ({ ts, source, text, symbolOf, imports, isComponent, replace }) => {
    const isTooltip = isComponent(COMPONENT);

    // copied from migrations/19.0.0/event-props-on-prefix.js#warn (changed: names the property)
    const warn = (node, message) => {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      console.warn(`    ${source.fileName}:${line}: ${OLD} isn't migrated: ${message}`);
    };
    const BY_HAND = `use ${NEW}, its opposite, by hand`;

    // copied from igniteui-webcomponents/migrations/7.0.0/tooltip-with-arrow.js#isNot
    const isNot = (node) =>
      ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken;
    const isBoolean = (node) => {
      const expression = skip(node);
      const declaration = symbol(expression)?.valueDeclaration;
      return (
        isNot(expression) ||
        (declaration?.type?.kind === ts.SyntaxKind.BooleanKeyword &&
          !declaration.questionToken &&
          !ts.isFunctionLike(declaration) &&
          !ts.isOptionalChain(expression))
      );
    };
    // copied from igniteui-webcomponents/migrations/7.0.0/tooltip-with-arrow.js#negate (changed: edits around the value, not all of it, and turns `!x` into `!!x` unless `x` is a boolean)
    const negate = (expression) => {
      const start = expression.getStart(source);
      if (expression.kind === ts.SyntaxKind.TrueKeyword) {
        return [replace(expression, 'false')];
      }
      if (expression.kind === ts.SyntaxKind.FalseKeyword) {
        return [replace(expression, 'true')];
      }
      if (isNot(expression) && isBoolean(expression.operand)) {
        return [{ start, end: start + 1, text: '' }];
      }
      const simple =
        isNot(expression) ||
        ts.isIdentifier(expression) ||
        ts.isPropertyAccessExpression(expression) ||
        ts.isElementAccessExpression(expression) ||
        ts.isCallExpression(expression) ||
        ts.isParenthesizedExpression(expression);
      return simple
        ? [{ start, end: start, text: '!' }]
        : [
            { start, end: start, text: '!(' },
            { start: expression.end, end: expression.end, text: ')' },
          ];
    };

    // copied from migrations/19.11.0-poc.4/combo-method-rename.js#skip
    const skip = (node) =>
      ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)
        ? skip(node.expression)
        : node;
    // copied from migrations/19.11.0-poc.4/combo-method-rename.js#symbol
    const symbol = (node) => {
      const expression = skip(node);
      return ts.isIdentifier(expression)
        ? symbolOf(expression)
        : ts.isPropertyAccessExpression(expression)
          ? symbolOf(expression.name)
          : undefined;
    };
    // copied from migrations/19.11.0-poc.4/combo-method-rename.js#isComboRef
    const isTooltipRef = (node) => {
      const call = skip(node);
      if (!ts.isCallExpression(call)) {
        return false;
      }
      const callee = skip(call.expression);
      const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
      return (
        ts.isIdentifier(name) &&
        (name.text === 'useRef' || name.text === 'createRef') &&
        call.typeArguments?.length === 1 &&
        isTooltip(call.typeArguments[0])
      );
    };

    const tooltips = [];
    const accesses = [];
    const refs = new Set();
    const otherRefs = new Set();
    // copied from migrations/19.11.0-poc.4/combo-method-rename.js#visit (changed: collects tooltips and property accesses)
    const visit = (node) => {
      if (
        (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) &&
        node.initializer &&
        isTooltipRef(node.initializer)
      ) {
        refs.add(symbolOf(node.name));
      } else if (
        ts.isJsxAttribute(node) &&
        node.name.getText(source) === 'ref' &&
        node.initializer?.expression
      ) {
        const element = node.parent.parent;
        (isTooltip(element.tagName) ? refs : otherRefs).add(symbol(node.initializer.expression));
      } else if (
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        isTooltip(node.tagName)
      ) {
        tooltips.push(node);
      } else if (ts.isPropertyAccessExpression(node) && node.name.text === OLD) {
        accesses.push(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);

    // copied from migrations/19.11.0-poc.4/combo-method-rename.js#comboMethodRename (changed: only its ref lookup, as a function)
    const refOf = ({ expression }) => {
      const current = skip(expression);
      const ref =
        ts.isPropertyAccessExpression(current) &&
        current.name.text === 'current' &&
        symbol(current.expression);
      return ref && refs.has(ref) ? ref : undefined;
    };
    const isAssigned = (node) =>
      ts.isBinaryExpression(node.parent) &&
      node.parent.left === node &&
      node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
    const isStatement = (node) => isAssigned(node) && ts.isExpressionStatement(node.parent.parent);
    const reads = accesses.filter((node) => refOf(node) && !isStatement(node));
    const isInvertible = (value) =>
      !ts.isStringLiteralLike(value) &&
      !reads.some((read) => read.pos >= value.pos && read.end <= value.end);

    const edits = [];
    for (const { attributes } of tooltips) {
      const { properties } = attributes;
      const arrows = properties.filter((p) => [OLD, NEW].includes(p.name?.getText(source)));
      const attribute = arrows.find((p) => p.name.getText(source) === OLD);
      if (!attribute) {
        continue;
      }
      const { initializer } = attribute;
      const value = initializer?.expression;
      const hides = !initializer || value?.kind === ts.SyntaxKind.TrueKeyword;
      const shows = value?.kind === ts.SyntaxKind.FalseKeyword;
      const commented = text.slice(attribute.pos, attribute.end).includes('/');
      const spaced = /[\s/>]/.test(text[attribute.end]);
      const removable = hides && !commented && spaced && !properties.some(ts.isJsxSpreadAttribute);
      if (arrows.length > 1) {
        warn(attribute, `the arrow is set twice, so keep only ${NEW} by hand`);
      } else if (initializer && !(value && isInvertible(value))) {
        warn(attribute, BY_HAND);
      } else if (removable) {
        edits.push({ start: attribute.pos, end: attribute.end, text: '' });
      } else if (!value) {
        edits.push(replace(attribute, `${NEW}={false}`));
      } else if (shows && !commented && spaced) {
        edits.push(replace(attribute, NEW));
      } else {
        edits.push(replace(attribute.name, NEW), ...negate(value));
      }
    }

    const imported = imports(true).some(
      ({ specifier }) =>
        !specifier || (specifier.propertyName ?? specifier.name).text === COMPONENT,
    );
    for (const node of accesses) {
      const ref = refOf(node);
      if (ref && !otherRefs.has(ref)) {
        if (isStatement(node) && isInvertible(node.parent.right)) {
          edits.push(replace(node.name, NEW), ...negate(node.parent.right));
        } else {
          warn(node, BY_HAND);
        }
      } else if (ref || (imported && isAssigned(node))) {
        warn(node, `if this is an ${COMPONENT}, ${BY_HAND}`);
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
