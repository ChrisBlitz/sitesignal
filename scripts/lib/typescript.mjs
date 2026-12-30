/** Lets a script import the app's TypeScript, including its "@/" paths. */
import { registerHooks } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const src = join(resolve(import.meta.dirname, "../.."), "src");

registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith("@/")
      ? pathToFileURL(join(src, specifier.slice(2))).href
      : /^\.\.?\//.test(specifier) && context.parentURL?.startsWith(pathToFileURL(src).href)
        ? new URL(specifier, context.parentURL).href
        : null;
    return next(local && !local.endsWith(".ts") ? `${local}.ts` : specifier, context);
  },
});
