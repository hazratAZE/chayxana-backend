export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** A page for browsers in the look of the game; [body] is ready HTML. */
export function publicPage(page: {
  path: string;
  language: string;
  /** Code and own name of every language the page exists in. */
  languages: Array<[code: string, name: string]>;
  title: string;
  body: string;
}): string {
  const languages = page.languages.map(([code, name]) =>
    code === page.language
      ? `<strong>${name}</strong>`
      : `<a href="${page.path}?lang=${code}" hreflang="${code}">${name}</a>`
  ).join(" ");

  return `<!DOCTYPE html>
<html lang="${page.language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(page.title)}</title>
<style>
body{margin:0;padding:24px 16px 40px;background:#f7f1e1;color:#20332c;font:16px/1.55 system-ui,sans-serif}
main{max-width:640px;margin:0 auto;padding:24px 22px;background:#fffcf2;border:3px solid #e3ae45;border-radius:22px}
nav{max-width:640px;margin:0 auto 16px}
nav a,nav strong{display:inline-block;padding:8px 10px 8px 0}
h1{margin:0 0 12px;color:#174b3a;font-size:26px;line-height:1.25}
h2{margin:26px 0 8px;color:#174b3a;font-size:19px}
ul,ol{margin:0;padding-left:24px}
li{margin:5px 0}
a{color:#17694a}
.final{margin:26px 0 0;color:#a3231b;font-weight:600}
.note{color:#6b6248;font-size:14px}
</style>
</head>
<body>
<nav>${languages}</nav>
<main>
<h1>${escapeHtml(page.title)}</h1>
${page.body}
</main>
</body>
</html>
`;
}
