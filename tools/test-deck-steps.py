"""Regression checks for page boundaries and Markdown presentation steps."""
import deck

result = deck.parse('# Title\n\n--\n\nFirst\n\n--\n\nSecond\n\n----\n\n## Next\n')
assert result['count'] == 2
assert result['slides'][0]['html'].count('class="deck-fragment"') == 2
assert '<p>First</p>' in result['slides'][0]['html']
assert 'deck-fragment' not in result['slides'][1]['html']
literal = deck.parse('# Code\n\n```text\n--\n---\n----\n```\n\n--\n\nAfter')
assert literal['count'] == 1
assert literal['slides'][0]['html'].count('class="deck-fragment"') == 1
assert '<pre' in literal['slides'][0]['html']
assert deck.parse('# No steps\n\nParagraph')['count'] == 1
assert deck.parse('```lab gait\n```')['count'] == 1
sticker = deck.parse('# C++\n\n--\n\n![A & B](assets/docs/memes/test.webp "A < B")', source_map=True)
html = sticker['slides'][0]['html']
assert 'class="deck-meme"' in html and 'alt="A &lt; B"' in html
assert '<figcaption>A &amp; B</figcaption>' in html
assert 'deck-meme' not in deck.parse('![普通图片](assets/docs/test.webp)')['slides'][0]['html']
array = deck.parse('<!--fig:pointer-array-->', expand_figures=True)['slides'][0]['html']
assert array.count('class="fg-box') == 3 and 'end = a + 3' in array
assert all(f'>a[{i}]<' in array and f'>{value}<' in array for i, value in enumerate((10, 20, 30)))
print('Step boundaries, ordinary slides and fenced code passed.')
