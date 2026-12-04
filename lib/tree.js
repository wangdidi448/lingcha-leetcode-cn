'use strict';
const vscode = require('vscode');
const DATA = require('../data/lists.json');

const STATUS_TEXT = { ac: '已通过', tried: '尝试过', todo: '未开始' };
const DIFF_NAME = { 1: '简单', 2: '中等', 3: '困难' };
/** 官方难度 → 主题色（绿 / 黄 / 红） */
const DIFF_COLOR = { 1: 'testing.iconPassed', 2: 'testing.iconQueued', 3: 'testing.iconFailed' };
const DIFF_SCHEME = 'lingcha-diff';

/** 给 resourceUri 为 lingcha-diff:///<level>/<slug> 的题目行染上难度颜色 */
class DiffDecorationProvider {
    provideFileDecoration(uri) {
        if (!uri || uri.scheme !== DIFF_SCHEME) { return undefined; }
        const level = Number(uri.path.split('/')[1]);
        const color = DIFF_COLOR[level];
        return color ? new vscode.FileDecoration('', undefined, new vscode.ThemeColor(color)) : undefined;
    }
}

class BaseNode {
    constructor(label) {
        this.label = label;
        this.description = '';
        this.tooltip = label;
        this.contextValue = '';
        this.command = undefined;
        this.iconPath = undefined;
        this.collapsibleState = vscode.TreeItemCollapsibleState.None;
    }
    toTreeItem() {
        const item = new vscode.TreeItem(this.label, this.collapsibleState);
        item.description = this.description;
        item.tooltip = this.tooltip;
        item.contextValue = this.contextValue;
        item.command = this.command;
        item.iconPath = this.iconPath;
        item.id = this.id;
        return item;
    }
}

class LinkNode extends BaseNode {
    constructor(label, url, description, icon) {
        super(label);
        this.id = 'link:' + url;
        this.description = description || '';
        this.tooltip = url;
        this.iconPath = new vscode.ThemeIcon(icon || 'link-external');
        this.command = { command: 'vscode.open', title: '打开链接', arguments: [vscode.Uri.parse(url)] };
    }
}

class SignInNode extends BaseNode {
    constructor() {
        super('🔑 登录 leetcode.cn');
        this.id = 'signin';
        this.description = '显示做题进度 · 测试 · 提交';
        this.tooltip = '点击登录 leetcode.cn';
        this.iconPath = new vscode.ThemeIcon('sign-in');
        this.command = { command: 'lingcha.signIn', title: '登录' };
    }
}

class ListNode extends BaseNode {
    constructor(list, provider) {
        super(`${list.num}  ${list.name}`);
        this.list = list;
        this.id = 'list:' + list.id;
        this.contextValue = 'list';
        this.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
        this.iconPath = new vscode.ThemeIcon('checklist');
        const { ac, total } = provider.countProblems(list);
        this.description = `${ac}/${total}`;
        this.tooltip = new vscode.MarkdownString(
            `**${list.name}**（${total} 题，已通过 ${ac}）\n\n必做：${list.note}\n\n[在浏览器中查看原题单](${list.url})`);
        this.tooltip.isTrusted = true;
    }
}

class SectionNode extends BaseNode {
    constructor(list, section, provider) {
        super(section.name);
        this.section = section;
        this.list = list;
        this.id = 'section:' + list.id + ':' + section.name;
        this.contextValue = 'section';
        this.collapsibleState = vscode.TreeItemCollapsibleState.Collapsed;
        const { ac, total } = provider.countProblems(section);
        this.description = `${ac}/${total}`;
        this.tooltip = `${list.name} › ${section.name}（${total} 题，已通过 ${ac}）`;
    }
}

class GuideNode extends BaseNode {
    constructor(guide) {
        super('📖 ' + guide.t);
        this.id = 'guide:' + guide.u;
        this.tooltip = guide.u;
        this.iconPath = new vscode.ThemeIcon('book');
        this.command = { command: 'vscode.open', title: '打开讲解', arguments: [vscode.Uri.parse(guide.u)] };
    }
}

class ProblemNode extends BaseNode {
    constructor(list, section, p, meta, provider) {
        super(`${p.fid}. ${p.title}`);
        this.p = p;
        this.list = list;
        this.section = section;
        this.meta = meta || null;
        this.id = 'problem:' + p.slug;
        this.contextValue = 'problem';
        this.rating = p.rating || null;
        this.status = provider.statusOf(this);
        if (this.rating) { this.description = `难度分 ${this.rating}`; }
        const diffName = meta && meta.level ? DIFF_NAME[meta.level] : '';
        this.description = [diffName, this.description, meta && meta.paid ? '🔒 会员题' : ''].filter(Boolean).join(' · ');
        // 官方难度上色：借助 resourceUri + FileDecorationProvider 给整行文字染色
        if (meta && meta.level && DIFF_COLOR[meta.level]) {
            this.resourceUri = vscode.Uri.parse(`lingcha-diff:///${meta.level}/${p.slug}`);
        }
        if (this.status === 'ac') {
            this.iconPath = new vscode.ThemeIcon('check-all', new vscode.ThemeColor('testing.iconPassed'));
        } else if (this.status === 'tried') {
            this.iconPath = new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor('charts.orange'));
        } else {
            this.iconPath = new vscode.ThemeIcon('circle-outline');
        }
        const diff = meta && meta.level ? { 1: '简单', 2: '中等', 3: '困难' }[meta.level] : '';
        this.tooltip = [
            `${p.fid}. ${p.title}`,
            [diff, this.rating ? `灵神难度分 ${this.rating}` : '', meta && meta.paid ? '力扣会员专享题目' : '', STATUS_TEXT[this.status]].filter(Boolean).join(' · '),
            `题单：${list.num} ${list.name} › ${section.name}`,
            'https://leetcode.cn/problems/' + p.slug + '/description/',
        ].join('\n');
        this.command = { command: 'lingcha.open', title: '打开题目', arguments: [this] };
    }
}

class ListProvider {
    constructor() {
        this._emitter = new vscode.EventEmitter();
        this.onDidChangeTreeData = this._emitter.event;
        this.problems = Object.create(null);
        this.signedIn = false;
    }

    /** @param {object|null} map slug -> meta */
    setProblems(map) {
        this.problems = map || Object.create(null);
        this._emitter.fire(undefined);
    }

    refresh() { this._emitter.fire(undefined); }

    statusOf(node) {
        const s = node.meta && node.meta.status;
        if (s === 'ac') { return 'ac'; }
        if (s) { return 'tried'; }
        return 'todo';
    }

    countProblems(scope) {
        let ac = 0, total = 0;
        const sections = scope.sections || [scope];
        for (const sec of sections) {
            for (const p of sec.problems || []) {
                total++;
                const meta = this.problems[p.slug];
                if (meta && meta.status === 'ac') { ac++; }
            }
        }
        return { ac, total };
    }

    get hideSolved() { return !!vscode.workspace.getConfiguration('lingcha').get('hideSolved', false); }

    getTreeItem(node) { return node.toTreeItem(); }

    getChildren(node) {
        if (!node) {
            const root = [];
            if (!this.signedIn) { root.push(new SignInNode()); }
            root.push(new LinkNode('0. 编程入门（官方「新」动计划）', 'https://leetcode.cn/studyplan/primers-list/', '零基础先刷这个', 'book'));
            for (const list of DATA.lists) { root.push(new ListNode(list, this)); }
            return root;
        }
        if (node instanceof ListNode) {
            return node.list.sections.map(s => new SectionNode(node.list, s, this));
        }
        if (node instanceof SectionNode) {
            const hide = this.hideSolved;
            const items = (node.section.guide || []).map(g => new GuideNode(g));
            for (const p of node.section.problems || []) {
                const meta = this.problems[p.slug];
                if (hide && meta && meta.status === 'ac') { continue; }
                items.push(new ProblemNode(node.list, node.section, p, meta, this));
            }
            return items;
        }
        return [];
    }
}

module.exports = { ListProvider, ProblemNode, DiffDecorationProvider };
