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

![三个温度都低于零，初始值应该取哪一个？](assets/docs/brand/python.png "Python 标志")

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
## 刚收到 −2 ℃，程序要做什么？

--

早上最高只有 −8 ℃，中午气温回升了。屏幕上的「今天最高温」该怎么更新？

--

1. 从传感器读到 **−2 ℃**，这是新输入。
2. 取出程序记住的**最高温 −8 ℃**，这是它保存的状态。
3. 比较两个数。**−2 比 −8 大**，所以把记住的最高温改成 −2 ℃。
4. 把**新的最高温**显示在屏幕上，等下一次采样。假如下一次读到 −5 ℃，屏幕还要变吗？

--

读数从哪里来、交给谁，是**接口**的约定。什么时候比较、是否更新、要不要再读一次，合起来叫**控制流**。

----
## 只会读写一格纸带，怎么给 3 加 1？

--

Tux 用几个 `1` 表示几。纸带上已经有 `111`。让读写头从最左边出发，每读到一个 `1` 就右移一格。

**遇到第一个空格**，写下 `1`，停。纸带变成 `1111`，正好是 4。

![空格就是落笔的位置](assets/docs/lessons/tux-tape.webp "Tux 把笔对准纸带上连续三个 1 后的第一个空格")

--

图灵机每步只看当前状态和眼前的符号，按规则写入、移动或停机。由此可以分开问两个问题。

--

- **能不能算**？对任意有限长度的这串 `1`，这套规则都能找到末尾并写下答案。这是可计算性问题。
- **要算多久**？表示 3 要经过 3 个 `1`，表示 300 就得经过 300 个。这是复杂度问题。

--

换成找最高温，能不能跳过几条读数？

----
## 三次读数，比较几次就够了？

--

假设温度依次为 −8、−2、−5 ℃。第一条到手时，只有它能当最高温。

--

| 这次读到 | 要做的事 | 手里留下的最高温 |
|---|---|---|
| −8 ℃ | 直接记下 | −8 ℃ |
| −2 ℃ | 比 −8 高，换掉 | −2 ℃ |
| −5 ℃ | 比 −2 低，保留 | −2 ℃ |

--

**读到哪儿，就保留到哪儿的最大值。** 这个始终成立的条件叫循环不变量。漏一条就可能错过最高温。

--

- 有 n 条读数时，只比 n − 1 次，时间复杂度是 O(n)。
- 除了输入，只需记下当前最高温等少数变量，额外空间是 O(1)。

--

如果一开始就记了个 0 ℃，表格最后一列会变成什么？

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
## 没有读数，和读到了零一样吗？

--

把上一页的初值换成 `best = next(it, 0)`。原来的四条测试里，哪一条会失败？

--

```python
assert maximum([]) is None
assert maximum([0]) == 0
```

--

第一行没有数据，约定返回 `None`。第二行有一条数据，最大值就是 **0**。改过的程序却把两种情况都算成了 0。

--

全负数的例子为什么还能通过？因为只要有第一条读数，`next` 就用它，根本用不上那个默认值。

--

把默认值改回 `None`，再跑这两条测试。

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
