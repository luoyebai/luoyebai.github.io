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

![要让下一条命令留在 /tmp，哪个进程得切换目录？](assets/docs/brand/linux.png "Linux 吉祥物 Tux")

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
## 敲下 ls -l，谁在列目录，谁在等？

--

Shell 把参数存成 `{"ls", "-l", NULL}`。末尾的空指针表示参数到此结束。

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

1. **子进程**拿到 0，调用 `execvp`。成功后就开始运行 `ls`，只有装载失败才会走到 `_exit(127)`。
2. **父进程**拿到子进程号，用 `waitpid` 等它。遇到 `EINTR` 就再等一次。
3. 等到了，再用 `WIFEXITED` 确认是否正常退出。只有这时才能用 `WEXITSTATUS` 读取退出码。

----
## 子进程去了 /tmp，为什么我还在原地？

--

回到 **Bash**，从 `/tmp` 以外的目录执行这三行。括号里的命令在子 Shell 中运行，下载的最小 Shell 还不支持括号。

```bash
pwd
(cd /tmp && pwd)
pwd
```

--

小 Tux 换到了 `/tmp`。大 Tux 一直留在原目录，所以第一行和最后一行的输出相同。

要让**下一条命令**也在新目录运行，当前 Shell 就得自己执行 `cd`，调用 `chdir` 并检查结果。

![父子进程各自记着自己的工作目录](assets/docs/lessons/tux-fork.webp "大 Tux 留在绿色文件夹，小 Tux 走到黄色文件夹")

--

`exit` 也一样。要退出当前 Shell，就让它结束自己的读取循环。读到文件末尾也能正常结束。

----
## 三条命令都有竖线，哪条用了管道？

--

```text
echo a | cat       → 管道连接两个命令
echo 'a | cat'     → 一个字符串参数
echo a\|cat        → 竖线是参数中的普通字符
```

--

1. 第一条输出 **a**。Shell 把竖线当管道，让 `cat` 读到 `echo` 的输出。
2. 第二条输出 **a | cat**。单引号把里面的内容保留成一个参数。
3. 第三条输出 **a|cat**。反斜杠让竖线变成普通字符。

--

完整的 Shell 处理展开后才去掉引号。下一页只练分词，处理空白、引号和反斜杠，竖线算普通字符。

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
## 写满了，左边等谁来读？

--

<!--fig:pipe-fd-->

--

左边要送一本书，管道只能暂存几页。等左边写完才启动右边，管道写满了就没人读。

--

1. 父进程用 `pipe(fd)` 创建读端和写端。
2. 启动两个子进程，把左边的标准输出接到写端，右边的标准输入接到读端。
3. 子进程关掉多余的描述符，父进程也关闭两端。**两边都启动后**再等它们退出。

--

右边什么时候读到 EOF？管道里的数据要读完，所有写端也得关掉。父进程忘关一份，就可能让右边一直等。

----
## 命令放到后台，谁来收尾？

--

`cmd > out.txt` 会把输出写进文件。调用 `open(path, O_WRONLY | O_CREAT | O_TRUNC, 0666)` 时，已有文件会被清空，新文件权限受 `umask` 限制。

--

先检查 `open` 是否成功。如果 `fd` 已是 `STDOUT_FILENO`，直接保留。否则确认 `dup2(fd, STDOUT_FILENO)` 成功，再关闭 `fd`。

--

`cmd &` 让 Shell 先返回提示符。对这个后台子进程调用 **`waitpid(pid, &status, WNOHANG)`**，会得到什么？

--

| 返回值 | Shell 接下来怎么做 |
|---|---|
| `0` | 还没有可取的状态，稍后再查 |
| 子进程的 PID | 先确认 `WIFEXITED(status)`，正常退出才能读 `WEXITSTATUS(status)` |
| `-1` | 检查 `errno`，查明调用失败的原因 |

--

按 Ctrl+C 时，终端通常给**前台进程组**发中断信号。下载的练习版还没实现作业控制。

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
