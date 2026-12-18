const ts = require('typescript');

/**
 * Compiles an ES module from node_modules to CommonJS for Jest 29. Those
 * files recreate `require` from import.meta, which CommonJS already provides.
 */
module.exports = {
  process(source) {
    const { outputText } = ts.transpileModule(
      source.replace(
        /^const require = createRequire\(import\.meta\.url\);$/m,
        '',
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2021,
          esModuleInterop: true,
        },
      },
    );
    return { code: outputText };
  },
};
