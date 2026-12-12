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

仪表盘偶尔在计算平均值时崩溃。日志指向除法，但采样器明明收到了两条数据。这两条数据去了哪里？

--

![两条数据进了门，除数怎么成了零？](assets/docs/memes/cat-detective.webp "侦探猫用放大镜找虫子")

----
## 第一步：保留现场


--

- 保存输入、完整报错、日志中的时间与版本。

--

- 记录预期结果和实际结果。

--

- 区分稳定复现、偶发、仅特定环境发生。

--

- 先保留失败证据，再尝试修改。


--

本例中，输入 `[-2, -1]` 后界面应显示“暂无数据”，实际却在 `average` 里触发 `ZeroDivisionError`。重复三次都得到相同结果。

--

![重启治好了故障，也送走了唯一的目击证人。](assets/docs/memes/dev-bug.webp "程序员趴在地上找小虫")

----
## 第二步：缩小复现


--

先在失败点检查局部变量。原始输入有两项，传给平均函数的 `values` 却是 `[]`。把它单独取出来跑一次。


--

```python
def average(values):
    return sum(values) / len(values)

print(average([]))  # ZeroDivisionError
```


--

删除数据库、界面和网络之后仍会失败，调查就应先聚焦输入契约与空列表处理。


--

这一步解释了为什么除以零。要解释列表怎么变空，还需要回到原来的调用链。

----
## 第三步：先列假设，再动手


--

| 假设 | 能区分它的检查 |
|---|---|
| 空输入没有定义 | 检查接口说明和调用方 |
| 过滤后恰好为空 | 记录过滤前后元素数量 |
| 数据源暂时无数据 | 在采样器出口记录数量和批次号 |


--

给同一批样本附上相同的批次号。否则把上一批的采样日志和下一批的计算日志拼起来，也会看见一次虚假的“丢失”。

----
## 第四步：沿边界找错误


--

从采集到展示，在每次交接时记录样本数。下图是这批数据的示例记录。

```text
批次 17    采集    解析    过滤    计算
样本数        2  →   2  →   0  →  除零
```


--

- 打印结构与数量，而不是无差别输出全部数据。

--

- 用断点观察失败前的变量值。

--

- 如果旧版本正常，用版本二分缩小引入范围。

--

- 并发问题记录线程、事件顺序与时间；加日志本身也可能改变时序。


--

回看过滤条件。这里测量距离，采样器用负数表示无效，零是有效读数。两条负数都应丢弃。真正缺失的是“没有有效样本”这条处理路径。

----
## 第五步：按契约修复


--

约定平均函数只接收非空数值列表。直接调用它时，空列表触发明确的 `ValueError`。把下面的实现与测试放在同一个 Python 3 文件里。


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

返回 `0` 会让“没有数据”和“测得零距离”无法区分。

----
## 接上调用方，复测原始输入

在同一文件末尾加上展示函数。只有过滤后仍有数据，才调用上一页的 `average`。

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

试把 `x >= 0` 改成 `x > 0`。原始故障用例仍能通过，第三条测试却会报错。它保护的正是“零米也有效”这个边界。

----
## 第六步：防止问题回来


--

把最小失败输入加入测试，再检查相邻边界。


--

写修复记录时，留下触发条件、根因、改动和复测方式。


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

“重启后恢复正常”证明了什么？


--

重启同时改变了进程状态、连接、缓存和时间。仅凭一次恢复，无法断定发生了内存泄漏。


--

例如复用同一组输入，分别观察重连前后的错误与内存趋势。只重建连接就能恢复，会增强“连接状态异常”的假设。


--

可继续阅读 [Python 异常处理](https://docs.python.org/3/tutorial/errors.html) 和 [Git bisect](https://git-scm.com/docs/git-bisect)。
