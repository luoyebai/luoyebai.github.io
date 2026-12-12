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

- 依次输入 `pwd`、`cd /tmp`、`pwd`，看看目录是否变化。
- 若每条命令都交给新进程，第二次 `pwd` 为什么还会显示旧目录？


--

- 准备 Linux 或其他 POSIX 环境，以及支持 C17 的编译器。
- 本例按空白分词，只支持 `cd`、`exit` 和前台外部命令。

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

- `fork` 创建子进程，父子从同一处继续执行。
- 子进程用 `execvp` 载入新程序，成功后不会返回。
- 父进程用 `waitpid` 等待子进程并取回退出状态。

----
## 获取并运行完整示例


--

下载 [mini_sh.c](/assets/docs/mini-sh/code/mini_sh.c)，在源码所在目录编译并运行。


--

```bash
cc -std=c17 -Wall -Wextra -Wpedantic -g mini_sh.c -o mini_sh
./mini_sh
```


--

- 看到 `mini$`，逐行输入 `pwd`、`cd /tmp`、`pwd`、`exit`。
- 第二次 `pwd` 应显示 `/tmp`。退出后再敲 `pwd`，原目录没变。


--

- 连命令名在内最多 **64 项**。输入 `echo "a b"` 会因含引号被拒绝。
- 后面的浏览器实验只演示分词，不执行系统命令。

----
## 父子进程分别负责什么


--

先对照 `fork` 的返回值看谁走哪条分支。完整的错误处理见下载源码。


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

- `ls -l` 拆成 `{"ls", "-l", NULL}`，空指针表示参数结束。
- 子进程加载失败时才会执行 `_exit(127)`。
- 父进程先检查 `waited`，再用 `WIFEXITED` 判断退出方式。
- **确认正常退出后**，才能用 `WEXITSTATUS` 读退出码。

----
## 为什么 cd 在父 Shell 中执行


--

每个进程都有自己的工作目录。子进程调用 `chdir`，只会改变自己的目录。


--

- `cd` 在**父 Shell** 中调用 `chdir`，后续命令才能用新目录。
- 调用前检查参数数量，调用后检查返回值。
- `exit` 让主循环结束，读到文件末尾 EOF 也正常退出。


--

- `getline` 一次读完一行，长命令不会被拆成两次执行。
- 读完再分词，参数太多就拒绝整条命令。

----
## 完整 Shell 的解析更复杂


--

```text
echo a | cat       → 管道连接两个命令
echo 'a | cat'     → 一个字符串参数
echo a\|cat        → 竖线是参数中的普通字符
```


--

- 先看竖线有没有被引用或转义。上面只有第一行需要管道。
- 分词和解析时要保留引号信息，按规则展开变量，最后再去掉引号。


--

浏览器实验只处理**空白、单双引号和反斜杠**。竖线即使没有引号也当普通字符。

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

- 默认有三项。除了 `echo`、`a b`，还有一个**空字符串**。
- 删掉末尾的引号就只剩两项。`started` 用来区分空参数和未开始的参数。
- 选最后一个示例，补上双引号，看看报错是否消失。

----
## 管道需要并发启动两端


--

<!--fig:pipe-fd-->


--

1. 父进程调用 `pipe(fd)`，得到读端和写端。

--

2. 启动两个子进程，左边的 stdout 接写端，右边的 stdin 接读端。

--

3. 子进程关掉多余的原始描述符，父进程关闭两端。

--

4. **两端都启动后**，父进程再等待两个子进程退出。


--

- 先等左边退出，管道写满后没人读，左边就会卡住。
- 所有写端都关闭、剩余数据也读完后，读端才会收到 EOF。

----
## 重定向与作业控制


--

- 用 `open(path, O_WRONLY | O_CREAT | O_TRUNC, 0666)` 打开输出文件。
- 已有文件会被清空，新文件的权限还受 umask 限制。
- 检查 `open` 的返回值。若 `fd` 就是 `STDOUT_FILENO`，直接保留。
- 否则等 `dup2(fd, STDOUT_FILENO)` 成功后，再关闭原描述符。


--

- 后台作业也要回收，可用 `waitpid(..., WNOHANG)` 查询。
- Shell 还要管理进程组、控制终端和信号。
- 按 Ctrl+C 时，终端通常会给**前台进程组**发中断信号。


--

下载的示例未实现作业控制，只适合练习。

--

![子进程都下班了，父进程还没来收退出状态。](assets/docs/memes/dev-wait.webp "程序员趴在键盘上睡着了")

----
## 练习与答案


--

给 Shell 加上内建 `pwd`，再验证外部命令失败后还能继续输入。


--

- 在 `pid_t child = fork();` 之前插入下面的分支。
- 这里只接受不带参数的 `pwd`。路径长到缓冲区装不下时，要报错。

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

1. 重新编译运行，试试 `pwd extra`，应看到 `usage: pwd`。
2. 输入 `cd /tmp`，再输入 `command_that_does_not_exist`。
3. 报错并显示退出码 127 后，再输 `pwd`，应看到 `/tmp`。
4. 这说明**父进程仍在接收命令**。最后用 `exit` 退出。


--

延伸阅读 · [POSIX Shell 命令语言](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html)、[POSIX exec](https://pubs.opengroup.org/onlinepubs/9799919799/functions/exec.html)
