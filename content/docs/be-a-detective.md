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

- 仪表盘偶尔在算平均值时崩溃，日志指向一次除法。
- 采样器明明收到了两条数据，**除数怎么会是零**？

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

- 重启或改代码前，先把失败现场留住。


--

- 输入 `[-2, -1]`，界面应该显示“暂无数据”。
- 实际在 `average` 里触发了 `ZeroDivisionError`。
- 同一输入连试三次，**每次都报错**。

--

![重启治好了故障，也送走了唯一的目击证人。](assets/docs/memes/dev-bug.webp "程序员趴在地上找小虫")

----
## 第二步：缩小复现


--

- 在报错处看变量。输入有两项，`values` 却是 `[]`。
- 只留下这个函数和空列表，再跑一次。


--

```python
def average(values):
    return sum(values) / len(values)

print(average([]))  # ZeroDivisionError
```


--

省去数据库、界面和网络仍然报错，先查函数允许什么输入。


--

- 空列表的长度是零，除零的原因找到了。
- 沿调用链往回查，**列表在哪一步变空**？

----
## 第三步：先列假设，再动手


--

| 假设 | 能区分它的检查 |
|---|---|
| 函数没约定如何处理空列表 | 对照接口说明与调用方的处理 |
| 所有样本都被过滤 | 比较过滤前后的样本数 |
| 采样器这一批没收到数据 | 在采样器出口记录批次号和样本数 |


--

- 让同一批样本从采集到计算共用**同一个批次号**。
- 混看两批日志，可能把正常的数量差异当成数据丢失。

----
## 第四步：沿边界找错误


--

跟着第 17 批样本走一遍，每次交接都记下数量。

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

- 并发故障还要记下线程、时间和事件顺序。
- 如果加了日志就不再复现，留意日志对时序的影响。


--

- 这台测距仪用负数表示无效，零米是有效读数。
- 两条负数都该丢弃。漏掉的是**过滤后没有有效样本**的情况。

----
## 第五步：按契约修复


--

- 平均函数只接受非空数值列表，传入空列表就抛出 `ValueError`。
- 把实现和测试一起放进一个 Python 3 文件。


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

空列表若返回 `0`，界面就分不清“没有数据”和“测到零米”。

----
## 接上调用方，复测原始输入

- 把展示函数加在同一文件末尾，先过滤无效读数。
- 还有样本才调用 `average`，否则显示“暂无数据”。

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

- 把 `x >= 0` 换成 `x > 0`，全负数的测试仍能通过。
- 第三条却会失败，它守住了**零米也有效**这个边界。

----
## 第六步：防止问题回来


--

把失败输入留作回归测试，再补上空列表、单个零和正负混合的情况。


--

让接手的人能照着记录复现问题、核对修复结果。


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

- 重启会重建进程和连接，清掉部分缓存，时间也过去了。
- 这次只观察到**重启后恢复**，还判断不了哪项变化起了作用。


--

- 保留进程和输入，只重建连接。
- 对照重连前后的报错和内存趋势。
- 如果重连就能恢复，下一步先查连接状态。


--

- 复习 [Python 异常处理](https://docs.python.org/3/tutorial/errors.html)，明确无效输入如何报错。
- 用 [Git bisect](https://git-scm.com/docs/git-bisect) 在提交历史中定位故障。
