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

把 25 °C 换成华氏度是多少？用 Python 3 写个能自测的换算器。


--

- 先验算两个点。0 °C 对应 32 °F，100 °C 对应 212 °F。
- 摄氏温度每升高 1 °C，华氏温度就升高 **1.8 °F**。

--

![看到 77 度先别慌，看看后面是不是 °F。](assets/docs/memes/dev-hot.webp "程序员被温度计的读数吓到")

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

Windows 装好 Python 3 后，在项目目录打开 PowerShell。


--

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe --version
```


--

- 下文的 `python` 指项目解释器。Windows 可直接用 `.\.venv\Scripts\python.exe`。
- 运行 `python -c "import sys; print(sys.executable)"`，核对路径是否指向项目的 `.venv`。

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

- 把 `+ 32` 换成 `+ 30`，第一条断言会抛出 `AssertionError`。
- 程序在打印前就停了。把公式改回去再继续。
- 练习时别加 `-O`，它会跳过 `assert`。

----
## 类型属于对象


--

- 常用的 CPython 会先把源码编译成字节码，再执行字节码。
- Python 用动态类型，同一个名字可以先指向整数，再指向字符串。


--

```python
value = 3
value = 'three'
print(type(value))  # <class 'str'>
```


--

类型注解能告诉读者预期的类型，解释器默认不会据此检查传入的值。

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

- `a` 和 `b` 指向**同一个列表**，`append` 加入的 3 两边都看得见。
- `b = [9]` 只让 `b` 指向新列表，`a` 仍指向原列表。

----
## 复制了一层，为什么原数据还会变？

--

先猜猜，原列表和副本里各有几组读数？哪一组会多出 20？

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

- `list()` 只复制**外层列表**，两边仍共享里面的两组读数。
- 第一组加了 20，原列表也变成 `[[18, 19, 20], [23]]`。
- 新增的第三组 `[28]` 只在副本中出现。

--

- 每组里都是数字，想单独修改，就把每组也复制一份。
- 换成 `copy = [group.copy() for group in readings]`，再跑一次。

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

- 每层缩进四个空格。循环逐个读数，只保留正数。
- 结果保留原顺序，空输入得到空列表。
- 说清这两条规则，再试着改成列表推导式。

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

- 如果写成 `items=[]`，省略参数的调用会共用同一个列表。
- 用 `None` 占位，省略参数时再建新列表。
- 传入现成列表时，函数会**直接修改它**，要写进接口说明。

--

![说好每次给我个空盒子，上次的东西怎么还在？](assets/docs/memes/dev-gift.webp "程序员打开礼物盒")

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

- 从报错最后一行往上读，找到自己写的那行调用。
- 若结果意外变成 `None`，看看函数有没有分支漏写 `return`。

----
## 模块与入口


--

- 在 `temperature.py` 旁新建 `report.py`。
- 写入下面两行，运行 `python report.py`。


--

```python
from temperature import celsius_to_fahrenheit
print(celsius_to_fahrenheit(-40))  # -40.0
```


--

- 只看到 `-40.0`。之前的 `77.0` 去哪儿了？
- 导入 `temperature.py` 时，`__name__` 的值是 `temperature`。
- 函数定义照常执行，**入口里的演示代码**会被跳过。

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

- 先输出 `77.0`，中间报两次格式错误，最后输出 `-40.0`。
- `repr` 给空字符串加上引号，方便看出是哪一项出错。
- 只捕获转数字时的错误，换算函数本身的异常仍会报出来。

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

- 浮点比较要看单位和量级。数值接近零时，尤其要设好**绝对容差**。
- Decimal 适合十进制运算，结果仍受精度设置影响。
- 比较值是否相等用 `==`，判断空值用 `is None`。

----
## 练习与参考


--

- 把批量换算函数写在 `temperature.py` 的入口判断前。
- 在入口判断内加测试。空列表要返回空列表，原数据要保持不变。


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

三条断言依次核对换算结果、空输入和原列表。全部通过时不会多打印一行。


--

延伸阅读 · [Python 教程](https://docs.python.org/3/tutorial/)、[venv](https://docs.python.org/3/library/venv.html)、[浮点说明](https://docs.python.org/3/tutorial/floatingpoint.html)
