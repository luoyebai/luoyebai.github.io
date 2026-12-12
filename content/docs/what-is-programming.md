---
title: 编程概述
slug: what-is-programming
tags: [编程入门, 图灵机, 从编程开始的学习]
summary: 从一组全为负数的温度开始，逐项追踪最大值，用 Python 写出算法，再处理空输入和并列第一。
featured: false
draft: false
archived: false
order: 1
collection: learning
origin: "https://github.com/luoyebai/doc_html/blob/HEAD/从编程开始的学习/简单又轻松的编程/编程概述/main.md"
---

# 什么是编程


--

室外温度依次是 −8、−2、−5 ℃。一段程序却报出最高温度 0 ℃。它为什么会选中一个从未测到的值？


--

这节课只解决一个问题。先把“最高温度”说清楚，再让计算机逐条执行规则，最后用反例检查每一步。

--

![全场最高温，颁给没参赛的零度。](assets/docs/memes/bot-idea.webp "机器人灵光一闪")

----
## 先把问题说清楚


--

传感器可能只上报一次，也可能一条读数都没有。这两种情况各该显示什么？


--

| 约定 | 本例的选择 |
|---|---|
| 输入 | 有限个可比较的温度值，单位为摄氏度 |
| 输出 | 最大值，仍使用摄氏度 |
| 空序列 | 返回 `None`，不假装最大值为 0 |
| 缺测值、NaN、无穷大 | 调用方在计算前识别并处理，函数只接受有限实数 |


--

0 ℃ 是有效读数。用 `None` 表示没有数据，界面就能区分“零度”和“尚未采样”。

----
## 程序由什么组成


--

- **数据**：温度列表、名字、时间戳。

--

- **状态**：当前读到哪里、目前找到的最大值。

--

- **控制流**：顺序执行、条件分支、重复循环。

--

- **接口**：输入从哪里来，结果交给谁。


--

这道题里，数据是温度，状态是“目前最高温度”。当下一条读数到达时，程序只须比较这两个值。

----
## 图灵机在讨论什么


--

图灵机把计算简化为读写纸带。每次读一个符号，由当前状态和规则决定写什么、向哪移动、下一步进入什么状态。


--

例如把纸带上的 `111` 变成 `1111`。每遇到一个 `1` 就向右移动一格，遇到第一个空格时写入 `1` 并停止。这是用一串符号表示自然数，再加一。


--

- **可计算性**：有没有算法能解决这一类问题？

--

- **复杂度**：输入变大后，时间与空间如何增长？

--

- **工程实现**：在当前机器和限制下，如何做得可靠？


--

回到温度问题，找出最大值有明确算法。接下来要问，必须看完每条数据吗？

----
## 每读一个数，只做一次判断


--

只要还有一条没读，就无法排除它恰好最高的可能。非空时按下面的顺序处理。


--

1. 把第一个值当作当前最大值。

--

2. 依次读取后续值。

--

3. 如果新值更大，就更新最大值。

--

4. 读完后返回结果。


--

循环中的不变量：当前最大值始终等于**已读部分**的最大值。


--

第一项直接作为初值。读完 n 项共比较 n − 1 次，时间复杂度为 O(n)。除输入外，只需要固定数量的变量，额外空间为 O(1)。

----
## 逐步看清初值的影响

先预测两列结果，再按“读下一个”。两种算法读取完全相同的温度，区别只在初值。

```js run
const values = [-8, -2, -5];
const box = demo.root;
box.innerHTML = '<div class="demo-controls"><button>读下一个</button><button>从头开始</button></div>' +
  '<output aria-live="polite"></output><div style="margin-top:10px"></div>';
const [next, reset] = box.querySelectorAll('button');
const out = box.querySelector('output');
const trace = box.lastElementChild;
let count = 0, seeded = 0, best = null;
function paint() {
  const seen = values.slice(0, count);
  out.textContent = count ? '已经读到 ' + seen.join('、') + ' ℃' : '尚无读数';
  trace.innerHTML = '<table><tr><th>初值</th><th>当前最高温</th></tr>' +
    '<tr><td>0 ℃</td><td>' + seeded + ' ℃</td></tr>' +
    '<tr><td>首条读数</td><td>' + (best === null ? '等待采样' : best + ' ℃') + '</td></tr></table>';
  next.disabled = count === values.length;
}
next.onclick = () => {
  const value = values[count++];
  if (value > seeded) seeded = value;
  if (best === null || value > best) best = value;
  paint();
};
reset.onclick = () => { count = seeded = 0; best = null; paint(); next.focus(); };
paint();
```

--

第一种规则让 0 ℃ 也参加了比较。−8、−2、−5 都不能替换 0，只有用真实读数起步的做法得到 −2 ℃。

----
## 一个完整实现


--

把下面的 Python 3 程序保存为 `maximum.py`。`next(it, None)` 取走第一个值，空输入会得到 `None`。循环接着从第二个值读起。


--

```python
def maximum(values):
    it = iter(values)
    best = next(it, None)
    if best is None:
        return None
    for value in it:
        if value > best:
            best = value
    return best

assert maximum([18, 25, 21]) == 25
assert maximum([-8, -2, -5]) == -2
assert maximum([7]) == 7
assert maximum([]) is None
print('4 cases passed')
```


--

在终端运行 `python3 maximum.py`，预期显示 `4 cases passed`。需要相同空输入约定时，可以直接写 `max(values, default=None)`。

----
## 为什么“跑起来了”还不够


--

- 语法正确：解释器能够解析。

--

- 行为正确：结果符合输入输出约定。

--

- 边界正确：空输入、负数、重复值不会破坏约定。

--

- 可维护：别人能理解变量、接口与错误信息。


--

把初始化改成 `best = next(it, 0)`，预测哪条测试会失败。这次全负数仍能通过，只有空输入会被误报为 0 ℃。这说明测试要针对不同的错误分别设计。

--

![传感器都拔了，怎么还能报出最高温？](assets/docs/memes/dev-offline.webp "程序员发现设备的线没插上")

----
## 练习与参考答案


--

把返回值改为 `(位置, 最大值)`，位置从 0 开始。并列时取最早的位置，空输入仍返回 `None`。


--

```python
def first_max(values):
    answer = None
    for index, value in enumerate(values):
        if answer is None or value > answer[1]:
            answer = (index, value)
    return answer

assert first_max([3, 8, 8]) == (1, 8)
assert first_max([-3]) == (0, -3)
assert first_max([]) is None
```


--

`enumerate` 同时给出位置和值。把 `>` 换成 `>=` 试一次，第二个 8 就会顶替第一个 8，第一条测试会指出这个错误。


--

下一步：[先从 Python 开始](/docs/python-first/)，把条件、循环和函数串起来。


--

参考资料包括 [Python 控制流程](https://docs.python.org/3/tutorial/controlflow.html) 和 [max 的参数](https://docs.python.org/3/library/functions.html#max)。
