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

温度计上写着 25 °C，换成华氏度是多少？我们用 Python 3 写个能自测的换算器。


--

先拿两个熟悉的读数验算。0 °C 对应 32 °F，100 °C 对应 212 °F。

相差 100 摄氏度，换算后相差 180 华氏度。所以每升高 1 °C，就升高 **1.8 °F**。

--

![把 77 °F 换算成摄氏度，再反过来算一次。](assets/docs/brand/python.png "Python 标志")

----
## 建立独立环境


--

在 Linux 或 macOS 上，进入项目目录，创建并激活虚拟环境。


--

```bash
python3 -m venv .venv
source .venv/bin/activate
python --version
```


--

Windows 装好 Python 3 后，用 PowerShell 进入项目目录。


--

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe --version
```


--

下文的 `python` 都指项目解释器。Windows 不激活环境也能直接用 `.\.venv\Scripts\python.exe`。

不确定用的是哪个解释器？运行 `python -c "import sys; print(sys.executable)"`，看看路径是否指向项目的 `.venv`。

----
## 第一个可验证的脚本


--

把换算函数和两条测试一起存为 `temperature.py`。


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

- 运行 `python temperature.py`，预期输出 `77.0`。
- Windows 未激活环境时，运行 `.\.venv\Scripts\python.exe temperature.py`。

--

试把 `+ 32` 改成 `+ 30`。还没等程序打印结果，第一条断言就会抛出 `AssertionError`。

把公式改回来再继续。练习时别加 `-O`，否则解释器会跳过 `assert`。

----
## 刚存了数字，还能拿它存文字吗？

--

把 `value` 当成一张标签。第一行把标签贴在整数 3 上，第二行又把它贴到了字符串 `'three'` 上。

--

```python
value = 3
value = 'three'
print(type(value))  # <class 'str'>
```

--

- `type(value)` 查的是标签**现在指向的对象**，所以得到 `str`。原来的整数 3 没被改成文字。
- 这种做法叫动态类型。写下类型注解能说明预期，解释器默认不会替你拦住类型不符的值。

--

常用的 CPython 会把这段源码编译成字节码，再执行它。

----
## b 变了，a 一定会跟着变吗？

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

1. `b = a` 让两个名字指向**同一份列表**。
2. `b.append(3)` 改了这份列表。用 `a` 去读，也能看到 3。
3. `b = [9]` 只给 `b` 换了对象。`a` 还指着原来的 `[1, 2, 3]`。

----
## 拷贝了一份，为什么原来的读数也变了？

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

`list(readings)` 只复制外层列表。波奇往 `copy[0]` 里放了个 20，打开 `readings[0]` 也能看到它。两个标签指向**同一个盒子**。

`copy.append([28])` 则在副本里加了一个新盒子。原来仍是两组，副本有三组。这叫**浅拷贝**。

![两个标签共用第一组读数](assets/docs/lessons/bocchi-shared.webp "波奇把 20 放进一个同时挂着蓝色和粉色标签的盒子")

--

每组只装数字。想让两边互不影响，把第二行换成 `copy = [group.copy() for group in readings]` 再跑一次。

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

顺着每层四个空格的缩进看，循环会逐项检查，只把正数放进新列表，原有顺序不变。

如果输入为空，循环一次也不执行，结果就是空列表。你能用列表推导式写出相同的行为吗？

----
## 第二次调用，为什么还记得上一次的 1？

--

```python
def append_value(value, items=None):
    if items is None:
        items = []
    items.append(value)
    return items
```

--

| 默认参数 | 第一次打印 `append_value(1)` | 再打印 `append_value(2)` |
|---|---|---|
| `items=[]` | `[1]` | `[1, 2]` |
| `items=None`，在函数里新建 | `[1]` | `[2]` |

--

默认值在**定义函数时**求值。写成 `items=[]`，两次省略参数就会用同一个列表。

--

如果主动传入一个现成列表，上面的函数会直接修改它。

----
## 从异常追到输入


--

| 异常 | 常见调查方向 |
|---|---|
| `TypeError` | 操作是否支持这个类型？比如数字加字符串 |
| `ValueError` | 类型合适，内容能用吗？比如把空串转成数字 |
| `UnboundLocalError` | 走到这个分支时，局部变量赋过值吗？ |
| `ModuleNotFoundError` | 模块名拼对了吗？当前环境装了这个包吗？ |


--

从报错末行往上读，找到自己的那次调用。若结果意外变成 `None`，看看哪个分支漏写了 `return`。

----
## 模块与入口


--

在 `temperature.py` 旁新建 `report.py`，写入下面两行，再运行 `python report.py`。


--

```python
from temperature import celsius_to_fahrenheit
print(celsius_to_fahrenheit(-40))  # -40.0
```


--

这次只打印了 `-40.0`。之前的 `77.0` 怎么没跟着出现？

导入 `temperature.py` 时，`__name__` 的值是 `temperature`。函数仍然可用，但**入口里的演示代码**被跳过了。

----
## 处理一行输入中的错误

--

在 `report.py` 里保留导入语句，把原来的打印语句换成下面的循环。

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

你会先看到 `77.0`，接着是两行格式错误，最后是 `-40.0`。有了 `repr`，连空字符串也看得清。

这里只捕获文本转数字时的错误。换算函数本身出了问题，仍能看到原来的报错。

----
## 0.1 加 0.2，为什么和 0.3 不相等？

--

用常见的二进制浮点数算，`0.1 + 0.2` 得到 `0.30000000000000004`。末尾这点差距要不要紧，取决于你在算什么。

--

```python
import math
from decimal import Decimal
assert math.isclose(0.1 + 0.2, 0.3, rel_tol=1e-9, abs_tol=1e-12)
assert Decimal('0.1') + Decimal('0.2') == Decimal('0.3')
```

--

- 比较**两次测量**，先定好允许差多少。读数接近零时，给 `abs_tol` 一个和读数单位相同的绝对容差。
- 想**按十进制算**，直接把字符串交给 `Decimal`。先转成浮点数，误差就已经带进来了。
- 判断**有没有读数**用 `is None`，比较两个数的值是否相等用 `==`。读数为 0 和没读到是两回事。

----
## 练习与参考


--

试着给 `temperature.py` 加个批量换算函数。把函数定义放在入口判断前，测试写在判断内。

换算时记得保留原始读数。传入空列表时，结果也应该是空列表。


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

三条断言分别检查换算结果、空输入和原列表。都通过时，程序不会多打印一行。


--

延伸阅读 · [Python 教程](https://docs.python.org/3/tutorial/)、[venv](https://docs.python.org/3/library/venv.html)、[浮点说明](https://docs.python.org/3/tutorial/floatingpoint.html)
