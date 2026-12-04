'use strict';
const vscode = require('vscode');
const { Client, ApiError, LANGS } = require('./lib/api');
const { ListProvider, ProblemNode, DiffDecorationProvider } = require('./lib/tree');
const problem = require('./lib/problem');
const { LensProvider, parseFile, inCodeRoot } = require('./lib/codelens');
const result = require('./lib/result');
const qrlogin = require('./lib/qrlogin');

const out = vscode.window.createOutputChannel('灵茶题单');

function log(msg) {
    const line = `[${new Date().toLocaleTimeString()}] ${msg}`;
    out.appendLine(line);
}

function describeError(e) {
    if (e instanceof ApiError) { return e.message; }
    if (e && e.code) { return `${e.message}（${e.code}）`; }
    return e && e.message ? e.message : String(e);
}

async function showError(what, e) {
    log(`${what} 失败：${e && e.stack ? e.stack : e}`);
    const btn = await vscode.window.showErrorMessage(`${what}：${describeError(e)}`, '查看日志');
    if (btn) { out.show(true); }
}

async function progress(title, fn) {
    return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, fn);
}

function activate(context) {
    // VS Code 的 SecretStorage 用 store/delete，这里包一层统一的 get/set/delete
    const secrets = {
        get: key => context.secrets.get(key),
        set: (key, value) => context.secrets.store(key, value),
        delete: key => context.secrets.delete(key),
    };
    const api = new Client({ secrets, state: context.globalState });
    const provider = new ListProvider();
    const tree = vscode.window.createTreeView('lingcha.lists', { treeDataProvider: provider, showCollapseAll: true, canSelectMany: false });
    context.subscriptions.push(tree);
    context.subscriptions.push(vscode.window.registerFileDecorationProvider(new DiffDecorationProvider()));

    // 状态栏
    const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    status.command = 'lingcha.account';
    context.subscriptions.push(status);

    // CodeLens：生成的代码文件顶部出现 运行/提交
    context.subscriptions.push(
        vscode.languages.registerCodeLensProvider({ scheme: 'file', pattern: '**/*.*.*.*' }, new LensProvider()),
        out,
    );

    const setSignedIn = (ok, username) => {
        provider.signedIn = !!ok;
        vscode.commands.executeCommand('setContext', 'lingcha.signedIn', !!ok);
        status.text = ok ? `$(check-all) 灵茶题单 · ${username || ''}` : '$(account) 灵茶题单 · 登录';
        status.tooltip = ok ? `leetcode.cn 已登录：${username}\n点击刷新状态 / 退出登录` : '点击登录 leetcode.cn';
        status.show();
        provider.refresh();
    };

    const loadProblems = async (force) => {
        try {
            const map = await api.allProblems(force);
            provider.setProblems(map);
        } catch (e) { log('拉取题目状态失败：' + describeError(e)); }
    };

    const afterSignIn = async (user) => {
        setSignedIn(true, user && user.username);
        await loadProblems(true);
        vscode.window.showInformationMessage(`已登录 leetcode.cn：${user && user.username}`);
    };
    async function signIn() {
        const pick = await vscode.window.showQuickPick([
            { label: '$(qrcode) 力扣 App 扫码登录', description: '用手机力扣 App 扫一扫，无需输入密码（推荐）', value: 'qr' },
            { label: '$(clippy) 粘贴 Cookie 登录', description: '从浏览器开发者工具复制 LEETCODE_SESSION Cookie', value: 'cookie' },
        ], { title: '登录 leetcode.cn', placeHolder: '选择登录方式' });
        if (!pick) { return; }
        if (pick.value === 'cookie') { return signInCookie(); }
        try {
            await qrlogin.start(api, afterSignIn);
        } catch (e) { showError('扫码登录', e); }
    }

    async function signInCookie() {
        const help = await vscode.window.showInformationMessage(
            '获取 Cookie：在浏览器登录 leetcode.cn → 按 F12 → 应用程序(Application) → Cookie → https://leetcode.cn → 找到 LEETCODE_SESSION 并复制它的值。',
            '已复制，去粘贴', '打开 leetcode.cn');
        if (help === '打开 leetcode.cn') { vscode.env.openExternal(vscode.Uri.parse('https://leetcode.cn/accounts/login/')); }
        if (help === undefined) { return; }
        const cookie = await vscode.window.showInputBox({
            title: '登录 leetcode.cn', prompt: '粘贴 LEETCODE_SESSION 的值（或完整的 Cookie 字符串）', password: true, ignoreFocusOut: true,
            validateInput: v => v && v.trim() ? undefined : 'Cookie 不能为空',
        });
        if (!cookie) { return; }
        try {
            const user = await progress('正在校验登录…', () => api.loginWithCookie(cookie));
            await afterSignIn(user);
        } catch (e) { showError('登录', e); }
    }

    async function signOut() {
        await api.clear();
        provider.setProblems(Object.create(null));
        setSignedIn(false);
        vscode.window.showInformationMessage('已退出 leetcode.cn 登录');
    }

    async function accountMenu() {
        if (!api.signedIn) { return signIn(); }
        const pick = await vscode.window.showQuickPick([
            { label: '$(refresh) 刷新做题状态', value: 'refresh' },
            { label: '$(sign-out) 退出登录', value: 'out' },
        ], { title: '灵茶题单' });
        if (pick && pick.value === 'out') { await signOut(); }
        if (pick && pick.value === 'refresh') { await loadProblems(true); }
    }

    // ---------- 打开题目 ----------
    /** 语言优先级：手动指定 > 设置里的默认语言 > 上次用过的语言 > 询问一次并记住 */
    async function chooseLanguage(q, langSlug, placeholder) {
        if (langSlug) { return langSlug; }
        const cfgLang = vscode.workspace.getConfiguration('lingcha').get('defaultLanguage', '');
        if (cfgLang) { return cfgLang; }
        const last = context.globalState.get('lingcha.lastLanguage', '');
        if (last) { return last; }
        const picked = await problem.pickLanguage(q, placeholder || '选择语言（以后默认使用它，可在「灵茶题单: 设置默认语言」里修改）');
        if (picked) { await context.globalState.update('lingcha.lastLanguage', picked); }
        return picked;
    }

    async function open(node, langSlug) {
        if (!node || !node.p) { return; }
        try {
            await progress('正在加载题目…', async () => {
                const q = await api.question(node.p.slug);
                problem.showDescription(q, node);
                if (problem.isPaidOnly(q)) {
                    void vscode.window.showInformationMessage(`${q.questionFrontendId}. ${q.translatedTitle || q.title} 是力扣会员专享题目，插件拿不到题面和代码模板，已跳过生成代码。`);
                    return;
                }
                let lang = await chooseLanguage(q, langSlug);
                if (!lang) { return; }
                const r = problem.resolveLang(q, lang);
                if (r.changed) {
                    void vscode.window.showInformationMessage(`该题不支持 ${problem.langLabel(lang)}，已改用 ${problem.langLabel(r.lang)}。`);
                    lang = r.lang;
                }
                await problem.generateFile(q, lang, node);
            });
        } catch (e) { showError('打开题目', e); }
    }

    async function openWith(node) {
        if (!node || !node.p) { return; }
        try {
            const q = await api.question(node.p.slug);
            if (problem.isPaidOnly(q)) {
                problem.showDescription(q, node);
                void vscode.window.showInformationMessage(`${q.questionFrontendId}. ${q.translatedTitle || q.title} 是力扣会员专享题目，插件拿不到题面和代码模板。`);
                return;
            }
            const lang = await problem.pickLanguage(q, '用哪种语言打开 ' + node.p.title + '？');
            if (!lang) { return; }
            if (!vscode.workspace.getConfiguration('lingcha').get('defaultLanguage', '')) {
                await context.globalState.update('lingcha.lastLanguage', lang);
            }
            await problem.generateFile(q, lang, node);
        } catch (e) { showError('打开题目', e); }
    }

    /** 文件名缩短后 slug 不在文件名里：先看文件头注释，再按题号在题目缓存里反查 */
    async function resolveSlug(doc, info) {
        const fromHeader = problem.slugFromHeader(doc.getText ? doc.getText() : '');
        if (fromHeader) { return fromHeader; }
        // 兼容旧版长文件名：<fid>.<slug>.<lang>.<ext>
        const legacy = /^(\d+)\.([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(info.fid || '');
        if (legacy) { return legacy[2]; }
        const fid = info.fid.toLowerCase();
        const meta = provider.problems;
        for (const slug of Object.keys(meta)) {
            if (String(meta[slug].fid || '').toLowerCase() === fid) { return slug; }
        }
        const all = await api.allProblems();
        for (const slug of Object.keys(all)) {
            if (String(all[slug].fid || '').toLowerCase() === fid) { return slug; }
        }
        return null;
    }

    async function search() {
        const DATA = require('./data/lists.json');
        const items = [];
        for (const list of DATA.lists) {
            for (const sec of list.sections) {
                for (const p of sec.problems || []) {
                    const meta = provider.problems[p.slug];
                    const st = meta && meta.status === 'ac' ? '$(pass-filled) ' : '';
                    items.push({
                        label: `${st}${p.fid}. ${p.title}`, description: [p.rating ? `难度分 ${p.rating}` : '', `${list.num} ${list.name} › ${sec.name}`].filter(Boolean).join('  ·  '),
                        detail: `https://leetcode.cn/problems/${p.slug}/description/`, node: new ProblemNode(list, sec, p, meta, provider),
                    });
                }
            }
        }
        const pick = await vscode.window.showQuickPick(items, { title: `搜索题单题目（共 ${items.length} 题）`, placeHolder: '输入题号或关键字，例如 1456 / 滑动窗口', matchOnDescription: true, matchOnDetail: true });
        if (pick) { await open(pick.node); }
    }

    // ---------- 测试 / 提交 ----------
    async function runCurrent(uri, submit) {
        const doc = uri ? await vscode.workspace.openTextDocument(uri) : (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document);
        if (!doc) { return; }
        const info = parseFile(doc.fileName);
        if (!info) {
            vscode.window.showWarningMessage('当前文件不是由灵茶题单生成的题目文件（文件名应为 题号.题目slug.语言.后缀）');
            return;
        }
        if (!api.signedIn) {
            const r = await vscode.window.showWarningMessage(`请先登录 leetcode.cn 才能${submit ? '提交' : '运行'}代码`, '登录');
            if (r) { signIn(); }
            return;
        }
        try {
            await progress(submit ? '正在提交…' : '正在运行示例…', async () => {
                if (doc.isDirty) { await doc.save(); }
                const slug = await resolveSlug(doc, info);
                if (!slug) { throw new Error('无法从文件名 / 文件头识别题目，请从题单树重新打开该题'); }
                const all = await api.allProblems();
                const meta = all[slug];
                const q = await api.question(slug);
                const questionId = meta ? meta.id : q.questionId;
                const dataInput = q.exampleTestcases || q.sampleTestCase || '';
                const r = await api.run({
                    slug, questionId, lang: info.lang, code: doc.getText(), submit,
                    dataInput,
                });
                log(`${submit ? '提交' : '运行'}结果：` + JSON.stringify(r).slice(0, 4000));
                result.show(q, r, submit, submit ? '' : dataInput);
                if (submit) { await loadProblems(true); }
            });
        } catch (e) { showError(submit ? '提交' : '运行', e); }
    }

    async function previewCurrent(uri) {
        const doc = uri ? await vscode.workspace.openTextDocument(uri) : (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document);
        if (!doc) { return; }
        const info = parseFile(doc.fileName);
        if (!info) { return; }
        try {
            const slug = await resolveSlug(doc, info);
            if (!slug) { return; }
            const q = await api.question(slug);
            problem.showDescription(q, { p: { slug } });
        } catch (e) { showError('预览题目', e); }
    }

    async function openFileInBrowser(uri) {
        const doc = uri ? await vscode.workspace.openTextDocument(uri) : (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document);
        const info = doc && parseFile(doc.fileName);
        if (!info) { return; }
        const slug = await resolveSlug(doc, info);
        if (slug) { vscode.env.openExternal(vscode.Uri.parse(`https://leetcode.cn/problems/${slug}/description/`)); }
    }

    // 当前文件对应题目的最近提交记录
    async function showSubmissions(node) {
        let slug;
        if (node && node.p) { slug = node.p.slug; }
        else {
            const ed = vscode.window.activeTextEditor;
            const info = ed && parseFile(ed.document.fileName);
            if (!info) { vscode.window.showWarningMessage('请先打开一道灵茶题单生成的题目文件'); return; }
            slug = await resolveSlug(ed.document, info);
        }
        if (!slug) { return; }
        if (!api.signedIn) { const r = await vscode.window.showWarningMessage('请先登录 leetcode.cn', '登录'); if (r) { signIn(); } return; }
        try {
            await progress('正在获取提交记录…', async () => {
                const q = await api.question(slug);
                const list = await api.submissions(slug, 30);
                log('提交记录：' + JSON.stringify(list.slice(0, 2)).slice(0, 1500));
                result.showSubmissions(q, list);
            });
        } catch (e) { showError('获取提交记录', e); }
    }

    // ---------- 命令 ----------
    const cmds = {
        'lingcha.signIn': signIn,
        'lingcha.signOut': signOut,
        'lingcha.account': accountMenu,
        'lingcha.open': (node, lang) => open(node, lang),
        'lingcha.openWith': openWith,
        'lingcha.openInBrowser': node => node && node.p && vscode.env.openExternal(vscode.Uri.parse(`https://leetcode.cn/problems/${node.p.slug}/description/`)),
        'lingcha.showSolution': node => node && node.p && vscode.env.openExternal(vscode.Uri.parse(`https://leetcode.cn/problems/${node.p.slug}/solutions/`)),
        'lingcha.copyLink': async node => { if (node && node.p) { await vscode.env.clipboard.writeText(`https://leetcode.cn/problems/${node.p.slug}/description/`); vscode.window.setStatusBarMessage('已复制题目链接', 2000); } },
        'lingcha.openListInBrowser': node => node && node.list && vscode.env.openExternal(vscode.Uri.parse(node.list.url)),
        'lingcha.search': search,
        'lingcha.refresh': async () => { await loadProblems(true); vscode.window.setStatusBarMessage('已刷新做题状态', 2000); },
        'lingcha.toggleHideSolved': async () => {
            const cfg = vscode.workspace.getConfiguration('lingcha');
            const v = !cfg.get('hideSolved', false);
            await cfg.update('hideSolved', v, vscode.ConfigurationTarget.Global);
            vscode.window.setStatusBarMessage(v ? '已隐藏通过的题目' : '已显示全部题目', 2000);
            provider.refresh();
        },
        'lingcha.setDefaultLanguage': async () => {
            const pick = await vscode.window.showQuickPick(LANGS.map(l => ({ label: l.label, value: l.slug })), { title: '设置默认语言（之后打开题目不再询问）', placeHolder: '选择默认语言' });
            if (pick) { await vscode.workspace.getConfiguration('lingcha').update('defaultLanguage', pick.value, vscode.ConfigurationTarget.Global); }
        },
        'lingcha.test': uri => runCurrent(uri, false),
        'lingcha.submit': uri => runCurrent(uri, true),
        'lingcha.preview': previewCurrent,
        'lingcha.openFileInBrowser': openFileInBrowser,
        'lingcha.submissions': showSubmissions,
        'lingcha.showSubmissionsOf': showSubmissions,
    };
    for (const [id, fn] of Object.entries(cmds)) {
        context.subscriptions.push(vscode.commands.registerCommand(id, fn));
    }

    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('lingcha.hideSolved')) { provider.refresh(); }
    }));

    // 状态栏右侧：只在题目文件里出现的「运行示例 / 提交」大按钮
    const runBtn = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 101);
    runBtn.text = '$(play) 运行示例';
    runBtn.tooltip = '运行示例测试（Ctrl+Shift+Enter）';
    runBtn.command = 'lingcha.test';
    const submitBtn = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    submitBtn.text = '$(cloud-upload) 提交';
    submitBtn.tooltip = '提交到 leetcode.cn（Ctrl+Enter）';
    submitBtn.command = 'lingcha.submit';
    context.subscriptions.push(runBtn, submitBtn);
    const setCodeFile = (on) => {
        vscode.commands.executeCommand('setContext', 'lingcha.codeFile', on);
        if (on) { runBtn.show(); submitBtn.show(); } else { runBtn.hide(); submitBtn.hide(); }
    };

    context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(ed => {
        setCodeFile(!!(ed && inCodeRoot(ed.document.fileName) && parseFile(ed.document.fileName)));
    }));
    const active = vscode.window.activeTextEditor;
    setCodeFile(!!(active && inCodeRoot(active.document.fileName) && parseFile(active.document.fileName)));

    // ---------- 启动 ----------
    (async () => {
        provider.refresh();
        const has = await api.load();
        if (!has) { setSignedIn(false); await loadProblems(false); return; }
        setSignedIn(true, '');
        try {
            const u = await api.userStatus();
            if (!u || !u.isSignedIn) { await api.clear(); setSignedIn(false); await loadProblems(false); return; }
            setSignedIn(true, u.username);
            await loadProblems(false);
        } catch (e) {
            log('校验登录态失败：' + describeError(e));
            provider.refresh();
        }
    })();
}

function deactivate() { }

module.exports = { activate, deactivate };
