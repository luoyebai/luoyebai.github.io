"""UI regression tests in a memory-only workspace. Run on Windows with Edge."""
import json
import socket
import threading
import time
from urllib.parse import urlsplit

import admin
from cdp import Browser, setup_stdout


ARTICLE = ("# 开始\n\n机器人 🤖\n\n~~~python\n# 代码注释\n~~~\n\n"
           + "~~~js run\ndemo.log(42)\n~~~\n\n"
           + "正文\n\n" * 35 + "## 测试目标\n\n### 最后一段\n")
POST = dict(title="测试稿", slug="fixture", draft=True, mtime=1720000000, tags=[])
LAB = dict(title="实验室", slug="lab", mtime=1700000000, tags=[], experiments=[
    dict(title="控制", group="运动", summary="预览曲线", href="/posts/control/#test")])


class Fixture(admin.Handler):
    def api_state(self):
        return dict(ok=True, root="fixture", site={"title": "测试站点"},
                    hero=self.server.hero, configRevision=str(self.server.revision),
                    docCollections=self.server.collections,
                    images=[dict(path="assets/bg/bocchi.webp", name="插画", group="图片库")],
                    docs=dict(post=[POST], doc=[], project=[], page=[LAB]), labels=admin.KIND_LABEL)

    def api_doc(self, query):
        if query.get("slug") == ["lab"]:
            return self.json_out(dict(ok=True, front=LAB, body="## 实验", revision="lab", slug="lab"))
        self.json_out(dict(ok=True, front=POST, body=ARTICLE, revision="fixture", slug=POST["slug"]))

    def route_post(self):
        if self.path == "/api/site":
            data = self.read_body()
            if data["revision"] != str(self.server.revision):
                return self.fail("Stale revision", 409)
            self.server.settings = data
            self.server.hero = data.get("hero", self.server.hero)
            for item in self.server.collections:
                if item["id"] in data.get("collectionDescriptions", {}):
                    item["description"] = data["collectionDescriptions"][item["id"]]
            self.server.revision += 1
            return self.json_out(dict(ok=True, revision=str(self.server.revision)))
        if self.path == "/api/upload":
            assert self.read_body()["target"] == "image"
            return self.json_out(dict(ok=True, path="assets/bg/dusk.webp"))
        if self.path == "/api/save":
            data = self.read_body()
            self.server.saved = data
            return self.json_out(dict(ok=True, slug="lab" if data["kind"] == "page" else "fixture", revision="v2",
                                      front=data["front"], path="fixture.md"))
        if urlsplit(self.path).path not in ("/api/editor/parse", "/api/preview"):
            return self.fail("Fixture is read-only", 405)
        return super().route_post()


def check(browser, server):
    ev = browser.evaluate

    def wait_for(predicate):
        deadline = time.monotonic() + 6
        while not ev(f"Boolean({predicate})"):
            if time.monotonic() > deadline:
                raise AssertionError(predicate)
            time.sleep(.05)

    def click(selector):
        ev(f"document.querySelector({json.dumps(selector)}).click()")

    def resize(width):
        browser.call("Emulation.setDeviceMetricsOverride", dict(
            width=width, height=780, deviceScaleFactor=1, mobile=width <= 860))
        assert ev("document.documentElement.scrollWidth <= innerWidth")
        assert ev("document.querySelector('.topbar').scrollWidth <= innerWidth")

    wait_for("document.querySelector('#recentList button')")
    click("[data-act=site]")
    assert ev("heroIllustrationX.disabled && heroIllustrationX.value === '60'")
    assert not ev("!!siteForm.querySelector('[data-collection-description]')"), "Legacy backend hides unsupported fields"
    server.collections = [dict(id="cpp", title="C++", description="旧文 </textarea><span id=bad>"),
                          dict(id="linux", title="Linux", description="无需更改")]
    click("[data-act=pick-illustration]")
    click("#imgGrid .img-item")
    click("#imgPreviewUse")
    wait_for("imgModal.hidden && !heroIllustrationPreview.hidden && heroIllustrationPreview.naturalWidth")
    assert ev("heroIllustration.value === 'assets/bg/bocchi.webp' && !heroIllustrationX.disabled")
    ev("heroIllustrationX.value = '0'; heroIllustrationX.dispatchEvent(new Event('input', {bubbles:true}))")
    assert ev("heroIllustrationPreview.style.objectPosition === '0% 38%' && heroFocusValue.value === '0%'")
    resize(390)
    assert ev("siteForm.scrollWidth <= siteForm.clientWidth")
    click("[data-act=save-site]")
    wait_for("siteModal.hidden && loading.hidden")
    assert server.hero["illustration"] == "assets/bg/bocchi.webp" and server.hero["illustrationX"] == 0
    assert server.hero["primaryCta"]["href"] == "/posts/"
    click("[data-act=site]")
    assert ev("heroIllustrationX.value === '0'")
    click("[data-act=pick-illustration]")
    ev("""const upload = new DataTransfer();
          upload.items.add(new File(['fixture'], 'test.webp', {type:'image/webp'}));
          imgFile.files = upload.files; imgFile.dispatchEvent(new Event('change'));""")
    wait_for("imgModal.hidden && heroIllustration.value === 'assets/bg/dusk.webp'")
    assert server.revision == 1, "Selecting or uploading must not auto-save site settings"
    click("#heroIllustrationClear")
    assert ev("heroIllustrationX.disabled && heroIllustrationPreview.hidden && !heroIllustrationHint.hidden")
    click("[data-act=save-site]")
    wait_for("siteModal.hidden && loading.hidden")
    assert server.hero["illustration"] == "" and server.revision == 2
    assert "collectionDescriptions" not in server.settings
    click("[data-act=site]")
    field = "siteForm.querySelector('[data-collection-description=cpp]')"
    assert ev(f"{field}.value") == server.collections[0]["description"]
    assert ev("!document.getElementById('bad') && siteForm.scrollWidth <= siteForm.clientWidth")
    ev(f"{field}.value='  新内容  '; {field}.dispatchEvent(new Event('input', {{bubbles:true}}))")
    click("[data-act=save-site]")
    wait_for("siteModal.hidden && loading.hidden")
    assert server.settings == {"revision": "2", "collectionDescriptions": {"cpp": "新内容"}}
    assert server.collections[1]["description"] == "无需更改"
    print("PASS: collection descriptions, compatibility, escaped values and partial save")
    resize(1280)
    print("PASS: illustration picker, crop, upload, explicit save, revision and clear")

    click(".create-grid [data-act=new-post]")
    wait_for("document.querySelector('.rich-prose p') && editorLoading.hidden")
    assert ev("document.activeElement === editingTitle && dirty.hidden && meta.hidden")
    assert ev("!editingTitle.value && !body.value")
    browser.call("Input.insertText", dict(text="标题第一行\n标题第二行"))
    assert ev("editingTitle.value === '标题第一行 标题第二行'")
    ev("editingTitle.dispatchEvent(new KeyboardEvent('keydown', {key:'Enter', bubbles:true, isComposing:true}))")
    assert ev("document.activeElement === editingTitle")
    browser.call("Input.dispatchKeyEvent", dict(type="keyDown", key="Enter", code="Enter"))
    browser.call("Input.dispatchKeyEvent", dict(type="keyUp", key="Enter", code="Enter"))
    wait_for("document.activeElement.classList.contains('rich-prose')")
    browser.call("Input.insertText", dict(text="这段内容只在内存中保存。"))
    wait_for("body.value.includes('这段内容')")
    click("[data-act=toggle-meta]")
    assert ev("!meta.hidden && meta.querySelector('[data-key=title]').value === editingTitle.value")
    assert ev("!meta.querySelector('[data-key=title]').clientWidth")
    for width in (320, 390, 700, 701, 861, 1200, 1360):
        resize(width)
        left = ev("document.querySelector('.rich-prose').getBoundingClientRect().left")
        assert left - ev("richPane.getBoundingClientRect().left") >= (32 if width <= 700 else 52)
        assert left == ev("editingTitle.getBoundingClientRect().left")
        wait_for("richPane.scrollWidth <= richPane.clientWidth && meta.scrollWidth <= meta.clientWidth")
    click("[data-editor-mode=source]")
    assert ev("meta.querySelector('[data-key=title]').clientWidth > 0")
    ev("""const field = meta.querySelector('[data-key=title]');
          field.value = '从源码模式修改标题'; field.dispatchEvent(new Event('input', {bubbles:true}))""")
    click("[data-editor-mode=edit]")
    assert ev("editingTitle.value === '从源码模式修改标题'")
    ev("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))")
    assert ev("meta.hidden")
    click("[data-act=save]")
    wait_for("dirty.hidden && loading.hidden")
    assert server.saved["front"]["title"] == "从源码模式修改标题"
    assert server.saved["front"]["draft"] and server.saved["body"].strip() == "这段内容只在内存中保存。"
    click("[data-act=overview]")
    print("PASS: blank draft, editable title, IME, responsive gutters, metadata and in-memory save")

    click("[data-act=theme-menu]")
    click("#themeMenu [data-admin-theme=paper]")
    assert ev("themeMenu.hidden && document.documentElement.dataset.adminTheme === 'paper'")
    click("#recentList button")
    wait_for("document.querySelector('.rich-prose h3') && !outlineToggle.disabled")
    assert ev("!draftFlag.hidden && meta.hidden")
    click("#outlineToggle")
    assert ev("outlineList.children.length") == 3
    click("[data-outline=code]")
    assert ev("outlineList.children.length === 1 && outlineList.textContent.includes('python')")
    click("#outlineList button")
    wait_for("getSelection().anchorNode?.nodeName === 'CODE'")
    click("#outlineToggle")
    click("[data-outline=demo]")
    assert ev("outlineList.children.length === 1 && outlineList.textContent.includes('开始')")
    click("#outlineList button")
    wait_for("document.activeElement.matches('.rich-raw-input') && document.activeElement.value.includes('demo.log(42)')")
    click(".rich-raw-actions button")
    click("#outlineToggle")
    ev("outlineQuery.value = '目标'; outlineQuery.dispatchEvent(new Event('input'))")
    assert ev("outlineList.children.length") == 1
    click("#outlineList button")
    wait_for("getSelection().anchorNode?.textContent === '测试目标' && richPane.scrollTop > 0")
    assert ev("dirty.hidden")

    click("[data-editor-mode=preview]")
    wait_for("document.querySelector('#preview iframe')")
    click("[data-act=overview]")
    assert ev("editorBody.hidden && !document.querySelector('#preview iframe')")
    click("#recentList button")
    wait_for("document.querySelector('.rich-prose h3') && !outlineToggle.disabled")
    click("#focusToggle")
    assert ev("!library.clientWidth && !document.querySelector('.topbar').clientWidth")
    ev("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))")
    assert ev("library.clientWidth > 0")
    click("[data-editor-mode=source]")
    for group, fence in (("demo", "~~~js run"), ("code", "~~~python")):
        click("#outlineToggle")
        wait_for("outlineList.children.length === 3")
        click(f"[data-outline={group}]")
        assert ev("outlineList.children.length") == 1
        click("#outlineList button")
        assert ev(f"body.selectionStart === body.value.indexOf('{fence}') && dirty.hidden")
    click("#outlineToggle")
    wait_for("outlineList.children.length === 3")
    click("#outlineList button:last-child")
    assert ev("body.selectionStart === body.value.indexOf('### 最后一段') && body.scrollTop > 0")
    assert ev("dirty.hidden")

    for width in (320, 390, 720, 861, 1280):
        resize(width)
        assert ev("editorBody.scrollWidth <= editorBody.clientWidth")
        assert ev("document.querySelector('.statusbar').getBoundingClientRect().bottom <= innerHeight")
        if width <= 860:
            click("#libraryToggle")
            assert ev("library.clientWidth > 0 && !editorBody.clientWidth")
            click("#libraryToggle")
            assert ev("editorBody.clientWidth > 0 && !library.clientWidth")

    # Unsaved edits must survive a return to the landing screen.
    ev("body.value += '新内容'; body.dispatchEvent(new Event('input'))")
    click("[data-act=overview]")
    assert ev("!askModal.hidden")
    click("[data-ask-cancel]")
    assert ev("body.value.endsWith('新内容') && !dirty.hidden")
    click("[data-act=overview]")
    click("[data-ask-ok]")
    wait_for("editorBody.hidden && !empty.hidden && draftCount.textContent.includes('1')")
    click("#recentList button")
    wait_for("!askModal.hidden")
    click("[data-ask-ok]")
    wait_for("body.value.endsWith('新内容') && !dirty.hidden")
    print("PASS: recent documents, rich/source outline, focus, responsive layout and draft return")

    click("[data-act=save]")
    wait_for("dirty.hidden && loading.hidden")
    click("#list [data-slug=lab]")
    wait_for("document.querySelector('#experimentRows summary') && loading.hidden")
    click("[data-act=toggle-meta]")
    click("[data-act=add-experiment]")
    assert ev("experimentRows.children.length === 2 && document.activeElement.dataset.experiment === 'title'")
    browser.call("Input.insertText", dict(text="对照实验"))
    assert ev("experimentRows.lastElementChild.querySelector('summary').textContent === '对照实验'")
    click("[data-act=save]")
    assert ev("document.activeElement.dataset.experiment === 'href' && !dirty.hidden")
    browser.call("Input.insertText", dict(text="/posts/demo/#two"))
    click("#experimentRows details:last-child [data-act=experiment-up]")
    click("[data-act=add-experiment]")
    click("#experimentRows details:last-child [data-act=experiment-remove]")
    resize(320)
    assert ev("meta.scrollWidth <= meta.clientWidth")
    click("[data-act=save]")
    wait_for("dirty.hidden && loading.hidden")
    saved = server.saved["front"]["experiments"]
    assert [item["title"] for item in saved] == ["对照实验", "控制"]
    assert saved[0]["href"] == "/posts/demo/#two" and saved[1] == LAB["experiments"][0]
    print("PASS: lab catalog editing, validation, ordering, removal and in-memory save")


if __name__ == "__main__":
    setup_stdout()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        debug_port = sock.getsockname()[1]
    with admin.QuietThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
        server.hero = {"primaryCta": {"href": "/posts/"}}
        server.collections = [dict(id="cpp", title="C++")]
        server.revision = 0
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            url = f"http://127.0.0.1:{server.server_port}/"
            with Browser(url, port=debug_port, extra_args=["--disable-extensions"]) as page:
                assert page.target_url == url
                check(page, server)
        finally:
            server.shutdown()
