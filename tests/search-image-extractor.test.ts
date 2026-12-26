import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { rewriteToMaxRes } from '../src/core/max-res-rewriter';
import { extractOgImage, findGoogleLandingPage, resolveSearchImage } from '../src/core/search-image-extractor';

describe('search-image-extractor', () => {
  it('extracts original image URL and size from Google /imgres links', () => {
    const { document } = parseHTML(`
      <a href="/imgres?imgurl=https%3A%2F%2Fexample.com%2Ffull.jpg&amp;w=1920&amp;h=1080">
        <img id="t" src="https://encrypted-tbn0.gstatic.com/images?q=tbn:123">
      </a>
    `);
    expect(resolveSearchImage(document.querySelector('#t')!, 'https://www.google.com/search?tbm=isch&q=cat')).toEqual({
      url: 'https://example.com/full.jpg',
      width: 1920,
      height: 1080,
    });
  });

  it('extracts full image metadata from Bing a.iusc JSON attribute', () => {
    const meta = JSON.stringify({
      murl: 'https://cdn.example.org/photo.png',
      turl: 'https://tse1.mm.bing.net/th?id=OIP.1',
      t: 'Mountain',
      mw: 2400,
      mh: 1600,
    }).replace(/"/g, '&quot;');
    const { document } = parseHTML(`<a class="iusc" m="${meta}"><img id="b" src="https://tse1.mm.bing.net/th?id=OIP.1"></a>`);
    expect(resolveSearchImage(document.querySelector('#b')!, 'https://www.bing.com/images/search?q=mountain')).toEqual({
      url: 'https://cdn.example.org/photo.png',
      preview: 'https://tse1.mm.bing.net/th?id=OIP.1',
      title: 'Mountain',
      width: 2400,
      height: 1600,
    });
  });

  it('extracts full image URL from Yandex img_url query parameter', () => {
    const { document } = parseHTML(`
      <a href="/images/search?img_url=https%3A%2F%2Fphotos.example.com%2Fpic.webp">
        <img id="y" src="https://avatars.mds.yandex.net/i?id=small">
      </a>
    `);
    expect(resolveSearchImage(document.querySelector('#y')!, 'https://yandex.com/images/search')).toEqual({
      url: 'https://photos.example.com/pic.webp',
    });
  });

  it('extracts linked full-resolution image and data-full-src on everyday websites', () => {
    const { document } = parseHTML(`
      <a href="https://blog.example.com/uploads/original.jpg"><img id="a" src="https://blog.example.com/uploads/thumb.jpg"></a>
      <img id="b" data-full-src="https://blog.example.com/uploads/hires.png" src="https://blog.example.com/uploads/small.png">
    `);
    expect(resolveSearchImage(document.querySelector('#a')!, 'https://blog.example.com/post')).toEqual({
      url: 'https://blog.example.com/uploads/original.jpg',
    });
    expect(resolveSearchImage(document.querySelector('#b')!, 'https://blog.example.com/post')).toEqual({
      url: 'https://blog.example.com/uploads/hires.png',
    });
  });

  it('rewrites Wikimedia Commons thumbnails to original files', () => {
    expect(rewriteToMaxRes('https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Example.jpg/320px-Example.jpg')).toEqual({
      url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Example.jpg',
      rewritten: true,
      rule: 'wikimedia',
    });
  });

  it('skips gstatic thumbnail and mosaic data-id when resolving live Google Images 2026 scripts', () => {
    const { document } = parseHTML(`
      <div data-id="mosaic">
        <div data-docid="vnL6pGZ2EuwxTM">
          <img id="g" src="https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQ95">
        </div>
      </div>
      <script>
        var x = [0,"vnL6pGZ2EuwxTM",["https://encrypted-tbn0.gstatic.com/images?q\\u003dtbn:ANd9GcQ95\\u0026s\\u003d10",475,645],["https://cdn-media.sforum.vn/storage/app/media/meme.jpg",531,720],null];
      </script>
    `);
    expect(resolveSearchImage(document.querySelector('#g')!, 'https://www.google.com/search?q=meme&udm=2')).toEqual({
      url: 'https://cdn-media.sforum.vn/storage/app/media/meme.jpg',
      height: 531,
      width: 720,
    });
  });

  it('finds external Google data-lpage and extracts og:image metadata', () => {
    const { document } = parseHTML(`
      <div data-lpage="https://example.org/article"><img id="a" src="data:image/jpeg;base64,/9j/"></div>
      <div data-lpage="https://www.google.com/search?q=x"><img id="b" src="data:image/jpeg;base64,/9j/"></div>
    `);
    expect(findGoogleLandingPage(document.querySelector('#a')!, 'https://www.google.com/search?q=meme')).toBe('https://example.org/article');
    expect(findGoogleLandingPage(document.querySelector('#b')!, 'https://www.google.com/search?q=meme')).toBeUndefined();

    const html = `<html><head>
      <meta property="og:title" content="Meme Guide &amp; Tips">
      <meta content="/images/cover.jpg?a=1&amp;b=2" property="og:image">
      <meta property="og:image:width" content="1200">
      <meta property="og:image:height" content="630">
    </head></html>`;
    expect(extractOgImage(html, 'https://example.org/article')).toEqual({
      url: 'https://example.org/images/cover.jpg?a=1&b=2',
      title: 'Meme Guide & Tips',
      width: 1200,
      height: 630,
    });
  });
});
