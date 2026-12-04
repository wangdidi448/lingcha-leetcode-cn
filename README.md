# 灵茶题单・LeetCode CN（VS Code 插件）

把灵茶山艾府《如何科学刷题》的 12 个题单（2789 题）搬进 VS Code，直接登录 [leetcode.cn](https://leetcode.cn) 看题、写代码、运行示例、提交，不用打开网页。

> 非官方插件，与 LeetCode / 力扣无关。题单版权归原作者，请到原帖点赞：
> [https://leetcode.cn/discuss/post/3141566/ru-he-ke-xue-shua-ti-by-endlesscheng-q3yd/](https://leetcode.cn/discuss/post/3141566/ru-he-ke-xue-shua-ti-by-endlesscheng-q3yd/)

## 功能



* **题单树**（左侧活动栏「灵茶题单」）：按推荐顺序排列，题单 → 小节 → 题目，每道题直接标出官方难度（简单 / 中等 / 困难，分别绿 / 黄 / 红着色）和灵神难度分，带小节讲解链接；登录后显示 ✓ 已通过 / ○ 已尝试，题单和小节上显示进度。可一键隐藏已通过的题。

* **登录**：力扣 App 扫码登录（二维码直接显示在 VS Code 里，无需输入密码），也可粘贴浏览器 Cookie 登录。会话保存在 VS Code 的 SecretStorage，不会写进任何文件。

* **打开题目**：右侧打开题面（中文题面、难度、难度分、标签、示例），一键生成代码文件到 `code/<语言>/` 目录（文件名如 `code/java/1456.java.java`），文件头带题单来源、难度分和题目标识。默认 Java / Python3 / C++，也支持 Python 2、C、JS、TS、Go、Rust、C#、Kotlin、Swift 等力扣支持的语言。

* **运行 / 提交**：编辑器标题栏有 ▶ 运行 / ☁ 提交 按钮（快捷键 `Ctrl+Shift+Enter` 运行示例、`Ctrl+Enter` 提交），结果在右侧面板显示：逐个示例用例的输入 / 输出 / 期望，提交后显示耗时、内存、击败比例，出错时显示出错用例和编译 / 运行错误。提交后自动刷新题单进度。

* **提交记录**：`灵茶题单: 查看当前题目的提交记录`，直接在 VS Code 里看最近提交，不用打开网页。

* **搜索**：`灵茶题单: 搜索题单中的题目`，按题号或关键字在全部题单里查找。

* **设置**：`lingcha.defaultLanguage`（默认语言，为空则沿用上次语言）、`lingcha.codeFolder`（代码目录）、`lingcha.hideSolved`、`lingcha.openDescriptionBeside`。

## 安装

要求：VS Code ≥ 1.80，PowerShell 7（`pwsh`）。



```
git clone https://github.com/wangdidi448/lingcha-leetcode-cn.git
cd lingcha-leetcode-cn
pwsh -File install.ps1
```

然后在 VS Code 执行 `Ctrl+Shift+P` → **Developer: Reload Window**，左侧活动栏出现「灵茶题单」图标即安装成功。

Windows 上如果想打包成 `.vsix` 手动安装（扩展面板 ⋯ → 从 VSIX 安装），在本目录执行：



```
pwsh -File build-vsix.ps1   # 生成 lingcha-leetcode-cn-<版本>.vsix 并自动安装
```

插件没有任何 npm 依赖，不需要 `npm install`。

## 使用



1. 点击活动栏「灵茶题单」→ 「登录」→ 用力扣 App 扫码。

2. 展开题单，点击题目：右侧打开题面，左侧生成代码文件。

3. 编辑代码后，点编辑器标题栏的 ▶ 运行示例，或 ☁ 提交。结果在右侧「评测结果」面板。

4. 想换语言：题面顶部的语言按钮，或右键题目 → 「用其他语言打开…」。

## 题单一览



| #  | 题单       | 题数  |
| -- | -------- | --- |
| 01 | 滑动窗口与双指针 | 291 |
| 02 | 二分算法     | 135 |
| 03 | 常用数据结构   | 642 |
| 04 | 链表、树与回溯  | 426 |
| 05 | 网格图      | 67  |
| 06 | 动态规划     | 741 |
| 07 | 单调栈      | 63  |
| 08 | 位运算      | 128 |
| 09 | 图论算法     | 173 |
| 10 | 数学算法     | 322 |
| 11 | 贪心与思维    | 560 |
| 12 | 字符串      | 103 |

（题单数据在 `data/lists.json`，由原帖抓取生成；各题单之间有重复题，合计 2789 道不重复题目。）

## 目录



```
extension.js       入口：命令、登录流程、运行/提交
lib/api.js         leetcode.cn 接口（扫码登录、题目列表、题面、运行/提交、提交记录）
lib/qrlogin.js     扫码登录面板（生成二维码 + 轮询扫码状态）
lib/qrcode.js      二维码生成库（qrcode-generator, MIT）
lib/tree.js        题单树
lib/problem.js     题面 Webview、代码文件生成
lib/codelens.js    代码文件识别（题号.语言.后缀 → 题目）
lib/result.js      评测结果 / 提交记录面板
data/lists.json    12 个题单数据
install.ps1        直接安装到 ~/.vscode/extensions
build-vsix.ps1     打包 VSIX 并安装（Windows）
```

## 已知限制



* 登录只支持扫码和 Cookie，不支持账号密码（力扣密码登录带滑块验证码，接口无法稳定调用）。

* 力扣会员专享题目（题单树中标 🔒 会员题）在未开通会员时拿不到题面和代码模板，插件里只显示提示，不生成代码文件。

* 默认语言不适用的题（如 SQL 题没有 Python/Java 模板）会自动改用该题支持的第一个语言（SQL 题 → MySQL），并在右下角提示。

* 依赖 [leetcode.cn](https://leetcode.cn) 的 Web 接口，接口变动时可能失效；遇到问题欢迎提 Issue。

* 只支持 [leetcode.cn](https://leetcode.cn)（中国站），不支持 [leetcode.com](https://leetcode.com)。

## License

MIT，见 [LICENSE](LICENSE)。`lib/qrcode.js` 来自 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)（MIT）。