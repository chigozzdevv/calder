import { createHighlighterCore, type HighlighterCore, type ShikiTransformer } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

/** Languages the docs use, keyed by the `lang` prop of <Code>. */
const languages = {
  ts: { grammar: "typescript", label: "TypeScript" },
  typescript: { grammar: "typescript", label: "TypeScript" },
  rust: { grammar: "rust", label: "Rust" },
  toml: { grammar: "toml", label: "TOML" },
  json: { grammar: "json", label: "JSON" },
  bash: { grammar: "shellscript", label: "Bash" },
  sh: { grammar: "shellscript", label: "Bash" },
} as const;

type Lang = keyof typeof languages;

export function languageLabel(lang?: string): string | undefined {
  return lang && lang in languages ? languages[lang as Lang].label : lang;
}

let highlighter: Promise<HighlighterCore> | undefined;

function getHighlighter() {
  highlighter ??= createHighlighterCore({
    themes: [import("shiki/themes/github-dark-default.mjs")],
    langs: [
      import("shiki/langs/typescript.mjs"),
      import("shiki/langs/rust.mjs"),
      import("shiki/langs/toml.mjs"),
      import("shiki/langs/json.mjs"),
      import("shiki/langs/shellscript.mjs"),
    ],
    engine: createJavaScriptRegexEngine(),
  });
  return highlighter;
}

// The theme's own background is dropped so the block sits on the site's surface tokens.
const dropBackground: ShikiTransformer = {
  pre(node) {
    const style = typeof node.properties.style === "string" ? node.properties.style : "";
    node.properties.style = style.replace(/background-color:[^;]*;?/, "");
  },
};

/** Highlights code to HTML at render time (build time for the static docs pages). */
export async function highlight(code: string, lang?: string): Promise<string> {
  const shiki = await getHighlighter();
  const grammar = lang && lang in languages ? languages[lang as Lang].grammar : "text";
  return shiki.codeToHtml(code, { lang: grammar, theme: "github-dark-default", transformers: [dropBackground] });
}
