'use strict';
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { LANGS, LANG_BY_SLUG } = require('./api');

const DIFF_CN = { Easy: '简单', Medium: '中等', Hard: '困难' };
const QUICK_LANGS = ['java', 'python3', 'cpp'];
let currentPanel = null;

function cfg() { return vscode.workspace.getConfiguration('lingcha'); }

function codeRoot() {
    const folder = cfg().get('codeFolder', 'code') || 'code';
    const wf = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
    return wf ? path.resolve(wf.uri.fsPath, folder) : path.join(os.homedir(), '.lingcha', folder);
}

function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fileFor(q, lang) {
    const fid = String(q.questionFrontendId || '').replace(/[^\w\-]+/g, '-');
    return path.join(codeRoot(), lang.slug, `${fid}.${lang.slug}.${lang.ext}`);
}

/** 从文件头注释里取 slug（文件名缩短后，slug 不再出现在文件名里） */
function slugFromHeader(text) {
    const m = /@lingcha\s+slug=([A-Za-z0-9\-]+)/.exec(String(text || '').slice(0, 2000));
    return m ? m[1] : null;
}

/** 根据语言生成注释块 */
function commentBlock(lines, lang) {
    if (lang.slug === 'mysql') { return lines.map(l => '-- ' + l).join('\n') + '\n'; }
    if (lang.slug === 'python3' || lang.slug === 'python' || lang.slug === 'ruby') { return lines.map(l => '# ' + l).join('\n') + '\n'; }
    return ['/**', ...lines.map(l => ' * ' + l), ' */'].join('\n') + '\n';
}

function buildCode(q, lang, where) {
    const rating = where && where.rating ? `灵神难度分 ${where.rating}` : '';
    const lines = [
        `${q.questionFrontendId}. ${q.translatedTitle || q.title}`,
        `难度：${DIFF_CN[q.difficulty] || q.difficulty}${rating ? '   ' + rating : ''}`,
        `https://leetcode.cn/problems/${q.titleSlug}/description/`,
        `@lingcha slug=${q.titleSlug}`,
    ];
    if (where && where.list) { lines.push(`题单：${where.list.num} ${where.list.name} › ${where.section.name}`); }
    const snippet = (q.codeSnippets || []).find(s => s.langSlug === lang.slug);
    return commentBlock(lines, lang) + '\n' + (snippet ? snippet.code : '') + '\n';
}

async function pickLanguage(q, placeHolder) {
    const snippets = (q && q.codeSnippets) || [];
    // 题目有代码模板时只列它支持的语言（SQL 题就不会出现 Java/Python）；没有模板时列全部
    const items = snippets.length
        ? LANGS.filter(l => snippets.some(s => s.langSlug === l.slug))
        : LANGS;
    const pick = await vscode.window.showQuickPick(
        items.map(l => ({ label: '$(code) ' + l.label, description: '.' + l.ext, value: l.slug })),
        { placeHolder: placeHolder || '选择语言', title: '用哪种语言打开？' });
    return pick ? pick.value : undefined;
}

/** 会员专享题：接口不返回题面与代码模板 */
function isPaidOnly(q) {
    return !!(q && (q.isPaidOnly || (!q.translatedContent && !q.content && !(q.codeSnippets || []).length)));
}

/** 题目不支持所选语言时回退（SQL 题 → MySQL，否则取第一个可用模板）；返回 { lang, changed } */
function resolveLang(q, lang) {
    const snippets = (q && q.codeSnippets) || [];
    if (!snippets.length || snippets.some(s => s.langSlug === lang)) { return { lang, changed: false }; }
    const sql = snippets.find(s => s.langSlug === 'mysql');
    const pick = sql || snippets[0];
    return { lang: pick.langSlug, changed: true };
}

async function generateFile(q, langSlug, where) {
    const lang = LANG_BY_SLUG[langSlug] || { label: langSlug, slug: langSlug, ext: langSlug, comment: '// ' };
    const file = fileFor(q, lang);
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const exists = fs.existsSync(file);
    if (!exists) {
        await fs.promises.writeFile(file, buildCode(q, lang, where), 'utf8');
    }
    const doc = await vscode.workspace.openTextDocument(file);
    await vscode.window.showTextDocument(doc, vscode.ViewColumn.One, false);
    return file;
}

// ---------- 题目描述 Webview ----------
function descHtml(q, where, csp) {
    const diff = DIFF_CN[q.difficulty] || q.difficulty || '';
    const diffCls = { Easy: 'easy', Medium: 'medium', Hard: 'hard' }[q.difficulty] || 'medium';
    const rating = where && where.rating ? `<span class="chip rating">灵神难度分 ${where.rating}</span>` : '';
    const tags = (q.topicTags || []).map(t => `<span class="tag">${esc(t.translatedName || t.name)}</span>`).join('');
    const buttons = QUICK_LANGS.map(s => `<button data-lang="${s}">${LANG_BY_SLUG[s].label}</button>`).join('') +
        '<button data-lang="">其他语言…</button><button data-act="browser">浏览器打开</button><button data-act="solution">题解</button>';
    const whereLine = where && where.list ? `<div class="where">题单：${esc(where.list.num)} ${esc(where.list.name)} › ${esc(where.section.name)}</div>` : '';
    const body = (q.translatedContent || q.content)
        ? `<div class="content">${q.translatedContent || q.content}</div>`
        : `<div class="notice"><p>🔒 这是力扣<b>会员专享</b>题目。未开通会员时接口不返回题面和代码模板，插件里无法查看、运行和提交。</p>
<p>可以点上方「浏览器打开」到网页查看（同样需要会员）；开通会员后再点这道题，插件就能正常显示。</p></div>`;
    return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src ${csp} 'unsafe-inline'; script-src ${csp};">
<style>
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 0 20px 40px; line-height: 1.6; }
  h1 { font-size: 1.35em; margin: 14px 0 6px; }
  .chips { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:6px; }
  .chip { padding: 1px 10px; border-radius: 12px; font-size: 0.85em; border: 1px solid var(--vscode-panel-border); }
  .easy { color:#2da44e; } .medium { color:#bf8700; } .hard { color:#cf222e; }
  .rating { color: var(--vscode-symbolIcon-stringForeground); }
  .tag { color: var(--vscode-descriptionForeground); font-size: 0.85em; }
  .where { color: var(--vscode-descriptionForeground); font-size: 0.9em; }
  .bar { display:flex; flex-wrap:wrap; gap:8px; margin: 12px 0 18px; }
  button { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); border: none; padding: 5px 12px; border-radius: 4px; cursor: pointer; font-size: 0.95em; }
  button:hover { background: var(--vscode-button-secondaryHoverBackground); }
  .content pre { background: var(--vscode-textCodeBlock-background); padding: 10px 12px; border-radius: 6px; overflow:auto; }
  .content code { font-family: var(--vscode-editor-font-family); background: var(--vscode-textCodeBlock-background); padding: 1px 4px; border-radius: 3px; }
  .content pre code { padding: 0; background: none; }
  .content img { max-width: 100%; }
  .content table { border-collapse: collapse; } .content td, .content th { border: 1px solid var(--vscode-panel-border); padding: 2px 8px; }
  a { color: var(--vscode-textLink-foreground); }
  .notice { margin-top: 16px; padding: 14px 16px; border: 1px solid var(--vscode-panel-border); border-left: 3px solid var(--vscode-editorWarning-foreground); border-radius: 6px; background: var(--vscode-textBlockQuote-background); }
  .notice p { margin: 0 0 8px; } .notice p:last-child { margin-bottom: 0; }
</style></head><body>
<div class="chips"><h1>${esc(q.questionFrontendId)}. ${esc(q.translatedTitle || q.title)}</h1></div>
<div class="chips"><span class="chip ${diffCls}">${esc(diff)}</span>${rating}${tags}</div>
${whereLine}
<div class="bar">${buttons}</div>
${body}
<script>
const vscode = acquireVsCodeApi();
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) {
    if (b.dataset.lang !== undefined) { vscode.postMessage({ type: 'open', lang: b.dataset.lang }); }
    else if (b.dataset.act) { vscode.postMessage({ type: b.dataset.act }); }
    return;
  }
  const a = e.target.closest('a[href]');
  if (a) { e.preventDefault(); vscode.postMessage({ type: 'link', url: a.getAttribute('href') }); }
});
</script></body></html>`;
}

function showDescription(q, where) {
    const column = cfg().get('openDescriptionBeside', true) ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;
    if (!currentPanel) {
        currentPanel = vscode.window.createWebviewPanel('lingcha.desc', '题目', column, { enableScripts: true, retainContextWhenHidden: true });
        currentPanel.onDidDispose(() => { currentPanel = null; });
        currentPanel.webview.onDidReceiveMessage(msg => {
            if (msg.type === 'open') { vscode.commands.executeCommand('lingcha.open', where, msg.lang || undefined); }
            else if (msg.type === 'link' && /^https?:\/\//.test(msg.url || '')) { vscode.env.openExternal(vscode.Uri.parse(msg.url)); }
            else if (msg.type === 'browser') { vscode.env.openExternal(vscode.Uri.parse(`https://leetcode.cn/problems/${q.titleSlug}/description/`)); }
            else if (msg.type === 'solution') { vscode.env.openExternal(vscode.Uri.parse(`https://leetcode.cn/problems/${q.titleSlug}/solutions/`)); }
        });
    } else { currentPanel.reveal(column); }
    currentPanel.title = `${q.questionFrontendId}. ${q.translatedTitle || q.title}`;
    currentPanel.webview.html = descHtml(q, where, currentPanel.webview.cspSource);
}

function langLabel(slug) { return (LANG_BY_SLUG[slug] || { label: slug }).label; }

module.exports = { generateFile, pickLanguage, showDescription, codeRoot, slugFromHeader, isPaidOnly, resolveLang, langLabel };
