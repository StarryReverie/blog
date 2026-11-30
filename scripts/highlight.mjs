import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFile, writeFile } from "node:fs/promises";

import { glob } from "glob";
import { codeToHtml } from "shiki";
import gruvboxLightHard from "shiki/themes/gruvbox-light-hard.mjs";
import { parseDocument } from "htmlparser2";
import { findAll, findOne, textContent, replaceElement } from "domutils";
import render from "dom-serializer";

const PUBLISH_DIR = join(dirname(fileURLToPath(import.meta.url)), "../.hugo-publish");

const LIGHT_THEME = {
  ...gruvboxLightHard,
  colors: {
    ...gruvboxLightHard.colors,
    "editor.background": "#faf4ed",
    "editor.foreground": "#504945",
  },
  tokenColors: [
    {
      ...gruvboxLightHard.tokenColors[0],
      settings: {
        ...gruvboxLightHard.tokenColors[0].settings,
        foreground: "#504945",
      },
    },
    ...gruvboxLightHard.tokenColors.slice(1),
  ],
};
const DARK_THEME = "gruvbox-dark-hard";

async function main() {
  const files = await glob(join(PUBLISH_DIR, "./**/index.html"));

  await Promise.all(
    files.map((filepath) => highlightFile(filepath, {
      light: LIGHT_THEME,
      dark: DARK_THEME,
    })),
  );
}

async function highlightFile(filepath, themes) {
  const content = await readFile(filepath, { encoding: "utf-8" });
  const highlightedContent = await highlightHtmlContent(content, themes);
  await writeFile(filepath, highlightedContent);
}

async function highlightHtmlContent(htmlContent, themes) {
  const doc = parseDocument(htmlContent);
  for (const preNode of findAll((e) => e.name === "pre", doc.children)) {
    const codeNode = findOne((e) => e.name === "code", preNode.children);
    if (!codeNode) {
      continue;
    };

    const rawLang = codeNode.attribs["class"]?.replace(/^language-/, "") ?? "text";
    const lang = getLanguage(rawLang);

    const code = textContent(codeNode);
    const highlightedCode = await codeToHtml(code, {
      lang,
      themes,
      defaultColor: false,
    });
    const highlightedPreNode = parseDocument(highlightedCode).children[0];
    replaceElement(preNode, highlightedPreNode);
  }

  return render(doc, { encodeEntities: "utf8" });
}

function getLanguage(rawLang) {
  switch (rawLang) {
    case "brainfuck":
      return "text";
    case "gotmpl":
      return "html";
    case "env":
      return "bash";
    default:
      return rawLang;
  }
}

main();
