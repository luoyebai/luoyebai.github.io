---
title: 手写一个最小 Shell
slug: mini-sh
tags: [Shell, 进程, 系统调用, 从编程开始的学习]
summary: 从一段可下载的 C 程序理解 fork、exec 与 waitpid 的分工，在浏览器里拆解引号和空参数，最后给 Shell 加上内建 pwd。
featured: false
draft: false
archived: false
order: 4
collection: learning
---

# 写一个最小 Shell


--

在 Shell 中连续输入 `pwd`、`cd /tmp`、`pwd`。如果每条命令都交给一个新进程执行，第二次 `pwd` 为什么仍可能显示旧目录？


--

环境：Linux / POSIX，C17 编译器。本课完整程序只支持空白分词、`cd`、`exit` 与前台外部命令。

--

![子进程到 /tmp 了，父进程还在原地等它。](assets/docs/memes/bot-fork.webp "机器人和两个小分身")

----
## 从一个循环开始


--

<!--fig:shell-loop-->


--

```text
读取一行并分词
├── 内建 cd / exit    在父 Shell 中执行
└── 外部命令          fork
    ├── 子进程        execvp 装入程序
    └── 父进程        waitpid 等待结果
```


--

`fork` 创建子进程；`execvp` 替换当前进程映像，成功时不返回；`waitpid` 回收子进程状态。

----
## 获取并运行完整示例


--

下载 [mini_sh.c](/assets/docs/mini-sh/code/mini_sh.c)，在文件所在目录执行：


--

```bash
cc -std=c17 -Wall -Wextra -Wpedantic -g mini_sh.c -o mini_sh
./mini_sh
```


--

看到 `mini$` 后依次输入 `pwd`、`cd /tmp`、`pwd` 和 `exit`。第二次 `pwd` 应显示 `/tmp`。退出后在原来的终端再敲一次 `pwd`，它的目录没有跟着改变。


--

本版把命令名也算入上限，最多接收 64 项。输入 `echo "a b"` 会得到明确的拒绝提示。后面的浏览器实验单独演示引号处理，不会执行系统命令。

----
## 父子进程分别负责什么


--

核心片段，完整错误处理见下载源码：


--

```c
pid_t child = fork();
if (child < 0) { perror("fork"); continue; }
if (child == 0) {
    execvp(args[0], args);
    perror(args[0]);
    _exit(127);
}
int status;
pid_t waited;
do {
    waited = waitpid(child, &status, 0);
} while (waited < 0 && errno == EINTR);
```


--

例如 `ls -l` 会生成 `{"ls", "-l", NULL}`。失败时只有子进程走到 `_exit(127)`。父进程要先检查 `waited` 是否成功，再用 `WIFEXITED` 判断正常退出，最后才用 `WEXITSTATUS` 读退出码。

----
## 为什么 cd 在父 Shell 中执行


--

当前工作目录属于进程。如果子进程执行 `chdir`，父 Shell 的目录不会改变。


--

因此这里的 `cd` 直接调用父进程中的 `chdir`，并检查参数数量和返回值。
`exit` 结束主循环；遇到 EOF 也应正常结束。


--

下载示例使用 `getline` 读取整行，避免固定缓冲区把一条长命令误拆为两次执行；参数过多时拒绝执行。

----
## 完整 Shell 的解析更复杂


--

```text
echo a | cat       → 管道连接两个命令
echo 'a | cat'     → 一个字符串参数
echo a\|cat        → 竖线是参数中的普通字符
```


--

词法分析与语法分析必须保留引号信息；随后按规则展开变量等内容，最后去除引号。
不能先按所有竖线切开，再尝试修补引号。


--

下面的浏览器实验只处理**空白、单双引号和反斜杠**。未加引号的管道符也只当普通字符，不会生成管道。

----
## 交互实验：空字符串也是参数


--

```js run
function tokenize(line) {
  const tokens = [];
  let buf = '', quote = '', started = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote === "'") {
      if (c === "'") quote = ''; else buf += c;
    } else if (c === '\\') {
      if (i + 1 === line.length) return {tokens, error: '末尾转义未完成'};
      const next = line[i + 1];
      if (!quote || ['$', '`', '"', '\\', '\n'].includes(next)) {
        i++;
        if (next !== '\n') { buf += next; started = true; }
      } else { buf += c; started = true; }
    } else if (quote) {
      if (c === quote) quote = ''; else buf += c;
    } else if (c === '"' || c === "'") {
      quote = c; started = true;
    } else if (/\s/.test(c)) {
      if (started) { tokens.push(buf); buf = ''; started = false; }
    } else { buf += c; started = true; }
  }
  if (quote) return {tokens, error: '引号未闭合'};
  if (started) tokens.push(buf);
  return {tokens};
}
const root = demo.root;
root.innerHTML = '<label style="display:grid">输入命令文本<input maxlength="120"></label>' +
  '<div class="demo-controls"></div><output aria-live="polite"></output>';
const input = root.querySelector('input');
const out = root.querySelector('output');
function show() {
  const result = tokenize(input.value);
  out.textContent = result.error ? '无法解析，' + result.error
    : '共 ' + result.tokens.length + ' 项 · ' + JSON.stringify(result.tokens);
}
for (const sample of ['echo "a b" ""', 'echo a\\ b', "echo 'a|b'", 'echo "未闭合']) {
  const button = document.createElement('button');
  button.textContent = sample;
  button.onclick = () => { input.value = sample; show(); };
  root.querySelector('div').append(button);
}
input.oninput = show;
root.querySelector('button').click();
```


--

默认示例得到三项，分别是 `echo`、`a b` 和空字符串。去掉最后一对引号，只剩两项。`started` 记录参数是否开始，哪怕缓冲区仍为空。选最后一个示例，再手动补一个双引号，观察错误如何消失。

----
## 管道需要并发启动两端


--

<!--fig:pipe-fd-->


--

1. 父进程 `pipe(fd)` 创建读端与写端。

--

2. 创建左右两个子进程，分别把写端映射到 stdout、读端映射到 stdin。

--

3. 每个进程关闭不使用的原始描述符；父进程也关闭两端。

--

4. 两个子进程都启动后，父进程才等待它们。


--

如果先等左侧结束再启动右侧，较大的输出可能填满管道而阻塞。
仍有进程持有写端时，读端不会因为某一个写进程退出就自动收到 EOF。

----
## 重定向与作业控制


--

输出文件使用 `open(path, O_WRONLY | O_CREAT | O_TRUNC, 0666)`，权限再由 umask 限制。
检查 `open` 的返回值。若 `fd` 已经是 `STDOUT_FILENO`，无需复制或关闭它。否则先确认 `dup2(fd, STDOUT_FILENO)` 成功，再关闭多余的原始描述符。


--

后台作业不能简单“不等待”：Shell 仍需要通过 `waitpid(..., WNOHANG)` 等方式回收子进程。
完整交互 Shell 还管理进程组、控制终端与信号；Ctrl+C 发给终端的前台进程组。


--

下载程序没有实现这些作业控制语义，不能用它替代日常 Shell。

--

![子进程都下班了，父进程还没来收退出状态。](assets/docs/memes/dev-wait.webp "程序员趴在键盘上睡着了")

----
## 练习与答案


--

**练习**：加入内建 `pwd`，并验证外部命令失败不会结束 Shell。


--

在下载程序的 `pid_t child = fork();` 之前插入下面的分支。这里只支持不带参数的 `pwd`。固定缓冲区用于演示，路径过长时明确报告失败。

```c
if (strcmp(args[0], "pwd") == 0) {
    char cwd[4096];
    if (count != 1) fputs("usage: pwd\n", stderr);
    else if (getcwd(cwd, sizeof cwd)) puts(cwd);
    else perror("pwd");
    continue;
}
```


--

重新编译后，先试 `pwd extra`，应看到自定义的 `usage: pwd`。接着依次输入 `cd /tmp`、`command_that_does_not_exist`、`pwd`。预期先有错误和退出码 127，随后仍能看到 `/tmp`，说明父进程继续接受命令。最后用 `exit` 退出。


--

解析与进程接口详见 [POSIX Shell 命令语言](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html)、[POSIX exec](https://pubs.opengroup.org/onlinepubs/9799919799/functions/exec.html)。
