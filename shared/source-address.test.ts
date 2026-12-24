import { describe, expect, it } from 'vitest'
import { canonicalAddress, sourceAddress } from './schema.ts'

describe('sourceAddress', () => {
  const article = 'https://www.rollcall.com/2026/11/18/sanders-medicare-for-all-will-be-help-priority/'

  it('removes tracking parameters', () => {
    for (const tracked of [
      `${article}?utm_source=newsletter&utm_medium=email&utm_campaign=daily`,
      `${article}?fbclid=IwAR0abc123`,
      `${article}?gclid=Cj0KCQ&gclsrc=aw.ds`,
      `${article}?mc_cid=0a1b2c3d4e&mc_eid=5f6a7b8c9d`,
      `${article}?igshid=MzRlODBiNWFlZA==`,
      `${article}?ref=1`,
      `${article}?ref_src=twsrc%5Etfw`,
      `${article}?UTM_Source=Newsletter`,
    ]) {
      expect(sourceAddress(tracked)).toBe(article)
    }
  })

  it('keeps every other parameter, in the order and spelling it came in', () => {
    expect(sourceAddress('https://news.example/story.php?section=politics&utm_source=x&id=123&fbclid=abc&page=2')).toBe('https://news.example/story.php?section=politics&id=123&page=2')
    expect(sourceAddress('https://news.example/search?q=tank%20bill&b=1&a=2')).toBe('https://news.example/search?q=tank%20bill&b=1&a=2')
    expect(sourceAddress('https://news.example/story.php?12345&utm_source=x')).toBe('https://news.example/story.php?12345')
    // A name that only starts like a tracking parameter is the site's own.
    expect(sourceAddress('https://news.example/a?reference=7&refid=3')).toBe('https://news.example/a?reference=7&refid=3')
  })

  it('leaves two articles told apart by a parameter as two addresses', () => {
    expect(sourceAddress('https://news.example/article?id=123&utm_source=x')).toBe('https://news.example/article?id=123')
    expect(sourceAddress('https://news.example/article?id=124&utm_source=x')).toBe('https://news.example/article?id=124')
  })

  it('drops the fragment', () => {
    expect(sourceAddress(`${article}#comments`)).toBe(article)
    expect(sourceAddress('https://news.example/article?id=123#:~:text=said')).toBe('https://news.example/article?id=123')
  })

  it('lower-cases the scheme and host and leaves the case of the path', () => {
    expect(sourceAddress('HTTPS://WWW.RollCall.com/2026/11/18/Sanders-Story/')).toBe('https://www.rollcall.com/2026/11/18/Sanders-Story/')
  })

  it('drops a default port and keeps any other', () => {
    expect(sourceAddress('https://news.example:443/a')).toBe('https://news.example/a')
    expect(sourceAddress('http://news.example:80/a')).toBe('http://news.example/a')
    expect(sourceAddress('https://news.example:8443/a')).toBe('https://news.example:8443/a')
  })

  it('writes a site’s root one way and leaves a trailing slash on a longer path as it came', () => {
    expect(sourceAddress('https://news.example')).toBe('https://news.example/')
    expect(sourceAddress('https://news.example/')).toBe('https://news.example/')
    expect(sourceAddress('https://news.example/a/')).toBe('https://news.example/a/')
    expect(sourceAddress('https://news.example/a')).toBe('https://news.example/a')
  })

  it('drops a query left empty', () => {
    expect(sourceAddress('https://news.example/a?')).toBe('https://news.example/a')
    expect(sourceAddress('https://news.example/a?utm_source=x')).toBe('https://news.example/a')
  })

  it('does not change http to https or remove www.', () => {
    expect(sourceAddress('http://www.news.example/a')).toBe('http://www.news.example/a')
    expect(sourceAddress('https://news.example/a')).not.toBe(sourceAddress('https://www.news.example/a'))
  })

  it('gives the same address when given its own result', () => {
    for (const url of ['https://News.example/a/?utm_source=x&id=1#top', 'https://news.example/story.php?12345', 'https://news.example/s?q=a+b&x=%C3%A9']) {
      expect(sourceAddress(sourceAddress(url))).toBe(sourceAddress(url))
    }
  })

  it('returns an address it cannot parse, or one that is not http(s), trimmed', () => {
    expect(sourceAddress('  council minutes, 3 March  ')).toBe('council minutes, 3 March')
    expect(sourceAddress(' news.example/a?utm_source=x ')).toBe('news.example/a?utm_source=x')
    expect(sourceAddress('mailto:clerk@council.example?utm_source=x')).toBe('mailto:clerk@council.example?utm_source=x')
    expect(sourceAddress('')).toBe('')
  })
})

describe('canonicalAddress', () => {
  const page = 'https://www.news.example/politics/2026/alpha-backs-plan?cid=front&utm_source=x'

  it('takes an address on the same site, as a source address', () => {
    expect(canonicalAddress(page, 'https://www.news.example/politics/2026/alpha-backs-plan?utm_source=canonical#top')).toBe('https://www.news.example/politics/2026/alpha-backs-plan')
  })

  it('resolves a relative address against the page', () => {
    expect(canonicalAddress(page, '/politics/2026/alpha-backs-plan')).toBe('https://www.news.example/politics/2026/alpha-backs-plan')
  })

  it('takes one on a subdomain or the parent domain of the page’s site, with or without www.', () => {
    expect(canonicalAddress('https://amp.news.example/alpha', 'https://www.news.example/alpha')).toBe('https://www.news.example/alpha')
    expect(canonicalAddress('https://news.example/alpha', 'https://www.news.example/alpha')).toBe('https://www.news.example/alpha')
    expect(canonicalAddress('http://www.news.example/alpha', 'https://news.example/alpha')).toBe('https://news.example/alpha')
  })

  it('ignores an address on another site', () => {
    expect(canonicalAddress(page, 'https://syndicator.example/politics/2026/alpha-backs-plan')).toBeNull()
    expect(canonicalAddress('https://news.example/a', 'https://fakenews.example/a')).toBeNull()
  })

  it('ignores a home page given for an inner page, and takes it for the home page itself', () => {
    expect(canonicalAddress(page, 'https://www.news.example/')).toBeNull()
    expect(canonicalAddress(page, '/')).toBeNull()
    expect(canonicalAddress('https://www.news.example/?utm_source=x', 'https://www.news.example')).toBe('https://www.news.example/')
    expect(canonicalAddress('https://www.news.example/?p=123&utm_source=x', 'https://www.news.example/')).toBeNull()
    expect(canonicalAddress('https://www.news.example/?p=123&utm_source=x', '/?p=123')).toBe('https://www.news.example/?p=123')
    expect(canonicalAddress(page, 'https://www.news.example/?utm_source=home')).toBeNull()
  })

  it('ignores what is not an http(s) address, and a page that gives none', () => {
    expect(canonicalAddress(page, 'javascript:void(0)')).toBeNull()
    expect(canonicalAddress(page, 'android-app://example.news/https/www.news.example/a')).toBeNull()
    expect(canonicalAddress(page, 'https://')).toBeNull()
    expect(canonicalAddress(page, '  ')).toBeNull()
    expect(canonicalAddress(page, null)).toBeNull()
  })
})
