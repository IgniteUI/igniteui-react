// PoC only: models the real 19.0.0 change "18.x enums are types only in igniteui-react 19"; never ship this.
// Warns instead: uses other than `Enum.Member` or a type, unknown members, members whose 18 number matters,
// edits that would drop a comment, and SizableComponentSize. DateRangeType and DatePart are still values in 19.
import { migrateScripts } from '../common/imports.js';

const ENUMS = {
  ButtonVariant: { Contained: 'contained', Flat: 'flat', Outlined: 'outlined', Fab: 'fab' },
  CheckboxBaseLabelPosition: { After: 'after', Before: 'before' },
  DropdownPlacement: {
    Top: 'top',
    TopStart: 'top-start',
    TopEnd: 'top-end',
    Bottom: 'bottom',
    BottomStart: 'bottom-start',
    BottomEnd: 'bottom-end',
    Right: 'right',
    RightStart: 'right-start',
    RightEnd: 'right-end',
    Left: 'left',
    LeftStart: 'left-start',
    LeftEnd: 'left-end',
  },
  MaskInputValueMode: { Raw: 'raw', WithFormatting: 'withFormatting' },
  SizableComponentSize: null,
};

// Binary operators that mean the same for the 19 strings as for the 18 numbers
const STRING_OPERATORS = new Set(['===', '!==', '==', '!=', '&&', '||', '??', '=', ',']);

/** @param {import('../common/imports.js').MigrationHost} host */
export default function enumStringLiterals(host) {
  migrateScripts(host, 'igniteui-react', (script) => {
    const { ts, source, text, imports, references, replace } = script;
    const edits = [];

    const warn = (position, message) => {
      const line = source.getLineAndCharacterOfPosition(position).line + 1;
      console.warn(`    ${source.fileName}:${line}: ${message}`);
    };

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

    /** Migrates a use of the enum `name`: 'value' (replaced), 'type' (kept) or 'other' (kept, with a warning) */
    const migrate = (node, name) => {
      const members = ENUMS[name];
      const { parent } = node;
      if (!members) {
        warn(
          node.getStart(source),
          `${node.getText(source)} has no replacement in igniteui-react 19: remove this use`,
        );
        return 'other';
      }
      if (ts.isTypeReferenceNode(parent)) {
        return 'type';
      }
      if (ts.isPropertyAccessExpression(parent) && Object.hasOwn(members, parent.name.text)) {
        let use = parent.parent;
        while (ts.isParenthesizedExpression(use) || ts.isAssertionExpression(use)) {
          use = use.parent;
        }
        if (
          ts.isElementAccessExpression(use) ||
          ts.isComputedPropertyName(use) ||
          ts.isPrefixUnaryExpression(use) ||
          (ts.isBinaryExpression(use) && !STRING_OPERATORS.has(use.operatorToken.getText(source)))
        ) {
          warn(
            parent.getStart(source),
            `${parent.getText(source)} is a number in igniteui-react 18 and a string in 19: rewrite this use by hand`,
          );
          return 'other';
        }
        const value = members[parent.name.text];
        const attribute = ts.isJsxExpression(use) && ts.isJsxAttribute(use.parent);
        const replaced = attribute ? use : parent;
        if (!hasComment(replaced.getStart(source), replaced.end)) {
          edits.push(replace(replaced, attribute ? `"${value}"` : `'${value}'`));
          return 'value';
        }
      }
      warn(
        node.getStart(source),
        `${node.getText(source)} is a type only in igniteui-react 19: replace this use by a string value`,
      );
      return 'other';
    };

    const unused = [];
    for (const { statement, specifier, namespace } of imports(true)) {
      if (namespace) {
        for (const { parent } of references(namespace.name)) {
          const name = ts.isPropertyAccessExpression(parent)
            ? parent.name
            : ts.isQualifiedName(parent) && parent.right;
          if (name && Object.hasOwn(ENUMS, name.text)) {
            migrate(parent, name.text);
          }
        }
        continue;
      }
      const name = (specifier.propertyName ?? specifier.name).text;
      if (!Object.hasOwn(ENUMS, name)) {
        continue;
      }
      const kinds = references(specifier.name).map((node) => migrate(node, name));
      const typeOnly = specifier.isTypeOnly || statement.importClause.isTypeOnly;
      // 19 still has the types, but not SizableComponentSize
      if (kinds.includes('other') || (typeOnly && ENUMS[name])) {
        continue;
      }
      if (kinds.includes('type')) {
        // for `verbatimModuleSyntax`
        const start = specifier.getStart(source);
        edits.push({ start, end: start, text: 'type ' });
      } else {
        unused.push(specifier);
      }
    }
    const removals = removeImports(script, unused).filter(({ start, end }) => {
      if (!hasComment(start, end)) {
        return true;
      }
      warn(start, 'left an unused enum import in place to keep a comment: remove it by hand');
      return false;
    });
    return assertEdits([...edits, ...removals]);
  });
}

// copied from migrations/common/imports.js#removeImport (changed: removes several specifiers of one declaration without overlapping edits, and stops before the comments on the lines above a kept specifier)
function removeImports({ ts, source, text }, specifiers) {
  const removed = new Set(specifiers);
  const edits = [];
  for (const named of new Set(specifiers.map((specifier) => specifier.parent))) {
    const elements = named.elements;
    const clause = named.parent;
    if (elements.every((e) => removed.has(e))) {
      if (clause.name) {
        // `import Default, { … }`
        edits.push({ start: clause.name.end, end: named.end, text: '' });
      } else {
        const statement = clause.parent;
        const lineBreak = /^\r?\n/.exec(text.slice(statement.end))?.[0] ?? '';
        edits.push({
          start: statement.getStart(source),
          end: statement.end + lineBreak.length,
          text: '',
        });
      }
      continue;
    }
    for (let i = 0; i < elements.length; i++) {
      if (!removed.has(elements[i])) continue;
      let j = i;
      while (j + 1 < elements.length && removed.has(elements[j + 1])) j++;
      edits.push(
        j < elements.length - 1
          ? {
              start: elements[i].getStart(source),
              // a kept element follows: stop before its comments on the lines above it
              end:
                ts.getLeadingCommentRanges(text, elements[j + 1].pos)?.[0].pos ??
                elements[j + 1].getStart(source),
              text: '',
            }
          : { start: elements[i - 1].end, end: elements[j].end, text: '' }, // final run: the element before it is kept
      );
      i = j;
    }
  }
  return edits;
}

// candidate for extraction: an edit applier with an overlap check (§10 row 2)
function assertEdits(edits) {
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].start === sorted[i - 1].start || sorted[i].start < sorted[i - 1].end) {
      throw new Error(`Overlapping edits at offset ${sorted[i].start}: a bug in this migration`);
    }
  }
  return edits;
}
