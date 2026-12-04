'use strict';
const vscode = require('vscode');

const STATUS_CN = {
    'Accepted': ['通过', 'ok'],
    'Wrong Answer': ['答案错误', 'bad'],
    'Time Limit Exceeded': ['超出时间限制', 'bad'],
    'Memory Limit Exceeded': ['超出内存限制', 'bad'],
    'Output Limit Exceeded': ['输出超限', 'bad'],
    'Runtime Error': ['运行错误', 'bad'],
    'Compile Error': ['编译错误', 'bad'],
    'Internal Error': ['服务器内部错误', 'bad'],
    'Unknown Error': ['未知错误', 'bad'],
    'Pending': ['等待中', 'wait'],
};

let panel = null;

function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function pretty(v) {
    if (v == null) { return ''; }
    if (typeof v === 'string') { return v; }
    return JSON.stringify(v);
}

/** 把接口返回的“每个用例一个值”统一成数组 */
function perCase(v) {
    if (Array.isArray(v)) { return v.map(pretty); }
    if (v == null) { return []; }
    const s = String(v);
    return s.includes('\n') ? s.split('\n') : [s];
}

/** 输入按用例拆分：每个用例占 metaData.params.length 行 */
function splitCases(input, paramsCount) {
    const lines = String(input || '').split('\n');
    const n = Math.max(1, paramsCount || 1);
    const out = [];
    for (let i = 0; i < lines.length; i += n) { out.push(lines.slice(i, i + n).join('\n')); }
    return out;
}

function pct(p) {
    if (p == null || p === '') { return ''; }
    const v = Number(p);
    if (Number.isNaN(v)) { return ''; }
    return v <= 1 ? `击败 ${(v * 100).toFixed(1)}%` : `击败 ${v}%`;
}

function renderCases(r, q) {
    const actual = perCase(r.code_answer);
    const expected = perCase(r.expected_code_answer);
    const stdout = Array.isArray(r.code_output) ? r.code_output.map(pretty) : [String(r.code_output == null ? '' : r.code_output).split('\n---\n').join('\n')];
    let paramsCount = 1;
    try { paramsCount = JSON.parse(q.metaData || '{}').params.length || 1; } catch (e) { /* ignore */ }
    const inputs = splitCases(r.input || r.last_testcase || '', paramsCount);
    const n = Math.max(actual.length, expected.length, inputs.length, stdout.length, 1);
    let rows = '';
    for (let i = 0; i < n; i++) {
        const a = actual[i] == null ? '' : actual[i];
        const e = expected[i] == null ? '' : expected[i];
        const same = a !== '' && a === e;
        const so = stdout[i] ? `<details><summary>stdout</summary><pre>${esc(stdout[i])}</pre></details>` : '';
        rows += `<tr><td>${i + 1}</td><td><pre>${esc(inputs[i] == null ? '' : inputs[i])}</pre></td><td class="${same ? 'ok' : (a ? 'bad' : '')}"><pre>${esc(a)}</pre></td><td><pre>${esc(e)}</pre></td><td>${so}</td></tr>`;
    }
    return `<table><tr><th>#</th><th>输入</th><th>你的输出</th><th>预期输出</th><th></th></tr>${rows}</table>`;
}

function html(q, r, submit, csp) {
    const accepted = r.status_msg === 'Accepted';
    const [cn, cls] = STATUS_CN[r.status_msg] || [r.status_msg || '完成', accepted ? 'ok' : 'bad'];
    const chips = [
        `<span class="chip ${cls}">${esc(cn)}</span>`,
        r.total_correct != null ? `<span class="chip">通过用例 ${r.total_correct} / ${r.total_testcases}</span>` : '',
        r.status_runtime ? `<span class="chip">耗时 ${esc(r.status_runtime)}${pct(r.runtime_percentile) ? '，' + pct(r.runtime_percentile) : ''}</span>` : '',
        r.status_memory ? `<span class="chip">内存 ${esc(r.status_memory)}${pct(r.memory_percentile) ? '，' + pct(r.memory_percentile) : ''}</span>` : '',
        r.lang ? `<span class="chip">${esc(r.lang)}</span>` : '',
    ].filter(Boolean).join('');
    let body = '';
    if (r.full_compile_error) { body += `<h3>编译错误</h3><pre class="err">${esc(r.full_compile_error)}</pre>`; }
    if (r.full_runtime_error) { body += `<h3>运行错误</h3><pre class="err">${esc(r.full_runtime_error)}</pre>`; }
    if (!submit) {
        body += `<h3>示例用例（${Math.max(perCase(r.code_answer).length, perCase(r.expected_code_answer).length, 1)} 个）</h3>${renderCases(r, q)}`;
        const other = [];
        for (const k of Object.keys(r)) {
            if (/_error$/.test(k) && r[k] && k !== 'full_compile_error' && k !== 'full_runtime_error') { other.push(`${k}: ${r[k]}`); }
        }
        if (other.length) { body += `<h3>其他错误信息</h3><pre class="err">${esc(other.join('\n'))}</pre>`; }
    } else if (!accepted) {
        if (r.compare_result) { body += `<h3>用例通过情况</h3><pre>${esc(String(r.compare_result).replace(/1/g, '✅').replace(/0/g, '❌'))}</pre>`; }
        if (r.last_testcase) { body += `<h3>${r.status_msg === 'Wrong Answer' ? '出错的测试用例' : '最后一个测试用例'}</h3><pre>${esc(r.last_testcase)}</pre>`; }
        if (r.expected_output != null) { body += `<h3>预期输出</h3><pre>${esc(r.expected_output)}</pre>`; }
        if (r.code_output) { body += `<h3>你的输出</h3><pre>${esc(r.code_output)}</pre>`; }
    } else {
        body += `<p>全部 <b>${esc(r.total_testcases)}</b> 个测试用例通过。</p>`;
    }
    if (r.std_output) { body += `<h3>标准输出（print）</h3><pre>${esc(r.std_output)}</pre>`; }
    const link = submit && r._id ? `<p><a href="https://leetcode.cn/submissions/detail/${r._id}/">在网页中查看该次提交</a></p>` : '';
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${csp} 'unsafe-inline'; script-src ${csp};">
<style>
 body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 0 20px 40px; line-height: 1.55; }
 h1 { font-size: 1.2em; margin: 14px 0 8px; }
 h3 { font-size: 1em; margin: 16px 0 6px; color: var(--vscode-descriptionForeground); }
 .chips { display:flex; flex-wrap:wrap; gap:8px; margin-bottom: 8px; }
 .chip { padding: 1px 10px; border-radius: 12px; font-size: 0.9em; border: 1px solid var(--vscode-panel-border); }
 .ok { color:#2da44e; } .bad { color:#cf222e; } .wait { color:#bf8700; }
 pre { background: var(--vscode-textCodeBlock-background); padding: 8px 10px; border-radius: 6px; overflow:auto; white-space: pre-wrap; margin: 4px 0; }
 pre.err { border: 1px solid #cf222e; }
 table { border-collapse: collapse; font-size: 0.95em; width: 100%; }
 td, th { border: 1px solid var(--vscode-panel-border); padding: 4px 10px; vertical-align: top; text-align: left; }
 th { color: var(--vscode-descriptionForeground); font-weight: normal; }
 details summary { cursor: pointer; color: var(--vscode-textLink-foreground); }
 a { color: var(--vscode-textLink-foreground); }
</style></head><body>
<h1>${esc(q.questionFrontendId)}. ${esc(q.translatedTitle || q.title)} · ${submit ? '提交结果' : '示例测试'}</h1>
<div class="chips">${chips}</div>
${body}
${link}
<script>document.addEventListener('click', e => { const a = e.target.closest('a[href]'); if (a) { e.preventDefault(); vscode.postMessage({ url: a.href }); } });</script>
</body></html>`;
}

function show(q, r, submit) {
    if (!panel) {
        panel = vscode.window.createWebviewPanel('lingcha.result', '评测结果', vscode.ViewColumn.Two, { enableScripts: true });
        panel.onDidDispose(() => { panel = null; });
        panel.webview.onDidReceiveMessage(m => { if (m.url && /^https:\/\/leetcode\.cn\//.test(m.url)) { vscode.env.openExternal(vscode.Uri.parse(m.url)); } });
    } else { panel.reveal(vscode.ViewColumn.Two); }
    panel.title = `${r.status_msg === 'Accepted' ? '✅' : '❌'} ${q.questionFrontendId}. ${q.translatedTitle || q.title}`;
    panel.webview.html = html(q, r, submit, panel.webview.cspSource);
}

/** 最近提交列表的展示页 */
function showSubmissions(q, list, csp) {
    const rows = list.map(s => {
        const [cn, cls] = STATUS_CN[s.status_display || s.status] || [s.status_display || s.status || '', ''];
        const t = s.time ? new Date(Number(s.time)).toLocaleString() : '';
        const code = s.code ? `<details><summary>查看代码</summary><pre>${esc(s.code)}</pre></details>` : '';
        const link = s.id ? `<a href="https://leetcode.cn/submissions/detail/${s.id}/">详情</a>` : '';
        return `<tr><td class="${cls}">${esc(cn)}</td><td>${esc(s.lang_name || s.lang || '')}</td><td>${esc(s.runtime || '')}</td><td>${esc(s.memory || '')}</td><td>${esc(t)}</td><td>${link}</td><td>${code}</td></tr>`;
    }).join('');
    const page = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${csp} 'unsafe-inline'; script-src ${csp};">
<style>
 body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 0 20px 40px; }
 h1 { font-size: 1.2em; margin: 14px 0 8px; }
 table { border-collapse: collapse; font-size: 0.95em; } td, th { border: 1px solid var(--vscode-panel-border); padding: 4px 10px; text-align: left; }
 th { color: var(--vscode-descriptionForeground); font-weight: normal; }
 .ok { color:#2da44e; } .bad { color:#cf222e; } .wait { color:#bf8700; }
 pre { background: var(--vscode-textCodeBlock-background); padding: 8px 10px; border-radius: 6px; white-space: pre; }
 details summary { cursor: pointer; color: var(--vscode-textLink-foreground); } a { color: var(--vscode-textLink-foreground); }
</style></head><body>
<h1>${esc(q.questionFrontendId)}. ${esc(q.translatedTitle || q.title)} · 最近提交</h1>
<p>${list.length ? '' : '暂无提交记录'}</p>
<table><tr><th>状态</th><th>语言</th><th>耗时</th><th>内存</th><th>时间</th><th></th><th></th></tr>${rows}</table>
<script>document.addEventListener('click', e => { const a = e.target.closest('a[href]'); if (a) { e.preventDefault(); vscode.postMessage({ url: a.href }); } });</script>
</body></html>`;
    if (!panel) {
        panel = vscode.window.createWebviewPanel('lingcha.result', '最近提交', vscode.ViewColumn.Two, { enableScripts: true });
        panel.onDidDispose(() => { panel = null; });
        panel.webview.onDidReceiveMessage(m => { if (m.url && /^https:\/\/leetcode\.cn\//.test(m.url)) { vscode.env.openExternal(vscode.Uri.parse(m.url)); } });
    } else { panel.reveal(vscode.ViewColumn.Two); }
    panel.title = `最近提交 · ${q.questionFrontendId}. ${q.translatedTitle || q.title}`;
    panel.webview.html = page;
}

module.exports = { show, showSubmissions };
