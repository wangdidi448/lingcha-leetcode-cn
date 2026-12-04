'use strict';
const vscode = require('vscode');
const qrcode = require('./qrcode');
const { sleep } = require('./api');

let panel = null;

function qrSvg(link) {
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 4, scalable: true });
}

function page(csp, svg, state) {
    const statusText = {
        waiting: '<p class="hint">等待扫码…（二维码有效期约 2 分钟）</p>',
        scanned: '<p class="hint ok">已扫码，请在手机上点击确认登录</p>',
        expired: '<p class="hint bad">二维码已失效，请点击下方「刷新二维码」</p>',
        error: '<p class="hint bad">登录失败，请刷新二维码重试</p>',
    }[state] || '';
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${csp} data:; style-src ${csp} 'unsafe-inline'; script-src ${csp};">
<style>
 body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); display:flex; flex-direction:column; align-items:center; padding: 28px 20px; }
 h2 { font-size: 1.2em; margin: 0 0 6px; }
 .qr { background:#fff; padding: 12px; border-radius: 8px; margin: 14px 0 10px; }
 .qr svg { width: 240px; height: 240px; display:block; }
 .hint { margin: 4px 0; } .ok { color:#2da44e; } .bad { color:#cf222e; }
 ol { color: var(--vscode-descriptionForeground); font-size: 0.95em; line-height: 1.7; padding-left: 20px; margin: 8px 0 18px; }
 button { background: var(--vscode-button-background); color: var(--vscode-button-foreground); border:none; padding: 6px 16px; border-radius: 4px; cursor:pointer; font-size: 1em; }
 button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); margin-left: 10px; }
</style></head><body>
<h2>力扣 App 扫码登录 leetcode.cn</h2>
<div class="qr">${svg}</div>
${statusText}
<ol>
  <li>打开手机上的「力扣 LeetCode」App 并登录</li>
  <li>首页右上角「+」或侧边栏 →「扫一扫」</li>
  <li>扫描上方二维码，在手机上确认登录</li>
</ol>
<div><button id="refresh">刷新二维码</button><button id="close" class="secondary">关闭</button></div>
<script>
const vscode = acquireVsCodeApi();
document.getElementById('refresh').onclick = () => vscode.postMessage({ type: 'refresh' });
document.getElementById('close').onclick = () => vscode.postMessage({ type: 'close' });
</script></body></html>`;
}

function setState(state) {
    if (!panel) { return; }
    const svg = panel._svg || '';
    panel.webview.html = page(panel.webview.cspSource, svg, state);
}

/**
 * 扫码登录主流程：创建二维码 → 轮询状态 → 成功后回调
 * @param {import('./api').Client} api
 * @param {(user: object) => Promise<void>} onDone
 */
async function start(api, onDone) {
    let running = true;
    if (panel) { panel.reveal(vscode.ViewColumn.Active); return; }
    panel = vscode.window.createWebviewPanel('lingcha.qrlogin', '扫码登录 leetcode.cn', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
    panel.onDidDispose(() => { panel = null; running = false; });
    panel.webview.onDidReceiveMessage(m => {
        if (m.type === 'close') { panel.dispose(); }
        if (m.type === 'refresh') { loop(); }
    });

    async function loop() {
        let scanId = '';
        try {
            setState('loading');
            const scan = await api.createScan();
            scanId = scan.scanId;
            panel._svg = qrSvg(scan.link || ('https://leetcode-cn.com/app?scan_id=' + scanId + '&action=login'));
            setState('waiting');
            const started = Date.now();
            while (running && panel && scanId) {
                await sleep(1000);
                if (!running || !panel) { return; }
                const r = await api.checkScan(scanId);
                const s = (r.status || '').toUpperCase();
                if (r.signedIn || /SUCC|LOGGED/.test(s)) {
                    setState('scanned');
                    const user = await api.verify();
                    panel.dispose();
                    await onDone(user);
                    return;
                }
                if (/EXPIRED|INVALID|FAIL/.test(s) || r.error || Date.now() - started > 3 * 60 * 1000) {
                    setState('error');
                    return;
                }
                if (/SCAN/.test(s)) { setState('scanned'); }
            }
        } catch (e) {
            if (running && panel) { setState('error'); }
            throw e;
        }
    }
    await loop();
}

module.exports = { start };
