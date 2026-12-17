// PoC only: models the real 19.0.0 change "props no longer coerce strings to booleans, numbers or case-insensitive unions"; never ship this.
// Converts string literals only, leaving other expressions alone; warns about the string values it doesn't convert.
import { migrateScripts } from '../common/imports.js';

const VARIANTS = ['contained', 'flat', 'outlined', 'fab'];
const PROPS = {
  IgrButton: { disabled: 'boolean', variant: VARIANTS },
  IgrCheckbox: { checked: 'boolean', disabled: 'boolean', required: 'boolean' },
  IgrSlider: { disabled: 'boolean', value: 'number', min: 'number', max: 'number', step: 'number' },
  IgrSwitch: { checked: 'boolean', disabled: 'boolean', required: 'boolean' },
};

/** @param {import('../common/imports.js').MigrationHost} host */
export default function propStringValues(host) {
  migrateScripts(host, 'igniteui-react', ({ ts, source, text, isComponent, replace }) => {
    const components = Object.entries(PROPS).map(([name, props]) => [isComponent(name), props]);
    const edits = [];
    const warn = (node, message) => {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      console.warn(`    ${source.fileName}:${line}: ${node.name.getText(source)} ${message}`);
    };
    const visit = (node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const props = components.find(([is]) => is(node.tagName))?.[1] ?? {};
        for (const attribute of node.attributes.properties.filter(ts.isJsxAttribute)) {
          const name = attribute.name.getText(source);
          const { initializer } = attribute;
          const literal =
            initializer && ts.isJsxExpression(initializer) ? initializer.expression : initializer;
          if (!Object.hasOwn(props, name) || !literal) {
            continue;
          }
          const kind = props[name];
          const union = Array.isArray(kind);
          if (!ts.isStringLiteralLike(literal) && !(union && ts.isNumericLiteral(literal))) {
            continue;
          }
          if (union && kind.includes(literal.text)) {
            continue;
          }
          const replacement = convert(kind, literal.text);
          const commented = (
            text.slice(initializer.getStart(source), literal.getStart(source)) +
            text.slice(literal.end, initializer.end)
          ).includes('/');
          if (!replacement) {
            const expected =
              kind === 'boolean'
                ? '{true} or {false}'
                : kind === 'number'
                  ? 'a number'
                  : `one of ${kind.join(', ')}`;
            warn(attribute, `isn't converted: use ${expected}`);
          } else if (commented) {
            warn(attribute, "isn't converted: its value holds a comment");
          } else {
            edits.push(replace(initializer, replacement));
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return assertEdits(edits);
  });
}

function convert(kind, value) {
  if (kind === 'boolean') {
    return value === 'true' || value === 'false' ? `{${value}}` : undefined;
  }
  if (kind === 'number') {
    return /^-?\d+(\.\d+)?$/.test(value) ? `{${Number(value)}}` : undefined;
  }
  const member = value.toLowerCase();
  return kind.includes(member) ? `"${member}"` : undefined;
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
