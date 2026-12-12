---
title: 从 Python 入手
slug: python-first
tags: [Python, 编程入门, 从编程开始的学习]
summary: 用温度换算器练习 Python 函数、列表复制和异常处理。用几条断言检查数值和空输入，再把函数导入另一个脚本。
featured: false
draft: false
archived: false
order: 2
collection: learning
---

# 用 Python 写一个温度换算器


--

温度计读到 25 °C，显示屏要显示多少 °F？用 Python 3 写一个换算函数，再让程序自己检查答案。


--

先拿两个容易核对的点做测试。0 °C 对应 32 °F，100 °C 对应 212 °F。输入每变 1 °C，输出就变 1.8 °F。

--

![看到 77 度先别慌，看看后面是不是 °F。](assets/docs/memes/dev-hot.webp "程序员被温度计的读数吓到")

----
## 建立独立环境


--

Linux / macOS：


--

```bash
python3 -m venv .venv
source .venv/bin/activate
python --version
```


--

Windows PowerShell（已安装 Python 3）：


--

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe --version
```


--

以下命令中的 `python` 指项目解释器。Windows 上可直接用 `.\.venv\Scripts\python.exe`，无需激活。运行 `python -c "import sys; print(sys.executable)"`，确认路径指向项目的 `.venv`。

----
## 第一个可验证的脚本


--

保存为 `temperature.py`：


--

```python
def celsius_to_fahrenheit(celsius):
    return celsius * 9 / 5 + 32

if __name__ == '__main__':
    assert celsius_to_fahrenheit(0) == 32
    assert celsius_to_fahrenheit(100) == 212
    print(celsius_to_fahrenheit(25))
```


--

运行 `python temperature.py`，预期输出 `77.0`。
Windows 未激活环境时运行 `.\.venv\Scripts\python.exe temperature.py`。

--

把 `+ 32` 临时改成 `+ 30`，再运行一次。第一条断言会在打印结果前抛出 `AssertionError`。改回去再继续。练习时不要加 `-O`，优化模式会跳过 `assert`。

----
## 类型属于对象


--

常见 CPython 实现先把源码编译为字节码，再执行；“逐行直接解释源码”并不准确。
Python 是动态类型语言，名称可以绑定到不同类型的对象。


--

```python
value = 3
value = 'three'
print(type(value))  # <class 'str'>
```


--

类型注解表达意图，普通解释器不会自动把所有注解变成运行时校验。

----
## 名字、别名与复制


--

<!--fig:py-object-->


--

```python
a = [1, 2]
b = a
b.append(3)
assert a == [1, 2, 3]
b = [9]
assert a == [1, 2, 3]
```


--

执行 `append` 时，`a` 和 `b` 指向同一个列表。执行 `b = [9]` 后，只有 `b` 指向新列表。

----
## 复制了一层，为什么原数据还会变？

--

先猜猜最后两行各会打印什么。

--

```python
readings = [[18, 19], [23]]
copy = list(readings)
copy[0].append(20)
copy.append([28])
print(readings)
print(copy)
```

--

原列表变成 `[[18, 19, 20], [23]]`，只有副本多出第三组 `[28]`。`list()` 新建外层列表，里面的两组读数依然共享。

--

这里的读数都是数字。要单独修改每组记录，可以改用 `copy = [group.copy() for group in readings]`，再运行同一段代码。

----
## 条件、循环与函数


--

```python
def positive_values(values):
    result = []
    for value in values:
        if value > 0:
            result.append(value)
    return result

assert positive_values([-2, 0, 3, 5]) == [3, 5]
assert positive_values([]) == []
```


--

用四个空格缩进。先把输入输出约定写清楚，再决定是否改成列表推导式。

----
## 默认参数只在定义时求值


--

```python
def append_value(value, items=None):
    if items is None:
        items = []
    items.append(value)
    return items

assert append_value(1) == [1]
assert append_value(2) == [2]
```


--

把默认值写成 `items=[]` 会让多次调用共享一个列表。
本例传入现有列表时会修改它，应在接口说明中明确这一点。

--

![说好每次给我个空盒子，上次的东西怎么还在？](assets/docs/memes/dev-gift.webp "程序员打开礼物盒")

----
## 从异常追到输入


--

| 异常 | 常见调查方向 |
|---|---|
| `TypeError` | 实际对象类型是否符合操作要求 |
| `ValueError` | 类型可接受，但内容不符合约定 |
| `UnboundLocalError` | 局部名称是否在读取前完成赋值 |
| `ModuleNotFoundError` | 解释器环境、模块名和安装位置 |


--

从异常末行往上读，找出自己写的调用位置。若值意外变成 `None`，检查产生它的函数是否漏写了 `return`。

----
## 模块与入口


--

在 `temperature.py` 旁边新建 `report.py`，把下面两行写进去，再运行 `python report.py`。


--

```python
from temperature import celsius_to_fahrenheit
print(celsius_to_fahrenheit(-40))  # -40.0
```


--

只会看到 `-40.0`，没有 `77.0`。导入时，`temperature.py` 里的 `__name__` 是 `temperature`，入口判断后的演示代码会跳过。函数定义仍然可用。

----
## 处理一行输入中的错误

--

继续在 `report.py` 里调用刚导入的函数。输入来自文本，先把它转为数字。

--

```python
for raw in ["25", "", "零", "-40"]:
    try:
        value = float(raw)
    except ValueError:
        print("无法解析", repr(raw))
        continue
    print(celsius_to_fahrenheit(value))
```

--

依次得到 `77.0`、两行错误提示和 `-40.0`。`repr` 让空字符串也能看见。这里仅处理数字格式错误，让换算逻辑中的异常单独暴露出来。

----
## 数值比较要表达容差


--

```python
import math
from decimal import Decimal
assert math.isclose(0.1 + 0.2, 0.3, rel_tol=1e-9, abs_tol=1e-12)
assert Decimal('0.1') + Decimal('0.2') == Decimal('0.3')
```


--

浮点容差要对应业务单位与规模；接近零时尤其要考虑绝对容差。
Decimal 也有精度上下文，不等于所有计算无限精确。比较值用 `==`，判断单例空值用 `is None`。

----
## 练习与参考


--

给 `temperature.py` 增加批量换算函数。把函数定义放在入口判断前面，测试放在入口判断内。空列表应得到空列表，原数据应保持不变。


--

```python
def convert_all(values):
    return [celsius_to_fahrenheit(x) for x in values]

if __name__ == "__main__":
    samples = [0, 100, -40]
    assert convert_all(samples) == [32.0, 212.0, -40.0]
    assert convert_all([]) == []
    assert samples == [0, 100, -40]
```

--

三条断言分别检查换算结果、空输入和原列表。程序不额外打印信息就能通过。


--

参考：[Python 教程](https://docs.python.org/3/tutorial/)、[venv](https://docs.python.org/3/library/venv.html)、[浮点说明](https://docs.python.org/3/tutorial/floatingpoint.html)。
