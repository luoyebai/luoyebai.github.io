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

三次测到的气温分别是 −8、−2、−5 ℃。程序报出的最高温却是 **0 ℃**，这个零从哪儿来？


--

我们就从找最高温开始，把手算的步骤写给计算机，再拿几个反例试试。

--

![全场最高温，颁给没参赛的零度。](assets/docs/memes/bot-idea.webp "机器人灵光一闪")

----
## 先把问题说清楚


--

如果只测了一次，那次的读数就是最高温。可要是传感器还没传回数据呢？


--

| 约定 | 本例的选择 |
|---|---|
| 输入 | 一组可比较的摄氏读数，数量有限 |
| 输出 | 最高温度，单位仍是摄氏度 |
| 空序列 | 返回 `None`，表示尚无读数 |
| 缺测、NaN、无穷大 | 调用方先处理，函数只接收有限实数 |


--

用 `None` 表示还没采到数据，界面就不会把它和真正的 **0 ℃** 混在一起。

----
## 程序由什么组成


--

- 数据包括温度、传感器名称和采样时间。

--

- 状态记录了读到第几项、目前最高温是多少。

--

- 控制流决定先做什么、何时分支、何时重复。

--

- 接口约定从哪里取数据、把结果交给谁。


--

下一条读数到了，程序只要把它和**目前最高温**比一次，就知道该不该更新了。

----
## 图灵机在讨论什么


--

想象一条分格的纸带。读写头每次读一个符号，结合当前状态决定写什么、往哪移、进入哪个状态。


--

试着用 `1` 的个数表示自然数。从 `111` 左端出发，每遇到一个 `1` 就向右移一格。

在第一个空格里写下 `1`，然后停下。纸带变成了 `1111`，这就完成了**加一**。


--

从纸带回到编程，先问有没有算法能解决这类问题。这是**可计算性**关心的事。

--

有了算法，还得问输入增大时要多花多少时间和空间，这就涉及复杂度。

--

真要在某台机器上跑，还得看看内存够不够，程序能不能可靠地给出结果。


--

那么，找最高温能不能省点时间，跳过几条读数？

----
## 每读一个数，只做一次判断


--

漏掉的那条偏偏可能最高。只要有读数，就从第一条开始往下比。


--

1. 用**第一条读数**作为当前最高温。

--

2. 按顺序读取剩下的每个温度值。

--

3. 新读数更高就替换，否则保留原值。

--

4. 读完全部数据，返回当前最高温。


--

每读完一项，手里留下的都是**已读部分的最大值**。这就是这个循环的不变量。


--

n 项只需比较 n − 1 次，时间复杂度为 O(n)。额外变量数量固定，空间开销为 O(1)。

----
## 逐步看清初值的影响

两种算法读到的温度完全相同，只有初值不同。先猜猜结果，再按“读下一个”核对。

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

拿 0 ℃ 当初值，相当于让没测到的零也参加了比较。三个负数当然都赢不了它。

从第一条读数起步，最高温依次是 −8、−2、−2 ℃。这回的答案确实来自读数。

----
## 一个完整实现


--

把下面的 Python 3 程序存为 `maximum.py`。注意看第一条读数是怎么取出来的。

`next(it, None)` 取走首项，空输入时返回 `None`。迭代器记住了位置，循环就从第二项接着读。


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

运行 `python3 maximum.py`，应看到 `4 cases passed`。实际使用时，`max(values, default=None)` 也遵守同样的空输入约定。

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

把初值改成 `best = next(it, 0)`，哪条测试会失败？

这次全负数照样通过，只有**输入为空**才会用到默认值 0。两种错误要靠不同的测试才能发现。

--

![传感器都拔了，怎么还能报出最高温？](assets/docs/memes/dev-offline.webp "程序员发现设备的线没插上")

----
## 练习与参考答案


--

试着返回 `(位置, 最大值)`，位置从 0 开始。并列时取最早的位置，空输入仍返回 `None`。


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

`enumerate` 同时给出位置和值。用 `>` 比较，只有更大的值才能替换当前答案。

换成 `>=` 再试试。第二个 8 会顶替第一个，第一条测试就过不去了。


--

下一课 [先从 Python 开始](/docs/python-first/)，试着把条件、循环和函数串起来。


--

查用法可读 [Python 控制流程](https://docs.python.org/3/tutorial/controlflow.html) 和 [max 的参数](https://docs.python.org/3/library/functions.html#max)。
