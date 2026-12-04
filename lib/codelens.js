'use strict';
const vscode = require('vscode');
const path = require('path');
const { codeRoot } = require('./problem');

/** 解析生成的文件名：<fid>.<langSlug>.<ext>，例如 1456.java.java / 1.python3.py */
function parseFile(file) {
    const base = path.basename(file);
    const m = /^(.+?)\.([a-z0-9]+)\.([a-z0-9]+)$/.exec(base);
    if (!m) { return null; }
    return { fid: m[1], lang: m[2], ext: m[3] };
}

function inCodeRoot(file) {
    const root = codeRoot();
    return String(file || '').startsWith(root + path.sep);
}

class LensProvider {
    provideCodeLenses(document) {
        if (!inCodeRoot(document.fileName)) { return []; }
        const info = parseFile(document.fileName);
        if (!info) { return []; }
        const top = new vscode.Range(0, 0, 0, 0);
        const mk = (title, command) => new vscode.CodeLens(top, { title, command, tooltip: title.replace(/\$\([^)]*\)\s*/g, ''), arguments: [document.uri] });
        return [
            mk('$(play) 运行示例', 'lingcha.test'),
            mk('$(cloud-upload) 提交', 'lingcha.submit'),
            mk('$(book) 题目', 'lingcha.preview'),
            mk('$(history) 提交记录', 'lingcha.submissions'),
        ];
    }
}

module.exports = { LensProvider, parseFile, inCodeRoot };
