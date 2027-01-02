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

采样器明明收到了两条读数，仪表盘算平均值时却崩了。看同一批数据留下的两条记录。

--

```text
batch=17  raw=[-2, -1]
batch=17  average  ZeroDivisionError: division by zero
```

--

在 `sum(values) / len(values)` 这一行打个断点。

**刚收到两条，做除法时还剩几条？**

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

![只留 −2 和 −1 两个数，还能复现这次报错吗？](assets/docs/brand/python.png "Python 标志")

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
## 第三步，哪一段把两条读数变成了零条？

--

把第 17 批单独拿出来查。每往前走一步，找一条能验证猜想的记录。

--

| 猜想 | 在哪儿看 | 什么结果值得追 |
|---|---|---|
| 采样器没收到数据 | 采样器出口 | 原始样本数就是 0 |
| 解析失败了 | 解析器出口 | 收到 2 条，解析出 0 条 |
| 所有样本都被过滤 | 过滤器两端 | 进去 2 条，出来 0 条 |

--

看清**批次号**。拿第 17 批的输入和第 18 批的输出比，很容易查错地方。

----
## 第四步，过滤器该留下哪一条？

--

```text
批次 17    采集    解析    过滤    计算
样本数        2  →   2  →   0  →  除零
```

--

在过滤前停一下，看到 `[-2, -1]`。这台测距仪用负数表示无效。Tux 筛掉两条，杯子就空了。

**空杯子能算平均值吗？** 过滤规则没错。出错的是下一步，程序把 0 当成了除数。

![没有读数和测到零米是两回事](assets/docs/lessons/tux-filter.webp "Tux 用筛子拦住两张标有负号的卡片，下方的杯子空着")

--

再换成 `[0]` 试试。零米是有效读数，应该有 1 条通过过滤，平均值为 0。

----
## 第五步，空列表交给谁处理？


--

把下面的代码存成一份 Python 3 脚本。`average` 只负责算数，没收到数据就抛出 `ValueError`。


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
## 第六步，把第 17 批留下来做回归测试

--

以后有人改了过滤规则，就拿下面四组数据重跑一遍。哪一行没通过，先查它对应的那一步。

--

| 输入 | 屏幕应该显示 | 检查什么 |
|---|---|---|
| `[]` | 暂无数据 | 根本没收到样本 |
| `[-2, -1]` | 暂无数据 | 第 17 批的老问题 |
| `[0]` | 0.0 m | 过滤时保留零 |
| `[2, -1, 4]` | 3.0 m | 只算两条有效读数 |

--

- **旧版本能跑通**，就用失败的输入做判据，二分查找引入问题的提交。
- **加日志后就不出错**，留意日志是否改变了执行顺序。并发程序还要对照线程和时间。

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
