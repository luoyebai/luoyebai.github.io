---
title: 像侦探一样排查问题
slug: be-a-detective
tags: [学习方法, 从编程开始的学习]
summary: 沿一条空列表报错追踪数据，分辨“没有采样”和“全部被过滤”，补上调用方的处理逻辑与回归测试。
featured: false
draft: false
archived: false
order: 6
collection: learning
origin: "https://github.com/luoyebai/doc_html/blob/HEAD/从编程开始的学习/关于学习编程的思考/像侦探一样地/main.md"
---

# 像侦探一样排查问题


--

仪表盘偶尔在算平均值时崩溃。采样器明明收到了两条数据，日志里却报了**除零错误**，怎么回事？

--

![两条数据进了门，除数怎么成了零？](assets/docs/memes/cat-detective.webp "侦探猫用放大镜找虫子")

----
## 第一步：保留现场


--

- 保存原始输入和完整报错，记下时间与版本。

--

- 对照预期结果，写清实际看到了什么。

--

- 统计复现次数，看看是否只在特定环境出错。

--

重启也许能让程序恢复正常，却可能抹掉唯一的线索。先把这些记录留下来。


--

这次输入 `[-2, -1]`，界面本应显示“暂无数据”。连试三次，`average` 都抛出了 `ZeroDivisionError`。

--

![重启治好了故障，也送走了唯一的目击证人。](assets/docs/memes/dev-bug.webp "程序员趴在地上找小虫")

----
## 第二步：缩小复现


--

在报错处停下来，发现 `values` 竟然是 `[]`。把这个空列表单独传给平均函数试试。


--

```python
def average(values):
    return sum(values) / len(values)

print(average([]))  # ZeroDivisionError
```


--

去掉数据库、界面和网络，报错依旧。看来只用这几行就能复现故障。


--

空列表长度为零，除零就说得通了。沿着调用链往回看，**列表是在哪一步变空的**？

----
## 第三步：先列假设，再动手


--

| 假设 | 能区分它的检查 |
|---|---|
| 函数没约定如何处理空列表 | 对照接口说明与调用方的处理 |
| 所有样本都被过滤 | 比较过滤前后的样本数 |
| 采样器这一批没收到数据 | 在采样器出口记录批次号和样本数 |


--

从采集到计算，都用**同一个批次号**跟踪样本。把两批日志混在一起看，很容易误以为数据丢了。

----
## 第四步：沿边界找错误


--

拿第 17 批样本试试。每次交接都数一遍，看看数量从哪里开始变化。

```text
批次 17    采集    解析    过滤    计算
样本数        2  →   2  →   0  →  除零
```


--

- 先看数据结构和数量，少打无关日志。

--

- 在过滤前后设断点，对照变量的值。

--

- 旧版正常时，用二分法找出首次出错的提交。

--

排查并发故障时，记下线程、时间和事件顺序。加了日志反而不出错，也可能是日志改变了时序。


--

这台测距仪用负数表示无效，零米则是有效读数。两条负数都该滤掉。

过滤做对了，但程序没考虑到**过滤后一个样本也不剩**时该怎么办。

----
## 第五步：按契约修复


--

把函数和测试写在同一份 Python 3 脚本里。平均函数只接受非空数值列表，传入空列表就抛出 `ValueError`。


--

```python
def average(values):
    if not values:
        raise ValueError('average requires non-empty input')
    return sum(values) / len(values)

assert average([2, 4, 6]) == 4
assert average([-3]) == -3
try:
    average([])
except ValueError as error:
    assert 'non-empty' in str(error)
else:
    raise AssertionError('empty input must fail')
```


--

为什么不直接返回 `0`？那样一来，界面就分不清“尚无数据”和“测到零米”了。

----
## 接上调用方，复测原始输入

在文件末尾加上展示函数。过滤后还有读数才调用 `average`，否则直接显示“暂无数据”。

--

```python
def display_distance(raw):
    valid = [x for x in raw if x >= 0]
    if not valid:
        return "暂无数据"
    return f"{average(valid):.1f} m"

assert display_distance([]) == "暂无数据"
assert display_distance([-2, -1]) == "暂无数据"
assert display_distance([0]) == "0.0 m"
assert display_distance([2, -1, 4]) == "3.0 m"
```

--

试把 `x >= 0` 改成 `x > 0`。全负数的测试照样通过，第三条却会提醒你，**零米也是有效读数**。

----
## 第六步：防止问题回来


--

把出过错的输入留作回归测试，再试试空列表、单个零和正负混合的情况。


--

如果同伴明天接手这段代码，能照着你的记录复现问题、验证修复吗？


--

```text
触发：过滤后无有效样本。
根因：调用方没有处理空序列，计算函数也未检查。
修复：计算函数显式拒绝空序列，界面显示“暂无数据”。
验证：空、单个、正负混合样本，以及过滤后的调用链。
```

----
## 练习与答案


--

重启一次，故障消失了。能据此认定程序有内存泄漏吗？


--

重启时，进程、连接和部分缓存一起变了。只凭这一次恢复，还判断不了哪项变化起了作用。


--

不妨保留进程，用相同的输入只重建连接，再比较重连前后的报错和内存趋势。

如果单靠重连就能恢复，下一步更值得查的是连接状态。


--

处理无效输入可参考 [Python 异常处理](https://docs.python.org/3/tutorial/errors.html)，找出引入故障的提交可用 [Git bisect](https://git-scm.com/docs/git-bisect)。
