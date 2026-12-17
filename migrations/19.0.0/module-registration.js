// PoC only: models the real 19.0.0 change "module registration is no longer needed"; never ship this.
// Leaves a module alone, with a warning, when a use of it can't be removed safely, or (optional migration) when the
// project uses its raw `igc-` tag. Other packages' modules are left alone.
import { migrateScripts } from '../common/imports.js';

// The module classes of igniteui-react 18.9.1 that 19 no longer exports
const OBSOLETE = new Set([
  'IgrBaseAlertLikeModule',
  'IgrBaseComboBoxLikeModule',
  'IgrBaseOptionLikeModule',
  'IgrButtonBaseModule',
  'IgrCalendarBaseModule',
  'IgrCheckboxBaseModule',
  'IgrContentPaneModule',
  'IgrDockManagerLayoutModule',
  'IgrDockManagerPointModule',
  'IgrDocumentHostModule',
  'IgrDragServiceModule',
  'IgrInputBaseModule',
  'IgrMaskInputBaseModule',
  'IgrPaneHeaderElementModule',
  'IgrProgressBaseModule',
  'IgrSliderBaseModule',
  'IgrSplitPaneModule',
  'IgrTabGroupPaneModule',
  'IgrTabHeaderElementModule',
  'IgrTabPanelModule',
]);

/** @param {import('../common/imports.js').MigrationHost} host */
export function removeObsoleteModules(host) {
  removeModules(host, (name) => OBSOLETE.has(name));
}

/** @param {import('../common/imports.js').MigrationHost} host */
export function removeDeprecatedModules(host) {
  const sources = host
    .files()
    .filter((file) => /\.(html?|[jt]sx?)$/.test(file))
    .map((file) => host.read(file));
  removeModules(
    host,
    // DockManager left igniteui-react during 19.
    (name) => /^Igr\w+Module$/.test(name) && !OBSOLETE.has(name) && name !== 'IgrDockManagerModule',
    (name) => {
      const kebab = name
        .slice(3, -6)
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .toLowerCase();
      const tag = `igc-${kebab}`;
      const used = new RegExp(`${tag}(?![\\w-])`);
      return sources.some((source) => used.test(source)) ? tag : undefined;
    },
  );
}

function removeModules(host, isModule, rawTag = () => undefined) {
  migrateScripts(host, 'igniteui-react', (script) => {
    const { ts, source, text, imports, references } = script;
    // copied from migrations/19.0.0/enum-string-literals.js#warn
    const warn = (position, message) => {
      const line = source.getLineAndCharacterOfPosition(position).line + 1;
      console.warn(`    ${source.fileName}:${line}: ${message}`);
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

    // Removes `Module.register();` in a statement list, where that leaves valid code
    const removal = (use) => {
      const access = use.parent;
      const call = access.parent;
      const statement = call.parent;
      return ts.isPropertyAccessExpression(access) &&
        access.name.text === 'register' &&
        ts.isCallExpression(call) &&
        call.arguments.length === 0 &&
        ts.isExpressionStatement(statement) &&
        statement.parent.statements?.includes(statement)
        ? removeStatement(script, statement)
        : undefined;
    };

    const blocker = (edit) => {
      if (!edit) {
        return "this use isn't a register() statement";
      }
      if (hasComment(edit.start, edit.end)) {
        return 'this register() call holds a comment';
      }
      return /^(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)*[([`]/.test(text.slice(edit.end))
        ? 'removing this register() call could join the lines around it'
        : undefined;
    };

    const modules = [];
    for (const { specifier, namespace } of imports()) {
      if (specifier) {
        const name = (specifier.propertyName ?? specifier.name).text;
        if (isModule(name)) {
          modules.push({ name, specifier, uses: references(specifier.name) });
        }
        continue;
      }
      const accesses = references(namespace.name)
        .map(({ parent }) => parent)
        .filter((parent) => ts.isPropertyAccessExpression(parent) && isModule(parent.name.text));
      for (const name of new Set(accesses.map((access) => access.name.text))) {
        modules.push({ name, uses: accesses.filter((access) => access.name.text === name) });
      }
    }

    const edits = [];
    const unused = [];
    for (const { name, specifier, uses } of modules) {
      const tag = rawTag(name);
      if (tag) {
        for (const use of uses) {
          warn(use.getStart(source), `${name} stays: the project uses raw <${tag}> tags`);
        }
        continue;
      }
      const removals = uses.map(removal);
      const reasons = removals.map(blocker);
      for (const [i, reason] of reasons.entries()) {
        if (reason) {
          warn(uses[i].getStart(source), `${name} stays: ${reason}`);
        }
      }
      if (!reasons.some(Boolean)) {
        edits.push(...removals);
        if (specifier) {
          unused.push(specifier);
        }
      }
    }
    const importRemovals = removeImports(script, unused).filter(({ start, end }) => {
      if (!hasComment(start, end)) {
        return true;
      }
      warn(start, 'left an unused module import in place to keep a comment: remove it by hand');
      return false;
    });
    return assertEdits([...edits, ...importRemovals]);
  });
}

// copied from migrations/common/imports.js#removeImport (changed: removes a statement, whole lines when alone)
function removeStatement({ source, text }, statement) {
  const start = statement.getStart(source);
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const rest = /^[ \t]*(\r?\n|$)/.exec(text.slice(statement.end));
  return rest && !text.slice(lineStart, start).trim()
    ? { start: lineStart, end: statement.end + rest[0].length, text: '' }
    : { start, end: statement.end, text: '' };
}

// copied from migrations/19.0.0/enum-string-literals.js#removeImports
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
    // one edit per maximal run [i..j] of removed elements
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
