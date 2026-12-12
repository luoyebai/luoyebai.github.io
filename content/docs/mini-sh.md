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

依次输入 `pwd`、`cd /tmp`、`pwd`。若每条命令都交给新进程，第二次 `pwd` 为什么还会显示旧目录？


--

用 C17 编译器在 Linux 等 POSIX 系统上练习。程序按空白分词，只支持 `cd`、`exit` 和前台外部命令。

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

`fork` 创建子进程后，父子从同一处继续执行，接下来却各有分工。

子进程用 `execvp` 载入新程序，成功后就不再返回。父进程用 `waitpid` 等它退出，取回退出状态。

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

看到 `mini$` 后，逐行输入 `pwd`、`cd /tmp`、`pwd`、`exit`。第二次 `pwd` 应该显示 `/tmp`。

回到原来的 Shell 再敲一次 `pwd`，你会发现它还在原来的目录。


--

这个版本连命令名在内最多接受 **64 项**。试试 `echo "a b"`，你会看到它拒绝了带引号的输入。

稍后我们会在浏览器里单独试一试引号怎么分词，那里不会执行系统命令。

----
## 父子进程分别负责什么


--

看看 `fork` 返回后，父子进程各走哪条分支。完整的错误处理见下载源码。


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

比如运行 `ls -l`，参数数组就是 `{"ls", "-l", NULL}`，末尾的空指针表示参数结束。

- 子进程只有在加载程序失败时才会执行 `_exit(127)`。
- 父进程先检查 `waited`，再用 `WIFEXITED` 确认正常退出，最后用 `WEXITSTATUS` 读退出码。

----
## 为什么 cd 在父 Shell 中执行


--

每个进程都有自己的工作目录。让子进程调用 `chdir`，变的也只有它自己的目录。


--

要让后续命令用上新目录，`cd` 就得在**父 Shell** 中检查参数、调用 `chdir` 并核对返回值。

同样，`exit` 得让父 Shell 跳出主循环。读到文件末尾 EOF 时，循环也会正常结束。


--

`getline` 先读完一整行，避免把长命令拆成两次执行。如果分词后参数太多，就拒绝整行。

----
## 完整 Shell 的解析更复杂


--

```text
echo a | cat       → 管道连接两个命令
echo 'a | cat'     → 一个字符串参数
echo a\|cat        → 竖线是参数中的普通字符
```


--

三条命令里都有竖线，为什么只有第一条用到了管道？后两条里的竖线被引号包住或被转义了。

分词和解析时得先保留引号信息，按规则展开变量等内容后，才能去掉引号。


--

浏览器里的实验只处理**空白、单双引号和反斜杠**。随手输入一条竖线，它也只会当作普通字符。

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

默认示例除了 `echo` 和 `a b`，还有一个**空字符串**。删掉末尾那对引号，输出就从三项变成两项。

读到左引号，`started` 就会记下参数已经开始，哪怕里面一个字也没有。

再选最后一个示例，补上右边的双引号，看看报错会不会消失。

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

如果等左边退出才启动右边，管道写满后就没人读了，左边也会卡住。

右边什么时候能读到 EOF？所有写端都得关掉，管道里剩下的数据也得读完。

----
## 重定向与作业控制


--

用 `open(path, O_WRONLY | O_CREAT | O_TRUNC, 0666)` 打开输出文件。已有文件会被清空，新文件权限还受 umask 限制。

- 先检查 `open` 的返回值。若 `fd` 已是 `STDOUT_FILENO`，直接保留。
- 否则先确认 `dup2(fd, STDOUT_FILENO)` 成功，再关闭原描述符。


--

让作业在后台运行，Shell 仍要回收子进程。用 `waitpid(..., WNOHANG)` 就能查询状态，不必停下来等。

Shell 还管理进程组、控制终端和信号。按 Ctrl+C 时，终端通常给**前台进程组**发中断信号。


--

下载的示例未实现作业控制，只适合练习。

--

![子进程都下班了，父进程还没来收退出状态。](assets/docs/memes/dev-wait.webp "程序员趴在键盘上睡着了")

----
## 练习与答案


--

给 Shell 加上内建 `pwd`，再验证外部命令失败后还能继续输入。


--

在 `pid_t child = fork();` 前插入下面的分支。这里只支持不带参数的 `pwd`，路径长到缓冲区装不下时会报错。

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

1. 重新编译运行，输入 `pwd extra`，应看到 `usage: pwd`。
2. 输入 `cd /tmp`，再输入 `command_that_does_not_exist`。
3. 看到报错和退出码 127 后，再输 `pwd`，应看到 `/tmp`。

外部命令失败了，**父进程仍在接收命令**。现在可以用 `exit` 退出了。


--

延伸阅读 · [POSIX Shell 命令语言](https://pubs.opengroup.org/onlinepubs/9799919799/utilities/V3_chap02.html)、[POSIX exec](https://pubs.opengroup.org/onlinepubs/9799919799/functions/exec.html)
