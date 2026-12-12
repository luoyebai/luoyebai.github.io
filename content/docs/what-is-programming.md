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

- 室外温度依次是 −8、−2、−5 ℃，程序却报出最高温 **0 ℃**。
- 三次都没测到零度，这个 0 是从哪儿来的？


--

先定规则，再让计算机逐条执行，最后用反例检验结果。

--

![全场最高温，颁给没参赛的零度。](assets/docs/memes/bot-idea.webp "机器人灵光一闪")

----
## 先把问题说清楚


--

只测到一次，最高温就是这次的读数。如果一次也没测到呢？


--

| 约定 | 本例的选择 |
|---|---|
| 输入 | 一组可比较的摄氏读数，数量有限 |
| 输出 | 最高温度，单位仍是摄氏度 |
| 空序列 | 返回 `None`，表示尚无读数 |
| 缺测、NaN、无穷大 | 调用方先处理，函数只接收有限实数 |


--

测到 **0 ℃** 和尚未采样是两回事。用 `None` 表示后者，界面就能区分。

----
## 程序由什么组成


--

- **数据**包括温度、传感器名称和时间戳。

--

- 状态记录了读到第几项、目前最高温是多少。

--

- 控制流决定先做什么、何时分支、何时重复。

--

- 接口约定从哪里取数据、把结果交给谁。


--

下一条读数到达时，只要把它和**目前最高温**比一次。

----
## 图灵机在讨论什么


--

- 想象一条分格的纸带，读写头每次读一个符号。
- 根据当前状态和符号，查规则决定写什么、往哪移、进入哪个状态。


--

- 用 `1` 的个数表示自然数。从 `111` 左端开始，遇到 `1` 就右移一格。
- 到第一个空格时写入 `1` 并停下，得到 `1111`，完成**加一**。


--

- **可计算性**关心有没有算法能解决这类问题。

--

- 复杂度考察输入增大时，时间和空间怎么增长。

--

- 工程实现还要考虑机器的限制和运行的可靠性。


--

找最高温有明确的算法。能不能跳过几条读数，再给出答案？

----
## 每读一个数，只做一次判断


--

漏看的一条可能恰好最高。读数非空时，可以这样做。


--

1. 用**第一条读数**作为当前最高温。

--

2. 按顺序读取剩下的每个温度值。

--

3. 新读数更高就替换，否则保留原值。

--

4. 读完全部数据，返回当前最高温。


--

当前值始终是**已读部分的最大值**。这条规则叫循环不变量。


--

- 第一项直接拿来用，n 项共比较 n − 1 次，时间复杂度为 O(n)。
- 除输入外，只需固定数量的变量，额外空间为 O(1)。

----
## 逐步看清初值的影响

两种算法只差一个初值。先猜猜结果，再按“读下一个”核对每一步。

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

- 从 0 ℃ 起步，相当于多放入一条读数，三个负数都赢不了它。
- 从第一条读数起步，最高温依次是 −8、−2、−2 ℃。

----
## 一个完整实现


--

- 把这段 Python 3 程序存为 `maximum.py`。
- `next(it, None)` 取出首项，空输入时得到 `None`。
- 迭代器记得读到了哪儿，循环会从第二项接着读。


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

- 运行 `python3 maximum.py`，应显示 `4 cases passed`。
- 同样的空输入规则也能用 `max(values, default=None)` 实现。

----
## 为什么“跑起来了”还不够


--

- 先查语法，解释器能读懂这段代码吗？

--

- 再查结果，输出符合约定的数值和单位吗？

--

- 换成空列表、全负数或重复值，还能答对吗？

--

- 交给同伴，变量名、接口和报错容易懂吗？


--

- 改成 `best = next(it, 0)`，先猜哪条测试会失败。
- 全负数仍能通过。只有**输入为空**才会用到默认值 0。
- 不同错误要靠不同的测试来发现。

--

![传感器都拔了，怎么还能报出最高温？](assets/docs/memes/dev-offline.webp "程序员发现设备的线没插上")

----
## 练习与参考答案


--

- 返回 `(位置, 最大值)`，位置从 0 开始。
- 并列时选最早的位置，空输入仍返回 `None`。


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

- `enumerate` 同时给出位置和值，`>` 只在更大时更新。
- 换成 `>=`，第二个 8 就会顶替第一个，第一条测试随之失败。


--

下一课 [先从 Python 开始](/docs/python-first/)，试着把条件、循环和函数串起来。


--

查用法可读 [Python 控制流程](https://docs.python.org/3/tutorial/controlflow.html) 和 [max 的参数](https://docs.python.org/3/library/functions.html#max)。
