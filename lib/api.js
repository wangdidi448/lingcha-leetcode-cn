'use strict';
// 与 leetcode.cn 通信的轻量客户端（不依赖 vscode 模块，便于单独测试）。
// 接口细节与官方 vscode-leetcode / leetcode-cli 保持一致。

const BASE = 'https://leetcode.cn';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 LingChaVSCode/0.1.0';

const LANGS = [
    { label: 'Java', slug: 'java', ext: 'java', comment: '// ' },
    { label: 'Python3', slug: 'python3', ext: 'py', comment: '# ' },
    { label: 'Python (2.7)', slug: 'python', ext: 'py', comment: '# ' },
    { label: 'C++', slug: 'cpp', ext: 'cpp', comment: '// ' },
    { label: 'C', slug: 'c', ext: 'c', comment: '// ' },
    { label: 'JavaScript', slug: 'javascript', ext: 'js', comment: '// ' },
    { label: 'TypeScript', slug: 'typescript', ext: 'ts', comment: '// ' },
    { label: 'Go', slug: 'golang', ext: 'go', comment: '// ' },
    { label: 'Rust', slug: 'rust', ext: 'rs', comment: '// ' },
    { label: 'C#', slug: 'csharp', ext: 'cs', comment: '// ' },
    { label: 'Kotlin', slug: 'kotlin', ext: 'kt', comment: '// ' },
    { label: 'Swift', slug: 'swift', ext: 'swift', comment: '// ' },
    { label: 'PHP', slug: 'php', ext: 'php', comment: '// ' },
    { label: 'Ruby', slug: 'ruby', ext: 'rb', comment: '# ' },
    { label: 'Dart', slug: 'dart', ext: 'dart', comment: '// ' },
    { label: 'Scala', slug: 'scala', ext: 'scala', comment: '// ' },
    { label: 'SQL', slug: 'mysql', ext: 'sql', comment: '-- ' },
];

const LANG_BY_SLUG = Object.fromEntries(LANGS.map(l => [l.slug, l]));

class ApiError extends Error {
    constructor(message, status) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
    }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function setCookies(res) {
    const h = res.headers;
    if (typeof h.getSetCookie === 'function') { return h.getSetCookie(); }
    const v = h.get('set-cookie');
    return v ? [v] : [];
}

function pickCookie(cookies, name) {
    for (const c of cookies) {
        const m = new RegExp('(?:^|[,\\s])' + name + '=([^;]+)').exec(c);
        if (m) { return m[1]; }
    }
    return null;
}

class Client {
    /**
     * @param {{secrets:{get:string?->Promise, set:(k,v)->Promise, delete:(k)->Promise},
     *           state:{get:(k)->any, update:(k,v)->Promise}}} store
     */
    constructor(store) {
        this.store = store;
        this.session = null;
        this.csrf = '';
    }

    async load() {
        this.session = await this.store.secrets.get('lingcha.session');
        this.csrf = (await this.store.secrets.get('lingcha.csrf')) || '';
        return !!this.session;
    }

    get signedIn() { return !!this.session; }

    async saveSession(session, csrf) {
        this.session = session || null;
        this.csrf = csrf || '';
        if (session) {
            await this.store.secrets.set('lingcha.session', session);
            await this.store.secrets.set('lingcha.csrf', this.csrf);
        }
    }

    async clear() {
        this.session = null; this.csrf = '';
        await this.store.secrets.delete('lingcha.session');
        await this.store.secrets.delete('lingcha.csrf');
    }

    cookieHeader() {
        return this.csrf ? `LEETCODE_SESSION=${this.session}; csrftoken=${this.csrf};` : `LEETCODE_SESSION=${this.session};`;
    }

    // ---------- 底层请求 ----------
    async fetch(url, opts = {}) {
        const method = opts.method || 'POST';
        const headers = Object.assign({
            'User-Agent': UA,
            'Accept': 'application/json, text/plain, */*',
            'Origin': BASE,
            'Referer': BASE + '/problemset/',
            'X-Requested-With': 'XMLHttpRequest',
        }, opts.headers || {});
        if (this.session) { headers.Cookie = this.cookieHeader(); }
        if (opts.form) {
            headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
        } else if (opts.body !== undefined && opts.json !== false) {
            headers['Content-Type'] = 'application/json';
        }
        if (method !== 'GET' && this.csrf && opts.withCsrf !== false) { headers['x-csrftoken'] = this.csrf; }
        const res = await fetch(url, { method, headers, body: opts.body, redirect: opts.redirect || 'follow' });
        // 服务器随时可能下发 / 刷新 cookie：LEETCODE_SESSION（登录态）、csrftoken（提交用）
        await this._captureCookies(res);
        if (!res.ok && !(opts.acceptStatus || []).includes(res.status)) {
            let detail = '';
            try { detail = (await res.text()).slice(0, 300); } catch (e) { /* ignore */ }
            throw new ApiError(`HTTP ${res.status}  ${url}${detail ? '\n' + detail : ''}`, res.status);
        }
        return res;
    }

    async _captureCookies(res) {
        const cookies = setCookies(res);
        if (!cookies.length) { return; }
        const session = pickCookie(cookies, 'LEETCODE_SESSION');
        const csrf = pickCookie(cookies, 'csrftoken');
        if (session) { await this.saveSession(session, csrf || this.csrf); }
        else if (csrf && csrf !== this.csrf) {
            this.csrf = csrf;
            await this.store.secrets.set('lingcha.csrf', csrf);
        }
    }

    async gql(query, variables = {}) {
        const res = await this.fetch(BASE + '/graphql/', { body: JSON.stringify({ query, variables }), withCsrf: false });
        const j = await res.json();
        if (j.errors && j.errors.length) {
            throw new ApiError('GraphQL 错误：' + j.errors.map(e => e.message).join('; '));
        }
        return j.data;
    }

    // ---------- 登录 ----------
    /**
     * 扫码登录（与网页版「扫码登录」相同的接口）：
     * 1. createSignInQRCode 得到 scanId 和 link，把 link 生成二维码；
     * 2. 用力扣 App 扫码确认；
     * 3. 轮询 checkQRCodeSignInStatus，状态变为 SUCCEED 时服务器会在响应里下发 LEETCODE_SESSION（由 fetch 自动捕获）。
     */
    async createScan() {
        const d = await this.gql('mutation createSignInQRCode { authSignInCreateScanData { scanId ok data } }', {});
        const r = d && d.authSignInCreateScanData;
        if (!r || !r.ok || !r.scanId) { throw new ApiError('获取登录二维码失败，请稍后重试'); }
        let link = '';
        try { link = JSON.parse(r.data).link || ''; } catch (e) { link = ''; }
        return { scanId: r.scanId, link };
    }

    /** @returns {Promise<{status:string, error:string|null, signedIn:boolean}>} */
    async checkScan(scanId) {
        const d = await this.gql(
            'mutation checkQRCodeSignInStatus($scanId: ID!) { authSignInByScanWithPhone(scanId: $scanId) { error status } }',
            { scanId });
        const r = (d && d.authSignInByScanWithPhone) || {};
        return { status: String(r.status || ''), error: r.error || null, signedIn: !!this.session };
    }

    /** 粘贴 Cookie（浏览器 F12 → Application → Cookies → LEETCODE_SESSION） */
    async loginWithCookie(raw) {
        const s = String(raw || '').trim();
        if (!s) { throw new ApiError('Cookie 为空'); }
        let session = /LEETCODE_SESSION=([^;\s]+)/.exec(s);
        session = session ? session[1] : s.replace(/^"|"$/g, '').replace(/;$/, '');
        const csrf = /csrftoken=([^;\s]+)/.exec(s);
        await this.saveSession(session, csrf ? csrf[1] : '');
        if (!csrf) { await this.refreshCsrf().catch(() => { /* 部分接口不需要 csrf */ }); }
        return this.verify();
    }

    /** leetcode.cn 现在在 GraphQL 响应里下发 csrftoken（提交代码时需要） */
    async refreshCsrf() {
        await this.gql('query globalData { userStatus { isSignedIn username } }');
        return this.csrf;
    }


    async verify() {
        const u = await this.userStatus();
        if (!u || !u.isSignedIn) {
            await this.clear();
            throw new ApiError('登录状态无效：Cookie 已过期或未登录成功，请重新登录');
        }
        return u;
    }

    async userStatus() {
        const d = await this.gql('query globalData { userStatus { isPremium isVerified username avatar isSignedIn } }');
        return d && d.userStatus;
    }

    // ---------- 题目 ----------
    /** 全部题目及做题状态：slug -> {id, fid, title, status, level, paid} */
    async allProblems(force = false) {
        const cached = this.store.state.get('lingcha.problems');
        if (!force && cached && Date.now() - cached.t < 15 * 60 * 1000) { return cached.map; }
        const res = await this.fetch(BASE + '/api/problems/algorithms/', { method: 'GET' });
        const j = await res.json();
        const map = Object.create(null);
        for (const p of j.stat_status_pairs || []) {
            if (!p.stat || p.stat.question__hide) { continue; }
            map[p.stat.question__title_slug] = {
                id: p.stat.question_id,
                fid: String(p.stat.frontend_question_id),
                title: p.stat.question__title,
                status: p.status || null,
                level: p.difficulty && p.difficulty.level,
                paid: !!p.paid_only,
            };
        }
        await this.store.state.update('lingcha.problems', { t: Date.now(), map });
        return map;
    }

    async question(slug) {
        this._qCache = this._qCache || Object.create(null);
        if (this._qCache[slug]) { return this._qCache[slug]; }
        const query = `query getQuestionDetail($titleSlug: String!) {
  question(titleSlug: $titleSlug) {
    questionId questionFrontendId title titleSlug translatedTitle difficulty status isPaidOnly
    content translatedContent sampleTestCase exampleTestcases metaData enableRunCode
    codeSnippets { lang langSlug code }
    topicTags { name translatedName }
  }
}`;
        const d = await this.gql(query, { titleSlug: slug });
        if (!d || !d.question) { throw new ApiError('题目不存在或无权访问：' + slug); }
        this._qCache[slug] = d.question;
        return d.question;
    }

    /**
     * 运行示例测试 / 提交
     * @returns {Promise<object>} check 接口的原始结果
     */
    async run(opts) {
        const { slug, questionId, lang, code, submit, dataInput } = opts;
        const url = `${BASE}/problems/${slug}/${submit ? 'submit' : 'interpret_solution'}/`;
        const payload = { lang, question_id: Number(questionId), test_mode: false, typed_code: code };
        if (submit) { payload.judge_type = 'large'; } else { payload.data_input = dataInput || ''; }

        let task = null;
        for (let attempt = 0; attempt < 3 && !task; attempt++) {
            const res = await this.fetch(url, { body: JSON.stringify(payload), acceptStatus: [429] });
            const j = await res.json();
            const id = submit ? j.submission_id : j.interpret_id;
            if (id) { task = id; break; }
            if (j.error && /too soon/i.test(j.error)) { await sleep(1500 * (attempt + 1)); continue; }
            throw new ApiError(j.error || '服务器未返回任务 id');
        }
        if (!task) { throw new ApiError('运行过于频繁，请稍后再试'); }
        const result = await this.poll(task);
        result._id = task;
        return result;
    }

    /** 最近提交列表（网页「提交记录」页用的接口） */
    async submissions(slug, limit = 20) {
        const res = await this.fetch(`${BASE}/api/submissions/${slug}/?limit=${limit}&offset=0&lastkey=`, { method: 'GET' });
        const j = await res.json();
        return Array.isArray(j.submissions) ? j.submissions : [];
    }

    async poll(id) {
        for (let i = 0; i < 40; i++) {
            await sleep(1000 + i * 100);
            const res = await this.fetch(`${BASE}/submissions/detail/${id}/check/`, { method: 'GET' });
            const j = await res.json();
            if (j.state === 'SUCCESS') { return j; }
        }
        throw new ApiError('评测超时（40s），请稍后到网页查看结果');
    }
}

module.exports = { Client, ApiError, LANGS, LANG_BY_SLUG, sleep };
