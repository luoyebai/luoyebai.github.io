"""Check recovery navigation against the exact search index, including base paths."""
from html.parser import HTMLParser
from pathlib import Path
import json
import sys
from urllib.parse import urlparse


class Recovery(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.navigation, self.elements = [], [], set()
        self.area = ''

    def handle_starttag(self, tag, attrs):
        data = dict(attrs)
        self.elements.add(data.get('id'))
        if tag == 'template' and data.get('id') == 'lost-routes':
            self.area = 'template'
        if tag == 'nav' and data.get('class') == 'lost-nav':
            self.area = 'nav'
        if tag == 'a' and self.area:
            href = data['href']
            assert href.startswith('/') and not urlparse(href).netloc
            (self.links if self.area == 'template' else self.navigation).append(href)

    def handle_endtag(self, tag):
        if tag == self.area:
            self.area = ''


if __name__ == '__main__':
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'public'
    source = (out / '404.html').read_text(encoding='utf-8')
    page = Recovery()
    page.feed(source)
    entries = json.loads((out / 'search-index.json').read_text(encoding='utf-8'))
    assert page.links == [entry['url'] for entry in entries]
    assert {'lost-search', 'lost-back', 'lost-results', 'lost-query'} <= page.elements
    assert len(page.navigation) == 4 and len(set(page.navigation)) == 4
    assert '<meta name="robots" content="noindex">' in source
    assert 'lost-art' not in source and 'data-beacon' not in source
    print('Recovery links', len(page.links), 'static destinations', len(page.navigation))
